import { useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { getLiveLocation, recoverLiveLocationTracking, requestBestLiveLocation, requestFreshLiveLocation, startLiveLocationTracking, subscribeLiveLocation } from '@/lib/liveLocationService';
import { publishOfficerLocation } from '@/lib/officerLocationHub';
import { isInternalMember } from '@/lib/directoryUtils';
import { listDirectoryLocations } from '@/lib/appDirectory';
import { getExternalGpsStatus, startExternalGpsAutoReconnect } from '@/lib/externalGpsService';
import { releaseOperationalWakeLock, requestOperationalWakeLock } from '@/lib/keepAliveService';
import { useOwnLocationHidden } from '@/lib/useOwnLocationVisibility';
import { persistOfficerStatus } from '@/lib/officerStatusService';

// Calculate distance between two GPS coordinates in meters
function getDistanceFromLatLonInMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000; // Earth radius in meters
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

function getTrackingDeviceId() {
  try {
    const key = 'bps:pathfinder:gps-device-id:v1';
    let value = window.localStorage.getItem(key);
    if (!value) {
      value = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `device-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      window.localStorage.setItem(key, value);
    }
    return value;
  } catch {
    return `browser-${String(navigator?.userAgent || 'unknown').slice(0, 80)}`;
  }
}

function isPointInsideBoundary(lat, lng, rawPolygon = []) {
  const polygon = rawPolygon
    .map(point => Array.isArray(point) ? { lat: Number(point[0]), lng: Number(point[1]) } : { lat: Number(point?.lat), lng: Number(point?.lng) })
    .filter(point => Number.isFinite(point.lat) && Number.isFinite(point.lng));
  if (polygon.length < 3) return null;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const pi = polygon[i];
    const pj = polygon[j];
    const intersects = ((pi.lng > lng) !== (pj.lng > lng)) &&
      (lat < ((pj.lat - pi.lat) * (lng - pi.lng)) / ((pj.lng - pi.lng) || Number.EPSILON) + pi.lat);
    if (intersects) inside = !inside;
  }
  return inside;
}

export default function BackgroundLocationTracker({ user }) {
  const lastGpsPushRef = useRef(0);
  const lastGpsAttemptRef = useRef(0);
  const lastPushedFixRef = useRef(null);
  const lastLivePushRef = useRef(0);
  const lastGeofenceCheckRef = useRef(0);
  const geofenceStateRef = useRef(new Map());
  const activeOfficerRecordRef = useRef(null);
  const uploadInFlightRef = useRef(null);
  const lastHistoryAttemptRef = useRef(0);
  const rateLimitBackoffUntilRef = useRef(0);
  const sessionStartedRef = useRef(new Date().toISOString());
  const trackingDeviceIdRef = useRef(getTrackingDeviceId());
  const dutyStatusRecoveryRef = useRef('');
  const trackingSessionKeyRef = useRef((() => {
    const identity = String(user?.email || user?.id || 'unknown').trim().toLowerCase();
    const storageKey = `bps:pathfinder:tracking-session:${identity}`;
    try {
      const existing = window.sessionStorage.getItem(storageKey);
      if (existing) return existing;
      const created = `app-session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      window.sessionStorage.setItem(storageKey, created);
      return created;
    } catch {
      return `app-session-${identity}-${sessionStartedRef.current}`;
    }
  })());
  const queryClient = useQueryClient();

  const { data: activeEntry } = useQuery({
    queryKey: ['bgTrackerActiveEntry', user?.email],
    queryFn: async () => {
      if (!user?.email) return null;
      try {
        const entries = await base44.entities.TimeEntry.filter(
          { officer_email: user.email },
          '-clock_in',
          100
        );
        return entries.find(e => !e.clock_out) || null;
      } catch (e) {
        console.error('Error fetching active time entry:', e);
        return null;
      }
    },
    enabled: !!user?.email,
    staleTime: 60000,
    refetchInterval: 5 * 60 * 1000,
  });

  useEffect(() => {
    if (!activeEntry?.id || !user?.email) return;
    if (String(user?.status || '').trim().toLowerCase() !== 'out of service') return;
    if (dutyStatusRecoveryRef.current === activeEntry.id) return;
    dutyStatusRecoveryRef.current = activeEntry.id;

    // Repair legacy/automatic OOS corruption while an officer is still clocked
    // in. updateOfficerStatus refuses this recovery when a real forced-OOS
    // override is active, so supervisor actions remain authoritative.
    persistOfficerStatus('Available', { force: true })
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['currentUser'] });
        // Realtime ActiveOfficer updates deliver positions without forcing a full roster read.
      })
      .catch(error => {
        const message = String(error?.message || error || '');
        if (!/forced Out of Service|override/i.test(message)) {
          console.warn('[DUTY STATUS] Unable to reconcile clocked-in officer to Available:', message);
        }
      });
  }, [activeEntry?.id, user?.email, user?.status, queryClient]);

  // Get locations for geofencing
  const { data: locations } = useQuery({
    queryKey: ['locationsForGeofence'],
    queryFn: async () => {
      try {
        return await listDirectoryLocations('site_name', 1000);
      } catch (e) {
        console.error('Error fetching locations:', e);
        return [];
      }
    },
    enabled: !!user?.email,
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  // Signed-in tracking rule: GPS publishing and movement history run
  // whenever the officer is logged into the app. An open TimeEntry adds site/shift
  // context, but it does not control whether live navigation tracking is active.
  const shouldTrack = !!user?.email && isInternalMember(user);
  const shouldPublish = shouldTrack;
  const ownLocationHidden = useOwnLocationHidden(user?.id);
  const ownLocationHiddenRef = useRef(ownLocationHidden);
  ownLocationHiddenRef.current = ownLocationHidden;

  // Re-open a previously approved USB/serial GPS receiver without prompting.
  // A first-time receiver connection still requires an explicit user click on
  // Time Clock because browsers require a user gesture for serial permission.
  useEffect(() => {
    if (!shouldTrack) return undefined;
    startExternalGpsAutoReconnect().catch(() => null);
    return undefined;
  }, [shouldTrack]);

  // A sleeping screen suspends timers, GPS, and audio — the top cause of
  // "Pathfinder went stale" on in-vehicle laptops and phones. Hold a Screen
  // Wake Lock for the whole signed-in session where the browser supports it.
  useEffect(() => {
    if (!shouldTrack) return undefined;
    requestOperationalWakeLock();
    return () => releaseOperationalWakeLock();
  }, [shouldTrack]);

  // Mutation to create geofence alert
  const createGeofenceAlertMutation = useMutation({
    mutationFn: async (data) => {
      const result = await base44.functions.invoke('manageGeofenceAlerts', { action: 'outside', ...data });
      const payload = result?.data || result || {};
      if (payload.error) throw new Error(payload.error);
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['geofenceAlerts'] });
    },
  });

  // All session establishment, GPS updates, and heartbeats pass through this
  // one serialized uploader. It prevents a heartbeat and GPS fix from racing each
  // other and guarantees the backend sees location events in order.
  const persistLiveState = (data) => {
    // Drop concurrent opportunities instead of accumulating stale GPS requests.
    // The sensor stream supplies a current fix at the next scheduled opportunity.
    if (uploadInFlightRef.current) return Promise.resolve({ suppressed: true });
    const request = Promise.resolve()
      .then(async () => {
        if (Date.now() < rateLimitBackoffUntilRef.current) return { suppressed: true };
        try {
          const payload = await publishOfficerLocation(data);
          if (payload.active_officer?.id) activeOfficerRecordRef.current = payload.active_officer.id;
          rateLimitBackoffUntilRef.current = 0;
          return payload;
        } catch (error) {
          const message = String(error?.message || error || '');
          if (/rate limit|too many requests|\b429\b/i.test(message)) {
            // A rate limit should cause fewer requests, never an immediate retry storm.
            rateLimitBackoffUntilRef.current = Date.now() + 2 * 60 * 1000;
          }
          throw error;
        }
      });
    uploadInFlightRef.current = request;
    return request.finally(() => {
      if (uploadInFlightRef.current === request) uploadInFlightRef.current = null;
    });
  };

  // Establish the live session through the same backend upsert used by GPS/heartbeat.
  // Do not directly create/delete ActiveOfficer rows here: that raced with logLocation
  // and produced duplicate live rows for the same officer, allowing status boards to
  // briefly resolve the wrong/stale record. Do not clear the server's last coordinate
  // on mount: opening another page/tab must not erase a valid fix from an active device.
  useEffect(() => {
    if (!shouldPublish || !user?.email) return;

    const establishSession = async () => {
      try {
        const result = await persistLiveState({
          heartbeat_only: true,
          officer_email: user.email,
          officer_name: user.full_name || `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.email,
          unit_number: user.unit_number || '',
          current_location: activeEntry?.location || user?.current_location || user?.assigned_location || 'Signed In',
          clock_in_time: activeEntry?.clock_in || sessionStartedRef.current,
          time_entry_id: activeEntry?.id || '',
          tracking_session_key: trackingSessionKeyRef.current,
          user_role: user?.role || 'user',
          session_active: true,
          device_id: trackingDeviceIdRef.current,
        });
        if (!result?.success || result.suppressed) return;
        lastLivePushRef.current = Date.now();
        queryClient.invalidateQueries({ queryKey: ['activeOfficerLocations'] });
      } catch (error) {
        console.error('Error establishing live user location record:', error);
      }
    };

    establishSession();
  }, [shouldPublish, user?.email, activeEntry?.id, activeEntry?.location]);

  useEffect(() => {
    if (!shouldTrack) return undefined;

    const saveLocation = async (fix, restoreLiveSharing = false) => {
      const now = Date.now();
      const lat = Number(fix.latitude);
      const lng = Number(fix.longitude);
      const accuracy = Number(fix.accuracy);
      const fixTimestamp = Number(fix.timestamp);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0) || !Number.isFinite(fixTimestamp)) return;
      // A cached browser result is not a live officer location. Keep the signed-in
      // heartbeat active, but wait for a genuinely current device fix before
      // updating gps_updated_at or the movement trail.
      if (Date.now() - fixTimestamp > 2 * 60 * 1000) {
        window.dispatchEvent(new CustomEvent('bps-location-quality', {
          detail: { state: 'stale', ageMs: Date.now() - fixTimestamp },
        }));
        return;
      }
      // Keep every valid browser/device coordinate in the single live-location
      // stream. Desktop browsers and indoor phones often report Wi-Fi-assisted
      // accuracy above 100m; rejecting those fixes made officers vanish entirely.
      // Accuracy remains attached to the fix so precision-sensitive features such
      // as geofencing/automatic dispatch can apply their own tighter rules.
      if (!Number.isFinite(accuracy)) {
        window.dispatchEvent(new CustomEvent('bps-location-quality', {
          detail: { state: 'low_accuracy', accuracy: null },
        }));
      } else if (accuracy > 100) {
        window.dispatchEvent(new CustomEvent('bps-location-quality', {
          detail: { state: 'low_accuracy', accuracy },
        }));
      } else {
        window.dispatchEvent(new CustomEvent('bps-location-quality', {
          detail: { state: 'live', accuracy },
        }));
      }

      if (!shouldPublish || ownLocationHiddenRef.current) return;

      try {
        const rawSpeedMph = Number.isFinite(Number(fix.speed)) ? Math.max(0, Number(fix.speed)) : 0;
        const speedMph = rawSpeedMph >= 5 ? rawSpeedMph : 0;
        const previousPushed = lastPushedFixRef.current;
        const movedMeters = previousPushed
          ? getDistanceFromLatLonInMeters(
              Number(previousPushed.latitude),
              Number(previousPushed.longitude),
              lat,
              lng
            )
          : Infinity;
        const moving = speedMph >= 5 || movedMeters >= 18;
        // External NMEA/USB is a live tactical source: publish it at near-live
        // cadence instead of holding a good fix for 30-60 seconds. Moving browser
        // GPS stays conservative to avoid unnecessary backend pressure.
        const livePushIntervalMs = moving ? 10000 : 20000;
        const historyDue = now - lastHistoryAttemptRef.current >= (moving || fix.source === 'external_serial' ? 30000 : 60000);
        // Keep high-frequency serial/browser fixes locally for navigation;
        // cloud GPS persists every 10 seconds while moving and every
        // 20 seconds while parked when fresh fixes and service capacity permit. ActiveOfficer realtime pushes still drive maps.
        if (uploadInFlightRef.current || now < rateLimitBackoffUntilRef.current) return;
        if (!restoreLiveSharing && now - Math.max(lastGpsPushRef.current, lastGpsAttemptRef.current) < livePushIntervalMs) return;
        lastGpsAttemptRef.current = now;

        // One request updates both the live position and the durable history.
        // Honor shared backoff; never force history through a rate-limit cooldown.
        const liveResult = await persistLiveState({
          officer_email: user.email,
          officer_name: user.full_name || `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.email,
          unit_number: user.unit_number || '',
          current_location: activeEntry?.location || user?.current_location || user?.assigned_location || 'Signed In',
          clock_in_time: activeEntry?.clock_in || sessionStartedRef.current,
          time_entry_id: activeEntry?.id || '',
          tracking_session_key: trackingSessionKeyRef.current,
          last_update: new Date().toISOString(),
          device_fix_at: new Date(fixTimestamp).toISOString(),
          latitude: lat,
          longitude: lng,
          heading: Number.isFinite(Number(fix.heading)) ? Number(fix.heading) : 0,
          speed: speedMph,
          accuracy: accuracy,
          gps_source: fix.source || 'browser_geolocation',
          record_history: historyDue,
          reset_gps: restoreLiveSharing,
          publish_interval_ms: livePushIntervalMs,
          device_id: trackingDeviceIdRef.current,
          user_role: user?.role || 'user',
          session_active: true,
        });
        if (!liveResult?.success || liveResult.suppressed) return;
        lastLivePushRef.current = Date.now();
        if (!liveResult.gps_accepted || liveResult.live_location_hidden || ownLocationHiddenRef.current) return;
        const progress=liveResult.auto_response_progress?.[0];
        if(progress){window.dispatchEvent(new CustomEvent('bps-officer-status-changed',{detail:{officer_id:user.id,email:user.email,status:progress.status,last_updated:liveResult.gps_updated_at}}));window.dispatchEvent(new Event('bps-cad-response-progress'));}
        if (historyDue && !liveResult.history_error) lastHistoryAttemptRef.current = now;
        lastGpsPushRef.current = now;
        lastPushedFixRef.current = { latitude: lat, longitude: lng, timestamp: fixTimestamp };
        if (liveResult.history_error) {
          console.warn('GPS saved, but movement history needs retry:', liveResult.history_error);
        }

        // Broadcast immediately so every mounted Pathfinder map can move the unit
        // without waiting for its recovery poll.
        window.dispatchEvent(new CustomEvent('bps-live-location-persisted', {
          detail: {
            officer_email: user.email,
            latitude: lat,
            longitude: lng,
            speed: speedMph,
            heading: Number.isFinite(Number(fix.heading)) ? Number(fix.heading) : null,
            accuracy,
            moving,
            at: fixTimestamp,
          },
        }));
        
        // Invalidate active officers query to refresh map
        // Realtime ActiveOfficer updates deliver positions without forcing a full roster read.

        // Keep geofence evaluation at one minute even though live GPS persists faster.
        if (!liveResult.live_location_hidden && activeEntry && now - lastGeofenceCheckRef.current >= 60000 && locations) {
          lastGeofenceCheckRef.current = now;

          // Find the location for this officer's active site - match by site name
          const siteName = activeEntry.location?.split(' - ')[0]?.split(':')[0]?.trim();
          const siteLocation = locations.find(loc => 
            loc.site_name === siteName || 
            loc.site_name.includes(siteName) || 
            siteName?.includes(loc.site_name)
          );

          if (siteLocation?.geofence_enabled && siteLocation.latitude && siteLocation.longitude) {
            const distance = getDistanceFromLatLonInMeters(
              lat, lng,
              siteLocation.latitude,
              siteLocation.longitude
            );
            const sharedPolygon = siteLocation.geofence_polygon || [];
            const polygonInside = isPointInsideBoundary(lat, lng, sharedPolygon);
            const radius = siteLocation.geofence_radius_meters || 100;
            const outsideGeofence = polygonInside === null ? distance > radius : !polygonInside;

            // Only create alert if GPS accuracy is reasonable (under 200m) and officer is outside
            // the custom property polygon (or the radius fallback when no polygon exists).
            const geofenceKey = String(siteLocation.site_name || '').trim().toLowerCase();
            const previousGeofenceState = geofenceStateRef.current.get(geofenceKey);
            if (accuracy <= 200 && outsideGeofence && previousGeofenceState !== 'outside') {
              try {
                await createGeofenceAlertMutation.mutateAsync({
                  officer_email: user.email,
                  officer_name: `${user.first_name || ''} ${user.last_name || ''}`.trim(),
                  location: siteLocation.site_name,
                  alert_type: 'outside_zone',
                  latitude: lat,
                  longitude: lng,
                  distance_from_site: Math.round(distance),
                });
                geofenceStateRef.current.set(geofenceKey, 'outside');
                console.warn(`Geofence alert: Officer outside ${sharedPolygon.length >= 3 ? 'custom boundary' : `${radius}m radius`} at ${siteLocation.site_name}`);
              } catch (e) {
                console.error('Failed to create geofence alert:', e);
              }
            } else if (accuracy <= 200 && !outsideGeofence && previousGeofenceState === 'outside') {
              // Returning to the approved boundary resolves any outstanding alert
              // for this officer/site automatically. Supervisors still retain the
              // resolved item in history for review.
              try {
                await base44.functions.invoke('manageGeofenceAlerts', {
                  action: 'resolve_mine',
                  location: siteLocation.site_name,
                  reason: 'Automatically resolved when officer returned inside the approved geofence.',
                });
                geofenceStateRef.current.set(geofenceKey, 'inside');
                queryClient.invalidateQueries({ queryKey: ['geofenceAlerts'] });
              } catch (e) {
                console.warn('Unable to auto-resolve geofence alert:', e?.message);
              }
            }
          }
        }


      } catch (error) {
        console.error('Failed to save location:', error);
      }
    };

    const reportLocationError = (error) => {
      const currentFix = getLiveLocation(45_000);
      const externalStatus = getExternalGpsStatus();
      if (currentFix) {
        const currentAccuracy = Number(currentFix.accuracy);
        window.dispatchEvent(new CustomEvent('bps-location-quality', {
          detail: {
            state: Number.isFinite(currentAccuracy) && currentAccuracy <= 100 ? 'live' : 'low_accuracy',
            accuracy: Number.isFinite(currentAccuracy) ? currentAccuracy : null,
            source: currentFix.source || 'live_location',
          },
        }));
        return;
      }
      // A browser/Windows geolocation failure must never mark Pathfinder GPS as
      // unavailable while an external serial receiver is connected or actively
      // reconnecting. The external receiver is an independent, preferred source.
      if (externalStatus.connected || externalStatus.connecting || externalStatus.portGranted) {
        window.dispatchEvent(new CustomEvent('bps-location-quality', {
          detail: {
            state: 'external_acquiring',
            source: 'external_serial',
            external_connected: externalStatus.connected === true,
            message: externalStatus.connected
              ? 'External GPS receiver connected and acquiring a fresh satellite fix.'
              : 'External GPS receiver is reconnecting.',
          },
        }));
        startExternalGpsAutoReconnect({ recoverStale: true }).catch(() => null);
        return;
      }
      const state = error?.code === 1
        ? 'permission_denied'
        : error?.code === 3
          ? 'timeout'
          : 'unavailable';
      window.dispatchEvent(new CustomEvent('bps-location-quality', {
        detail: { state, source: 'browser_geolocation', message: error?.message || 'The browser could not obtain a location.' },
      }));
      console.warn('Geolocation unavailable:', error?.message || error);
    };

    // The singleton live-location service is the only owner of browser GPS.
    // Every map, clock, report, distress control, and navigation view consumes
    // this same stream instead of opening competing watchPosition handles.
    const unsubscribe = subscribeLiveLocation(saveLocation);
    const releaseTracking = startLiveLocationTracking({ onError: reportLocationError });
    requestBestLiveLocation({ timeoutMs: 15000, targetAccuracyMeters: 75 }).catch(() => requestFreshLiveLocation({ timeoutMs: 15000 }).catch(() => null));

    const restoreSharing = async event => {
      if (event?.detail?.user_id !== user?.id || event?.detail?.hidden !== false || event?.detail?.restore !== true) return;
      lastGpsPushRef.current = 0;
      lastGpsAttemptRef.current = 0;
      lastHistoryAttemptRef.current = 0;
      try {
        const fix = await requestFreshLiveLocation({ timeoutMs: 15000 });
        if (fix) await saveLocation(fix, true);
      } catch (error) { console.warn('Awaiting fresh GPS after enabling live sharing:', error?.message); }
    };
    window.addEventListener('bps-live-location-visibility-changed', restoreSharing);
    return () => {
      window.removeEventListener('bps-live-location-visibility-changed', restoreSharing);
      unsubscribe();
      releaseTracking();
    };
  }, [shouldTrack, shouldPublish, user?.email, user?.id, user?.unit_number, user?.role, user?.assigned_location, user?.current_location, activeEntry?.id, activeEntry?.location, activeEntry?.clock_in, locations]);

  // Independent signed-in heartbeat. GPS persists once per minute when available;
  // a much lighter five-minute heartbeat keeps the signed-in session alive only
  // when no GPS write has reached the server recently.
  useEffect(() => {
    if (!shouldTrack || !user?.email) return undefined;

    const heartbeat = async () => {
      try {
        // When GPS is successfully persisting every ~30 seconds this does
        // nothing. If Chromium throttles geolocation while minimized, renew the
        // signed-in session about every 90 seconds so the officer does not become
        // connection-stale while the Worker continues trying for a fresh fix.
        if (Date.now() - lastLivePushRef.current < 60 * 1000) return;
        const result = await persistLiveState({
          heartbeat_only: true,
          officer_email: user.email,
          officer_name: user.full_name || `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.email,
          unit_number: user.unit_number || '',
          current_location: activeEntry?.location || user?.current_location || user?.assigned_location || 'Signed In',
          clock_in_time: activeEntry?.clock_in || sessionStartedRef.current,
          time_entry_id: activeEntry?.id || '',
          tracking_session_key: trackingSessionKeyRef.current,
          user_role: user?.role || 'user',
          session_active: true,
          device_id: trackingDeviceIdRef.current,
        });
        if (!result?.success || result.suppressed) return;
        lastLivePushRef.current = Date.now();
        queryClient.invalidateQueries({ queryKey: ['activeOfficerLocations'] });
      } catch (error) {
        console.warn('Location heartbeat failed:', error?.message);
      }
    };

    // Window timers can be throttled when a CF-33/Chromium window is minimized.
    // The location service's Worker-driven watchdog also emits this event every
    // minute; use it as a background-safe opportunity to send the lightweight
    // heartbeat only when GPS has not already updated the server recently.
    const handleBackgroundTick = () => {
      // Always retry the officer-selected external receiver on the desktop heartbeat.
      // A previously approved USB/serial GNSS should be reclaimed instead of
      // remaining indefinitely on Windows/browser positioning.
      const hasFreshFix = !!getLiveLocation(45_000);
      const receiver = getExternalGpsStatus();
      const receiverFixAge = receiver.lastFixAt ? Date.now() - Date.parse(receiver.lastFixAt) : Infinity;
      // A fresh browser/Wi-Fi reading does not prove the officer's USB GNSS
      // is healthy. Recover the external antenna when its OWN feed goes stale.
      const receiverStale = receiver.connected && receiverFixAge > 45_000;
      startExternalGpsAutoReconnect({ recoverStale: receiverStale }).catch(() => null);
      if (!hasFreshFix) {
        lastGpsPushRef.current = 0;
        lastGpsAttemptRef.current = 0;
        recoverLiveLocationTracking('background_watchdog').catch(() => null);
        requestFreshLiveLocation({ timeoutMs: 8000 }).catch(() => null);
      }
      heartbeat();
    };
    let recoveryTimer;
    const handleOperationalResume = event => {
      window.clearTimeout(recoveryTimer);
      recoveryTimer = window.setTimeout(async () => {
        const inactiveMs = Number(event?.detail?.inactive_ms || 0);
        if (inactiveMs >= 90_000) {
          lastGpsPushRef.current = 0;
          lastGpsAttemptRef.current = 0;
        }
        // A frozen Chromium geolocation watch can survive in JS without producing
        // fixes. Re-register it, reconnect an approved USB GPS, and immediately
        // renew the signed-in presence heartbeat when Pathfinder wakes.
        lastLivePushRef.current = 0;
        const receiver = getExternalGpsStatus();
        startExternalGpsAutoReconnect({ recoverStale: receiver.connected && (!receiver.lastFixAt || Date.now() - Date.parse(receiver.lastFixAt) > 45_000) }).catch(() => null);
        recoverLiveLocationTracking(event?.detail?.reason || 'operational_resume').catch(() => null);
        await heartbeat();
        queryClient.invalidateQueries({ queryKey: ['activeOfficerLocations'] });
        queryClient.invalidateQueries({ queryKey: ['activeOfficers'] });
      }, 300);
    };
    window.addEventListener('bps-background-location-tick', handleBackgroundTick);
    window.addEventListener('bps-operational-resume', handleOperationalResume);
    const heartbeatId = window.setInterval(heartbeat, 60 * 1000);
    return () => {
      window.clearTimeout(recoveryTimer);
      window.clearInterval(heartbeatId);
      window.removeEventListener('bps-background-location-tick', handleBackgroundTick);
      window.removeEventListener('bps-operational-resume', handleOperationalResume);
    };
  }, [shouldTrack, user?.email, user?.role, user?.status, user?.assigned_location, activeEntry?.id, activeEntry?.location, activeEntry?.clock_in]);

  // Keep tracking state awareness internal; never invoke the browser's
  // native close-tab confirmation UI.
  useEffect(() => {
    if (!shouldTrack) return;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        console.warn('⚠️ Tab is now hidden. Location tracking continues but may be less reliable.');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [shouldTrack]);

  // Add pagehide event for iOS/mobile browsers
  useEffect(() => {
    if (!shouldTrack) return;

    const handlePageHide = (e) => {
      if (e.persisted) {
        console.warn('Page cached - location tracking may be interrupted');
      }
    };

    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [shouldTrack]);

  return null;
}