import {matchesPropertyMonitoringAddress} from "../../base44/shared/propertyMonitoringAddress.js";
// Calculate distance between two lat/lng coordinates in meters
export const calculateDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371e3;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

const pointInPolygon = (lat, lng, polygon = []) => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [latI, lngI] = polygon[i];
    const [latJ, lngJ] = polygon[j];
    const intersects = ((lngI > lng) !== (lngJ > lng)) &&
      (lat < ((latJ - latI) * (lng - lngI)) / ((lngJ - lngI) || Number.EPSILON) + latI);
    if (intersects) inside = !inside;
  }
  return inside;
};

const pointToSegmentMeters = (lat, lng, a, b) => {
  const originLat = lat * Math.PI / 180;
  const metersPerLat = 111320;
  const metersPerLng = 111320 * Math.cos(originLat);
  const px = 0;
  const py = 0;
  const ax = (a[1] - lng) * metersPerLng;
  const ay = (a[0] - lat) * metersPerLat;
  const bx = (b[1] - lng) * metersPerLng;
  const by = (b[0] - lat) * metersPerLat;
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq)) : 0;
  const x = ax + t * dx;
  const y = ay + t * dy;
  return Math.sqrt(x * x + y * y);
};

export const evaluatePropertyMatch = (call, property, nearbyFeet = 328.084) => {
  if (!property?.enabled) return null;
  if (matchesPropertyMonitoringAddress(call, property)) return { property, relation: "address_override", distanceMeters: 0, distanceFeet: 0 };
  const lat = Number(call?.latitude);
  const lng = Number(call?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  // The tolerance applies only to polygon edges. Circle mode already has an
  // explicit configured radius and should not be expanded a second time.
  const nearbyMeters = property.boundary_type === 'polygon' ? nearbyFeet * 0.3048 : 0;

  if (property.boundary_type === 'polygon' && Array.isArray(property.polygon) && property.polygon.length >= 3) {
    if (pointInPolygon(lat, lng, property.polygon)) {
      return { property, relation: 'inside', distanceMeters: 0, distanceFeet: 0 };
    }
    let distanceMeters = Infinity;
    for (let i = 0; i < property.polygon.length; i += 1) {
      const next = (i + 1) % property.polygon.length;
      distanceMeters = Math.min(distanceMeters, pointToSegmentMeters(lat, lng, property.polygon[i], property.polygon[next]));
    }
    if (distanceMeters <= nearbyMeters) {
      return { property, relation: 'nearby', distanceMeters, distanceFeet: distanceMeters / 0.3048 };
    }
    return null;
  }

  if (!Number.isFinite(Number(property.latitude)) || !Number.isFinite(Number(property.longitude))) return null;
  const distanceMeters = calculateDistance(lat, lng, Number(property.latitude), Number(property.longitude));
  const radius = Number(property.radiusMeters || 0);
  if (distanceMeters <= radius) return { property, relation: 'inside', distanceMeters: 0, distanceFeet: 0 };
  const edgeDistance = distanceMeters - radius;
  return edgeDistance <= nearbyMeters
    ? { property, relation: 'nearby', distanceMeters: edgeDistance, distanceFeet: edgeDistance / 0.3048 }
    : null;
};

export const locationToMonitoredProperty = (location) => {
  if (!location?.property_monitoring_enabled) return null;

  const rawPolygon = Array.isArray(location.property_monitoring_polygon)
    ? location.property_monitoring_polygon
    : [];
  const polygon = rawPolygon
    .map(point => Array.isArray(point) ? [Number(point[0]), Number(point[1])] : [Number(point.lat), Number(point.lng)])
    .filter(pair => pair.every(Number.isFinite));
  const requestedType = String(location.property_monitoring_boundary_type || '').toLowerCase();
  const boundaryType = requestedType === 'circle' ? 'circle' : (polygon.length >= 3 ? 'polygon' : 'circle');
  const latitude = Number(location.latitude);
  const longitude = Number(location.longitude);
  const radiusMeters = Number(location.property_monitoring_radius_meters || 0);
  const hasCircle = Number.isFinite(latitude) && Number.isFinite(longitude) && radiusMeters > 0;
  const hasPolygon = polygon.length >= 3;

  return {
    id: location.id,
    location_id: location.id,
    name: location.site_name,
    address: location.address,
    active: location.active,
    property_monitoring_addresses: location.property_monitoring_addresses || [],
    latitude,
    longitude,
    enabled: location.active !== false
      && location.property_monitoring_enabled === true
      && ((boundaryType === 'polygon' ? hasPolygon : hasCircle) || (Array.isArray(location.property_monitoring_addresses) && location.property_monitoring_addresses.some(a => String(a || '').trim()))),
    boundary_type: boundaryType,
    radiusMeters: boundaryType === 'circle' ? radiusMeters : 0,
    polygon: boundaryType === 'polygon' ? polygon : [],
    description: location.property_monitoring_description || '',
  };
};

export const monitoredPropertiesFromLocations = (locations = []) => locations.map(locationToMonitoredProperty).filter(Boolean);

export const findPropertyMatch = (call, monitoredProperties, nearbyFeet = 0) => {
  const matches = (monitoredProperties || [])
    .map(property => evaluatePropertyMatch(call, property, nearbyFeet))
    .filter(Boolean)
    .sort((a, b) => Number(b.relation === "address_override") - Number(a.relation === "address_override") || a.distanceMeters - b.distanceMeters);
  return matches[0] || null;
};

export const isCallNearMonitoredProperty = (call, monitoredProperties) => Boolean(findPropertyMatch(call, monitoredProperties));

// Alerts are based on the call's relationship to a monitored property. User location is not required.
export const shouldAlertForGeofence = (call, user, monitoredProperties) => Boolean(findPropertyMatch(call, monitoredProperties));

// Single master AudioContext — we suspend/resume it to start/stop sound
let masterCtx = null;
let alertInterval = null;
let alertRunning = false;
let alertGeneration = 0;
let dispatchAlertMuted = typeof window !== 'undefined' && localStorage.getItem('bps_dispatch_alert_muted') === 'true';

export const setDispatchAlertMuted = (muted) => {
  dispatchAlertMuted = Boolean(muted);
  if (typeof window !== 'undefined') {
    localStorage.setItem('bps_dispatch_alert_muted', String(dispatchAlertMuted));
    window.dispatchEvent(new CustomEvent('bps-alert-mute-changed', { detail: { muted: dispatchAlertMuted } }));
  }
  if (dispatchAlertMuted) stopDispatchAlert();
};

export const isDispatchAlertMuted = () => {
  if (typeof window !== 'undefined') {
    dispatchAlertMuted = localStorage.getItem('bps_dispatch_alert_muted') === 'true';
  }
  return dispatchAlertMuted;
};

const getMasterCtx = () => {
  if (!masterCtx || masterCtx.state === 'closed') {
    masterCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  return masterCtx;
};

// Prime the existing Web Audio context on a real operator gesture. Voice and
// Web Audio have independent browser autoplay policies.
export const unlockPropertyAudio = async () => {
  try {const ctx=getMasterCtx();if(ctx.state==='suspended')await ctx.resume();return ctx.state==='running';}catch{return false;}
};

export const stopDispatchAlert = () => {
  alertGeneration += 1;
  alertRunning = false;
  if (alertInterval) {
    clearInterval(alertInterval);
    alertInterval = null;
  }
  if (masterCtx && masterCtx.state !== 'closed') {
    // AudioContext.suspend()/close() return promises; a synchronous try/catch
    // cannot catch their rejected promises. Keep the one master context and
    // suspend it safely so repeated stop calls never produce
    // "Cannot close a closed AudioContext".
    void masterCtx.suspend().catch(() => {});
  }
};

// stopAllAlerts is an alias — does NOT affect officer distress (separate AudioContext)
export const stopAllAlerts = stopDispatchAlert;

// Alias for backwards compat
export const stopPropertyAlert = stopDispatchAlert;

const playSirenTone = () => {
  if (!alertRunning) return;
  try {
    const ctx = getMasterCtx();
    if (ctx.state === 'suspended') ctx.resume();

    const now = ctx.currentTime;
    const duration = 2.0;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    filter.type = 'lowpass';
    filter.frequency.value = 2200;

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.type = 'sawtooth';
    // 3-sweep wail: 600→1400 Hz
    osc.frequency.setValueAtTime(600, now);
    osc.frequency.linearRampToValueAtTime(1400, now + 0.6);
    osc.frequency.setValueAtTime(600, now + 0.6);
    osc.frequency.linearRampToValueAtTime(1400, now + 1.2);
    osc.frequency.setValueAtTime(600, now + 1.2);
    osc.frequency.linearRampToValueAtTime(1200, now + duration);

    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.45, now + 0.05);
    gain.gain.setValueAtTime(0.45, now + duration - 0.1);
    gain.gain.linearRampToValueAtTime(0, now + duration);

    osc.start(now);
    osc.stop(now + duration + 0.1);
  } catch (e) {}
};

const playBeepTone = (freq = 1000, vol = 0.5) => {
  if (!alertRunning) return;
  try {
    const ctx = getMasterCtx();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.02);
    gain.gain.linearRampToValueAtTime(0, now + 0.18);
    osc.start(now);
    osc.stop(now + 0.2);
  } catch (e) {}
};

export const playDispatchAlert = () => {
  if (alertRunning || isDispatchAlertMuted()) return;
  alertGeneration += 1;
  alertRunning = true;
  playSirenTone();
  alertInterval = setInterval(playSirenTone, 3500);
};

// One bounded dual-tone air horn. The voice queue awaits completion before speech.
// Use the master alert context so acknowledge/silence stops this alarm too.
export const playPropertyHorn = async (isCurrent = () => true) => {
  const ctx = getMasterCtx();
  if (ctx.state !== 'running') {
    // A browser may hold resume() pending until an interaction; never stall the queue.
    await Promise.race([ctx.resume(), new Promise(resolve => window.setTimeout(resolve, 500))]);
  }
  if (!isCurrent()) return;
  if (ctx.state !== 'running') throw new Error('Property horn requires browser audio permission');
  const generation = alertGeneration;
  const now = ctx.currentTime;
  const duration = 1.65;
  const nodes = [220, 277].map(frequency => {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'sawtooth';
    oscillator.frequency.value = frequency;
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    // Two strong blasts with short attack/release ramps to avoid clicks.
    for (const [start, end] of [[0, 0.65], [0.85, duration]]) {
      gain.gain.setValueAtTime(0, now + start);
      gain.gain.linearRampToValueAtTime(0.24, now + start + 0.025);
      gain.gain.setValueAtTime(0.24, now + end - 0.04);
      gain.gain.linearRampToValueAtTime(0, now + end);
    }
    oscillator.start(now);
    oscillator.stop(now + duration);
    return { oscillator, gain };
  });
  await new Promise(resolve => {
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - startedAt < duration * 1000 && generation === alertGeneration && isCurrent() && ctx.state === 'running') return;
      window.clearInterval(timer);
      nodes.forEach(({ oscillator, gain }) => {
        try { oscillator.stop(); } catch {}
        oscillator.disconnect();
        gain.disconnect();
      });
      resolve();
    }, 25);
  });
};

export const playPropertyAlert = () => {
  if (alertRunning || isDispatchAlertMuted()) return;
  alertGeneration += 1;
  const generation = alertGeneration;
  alertRunning = true;

  // Property alerts are an attention burst, not an endless alarm. Keep the visual
  // alert on screen until acknowledged, but stop audio automatically after 6 seconds.
  playBeepTone(1000, 0.5);
  alertInterval = setInterval(() => playBeepTone(1000, 0.5), 650);
  window.setTimeout(() => {
    // Do not let an old property-alert timeout stop a newer dispatch/property alarm.
    if (alertRunning && alertGeneration === generation) stopDispatchAlert();
  }, 6000);
};