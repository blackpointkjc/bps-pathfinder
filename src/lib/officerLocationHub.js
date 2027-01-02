import { base44, clearBase44ReadCacheMatching, getBase44RequestHealth } from '@/api/base44Client';

// Single client gateway for Pathfinder live officer location.
// No page/component should read/write ActiveOfficer or invoke getOnDutyUnits/logLocation directly.
// All consumers share the same in-memory snapshot/in-flight request so opening
// several CAD/map panels does not multiply live-location backend reads.
// Realtime ActiveOfficer subscriptions clear this cache immediately on an actual
// location/status change. A one-minute read cache therefore reduces duplicate map,
// health-check, and CAD fetches without delaying genuine realtime invalidation.
const SNAPSHOT_TTL_MS = 15_000;
const FORCE_REFRESH_DEDUPE_MS = 15_000;
const MAX_USABLE_GPS_ACCURACY_METERS = 2000;
const GPS_PUBLISH_MIN_MS = 10 * 1000;
const HEARTBEAT_PUBLISH_MIN_MS = 2 * 60 * 1000;
const CROSS_KIND_BURST_GAP_MS = 10 * 1000;
const PUBLISH_LOCK_PREFIX = 'bps:pathfinder:location-publish:';
const PUBLISH_STAMP_PREFIX = 'bps:pathfinder:location-publish-at:';
const snapshotCache = new Map();
const inflight = new Map();
const lastForcedAt = new Map();
const latestDutyEvents = new Map();
const latestPositionEvents = new Map();
let localPublishPromise = null;

function cacheKey(locationOnly, includeLastKnown) { if (includeLastKnown) return 'admin-location'; return locationOnly ? 'location' : 'full'; }
function clearSnapshotCache() { snapshotCache.clear(); }
export function clearOfficerLocationSnapshotCache() {
  snapshotCache.clear();
  lastForcedAt.clear();
  clearBase44ReadCacheMatching('function:getOnDutyUnits:');
}

function realtimeOfficerRecord(event) {
  return event?.data || event?.record || null;
}

export function applyOfficerLocationEvent(rows = [], event) {
  const current = Array.isArray(rows) ? rows : [];
  const type = String(event?.type || '').toLowerCase();
  const record = realtimeOfficerRecord(event);
  const eventId = String(event?.id || record?.id || '');
  if (!eventId && !record) return current;

  if (type === 'delete') {
    // A deleted ActiveOfficer session means the live session ended. Canonical
    // roster rows are user-backed, so keep the officer but resolve the live state
    // immediately instead of making the row disappear until the next full fetch.
    return current.map(row => {
      const activeId = String(row?.active_officer_id || '');
      const rowId = String(row?.id || '');
      if (activeId !== eventId && rowId !== eventId) return row;
      return {
        ...row,
        // Losing/deleting an ActiveOfficer browser session changes presence only.
        // If the officer is still clocked in, preserve their CAD status until
        // Clock Out. A later canonical roster fetch reconciles the User record.
        status: row?.clocked_in ? row.status : 'Out of Service',
        session_active: false,
        presence_online: false,
        presence_state: 'offline',
        connection_stale: false,
        current_call_info: row?.clocked_in ? (row.current_call_info || '') : '',
        last_update: new Date().toISOString(),
        last_updated: new Date().toISOString(),
      };
    });
  }

  if (!record) return current;
  const eventEmail = String(record.officer_email || record.email || '').trim().toLowerCase();
  return current.map(row => {
    const rowEmail = String(row?.officer_email || row?.email || '').trim().toLowerCase();
    const activeId = String(row?.active_officer_id || '');
    const rowId = String(row?.id || '');
    const matches = (eventEmail && rowEmail === eventEmail)
      || (eventId && (activeId === eventId || rowId === eventId));
    if (!matches) return row;

    const next = { ...row };
    const previousFix=Date.parse(row.gps_updated_at||'')||0;
    const incomingFix=Date.parse(record.gps_updated_at||'')||0;
    const oldPosition=!!incomingFix&&incomingFix<previousFix&&record.live_location_hidden!==true&&(!record.tracking_session_key||record.tracking_session_key===row.tracking_session_key);

    const fields = [
      ...(event?.directory_profile ? ['unit_number','rank','first_name','last_name','full_name','officer_name','profile_photo_url','status_since','platoon','oversight_platoon','dispatch_duty_active','dispatch_duty_locked','dispatch_role','additional_roles'] : []),
      'status','session_active','current_call_id','current_call_info','current_location',
      'latitude',
      'longitude','heading','speed','accuracy','gps_updated_at','gps_source','last_update',
      'clock_in_time','tracking_session_key','live_location_hidden','live_location_privacy_user_id'
    ];
    for (const field of fields) {
      // GPS heartbeats only prove presence and position, not an assignment.
      // Do not let an older ActiveOfficer mirror undo server-reconciled CAD
      // statuses; explicit User duty updates still flow through this stream.
      if (row?.status_source && !event?.directory_profile && ['status','current_call_id','current_call_info'].includes(field)) continue;
      if (record[field] === undefined) continue;
      if((oldPosition||event.directory_profile)&&['latitude','longitude','heading','speed','accuracy','gps_updated_at','gps_source'].includes(field))continue;
      if(event?.directory_profile&&['status','status_since','current_call_id','current_call_info','dispatch_duty_active','dispatch_duty_locked'].includes(field)){
        const incoming=Date.parse(record.status_since||record.last_updated||'')||0;
        const previous=Date.parse(row.status_since||'')||0;
        if(incoming&&previous&&incoming<previous)continue;
      }
      if (['officer_name','first_name','last_name','rank','unit_number'].includes(field)
          && (record[field] === null || String(record[field]).trim() === '')
          && next[field]) continue;
      next[field] = record[field];
    }
    if (record.last_update !== undefined) next.last_updated = record.last_update;
    if (record.session_active !== undefined) {
      next.presence_online = record.session_active === true;
      next.presence_state = record.session_active === true ? 'online' : 'offline';
      const stamp=Date.parse(record.last_update||'');
      if(record.session_active===false||(record.session_active===true&&Number.isFinite(stamp)&&Date.now()-stamp<120000&&stamp<=Date.now()+60000))next.connection_stale=false;
    }
    return scrubUnitLocation(next);
  });
}

function applyRealtimeEventToSnapshotCache(event) {
  const row=realtimeOfficerRecord(event);
  if(event?.directory_profile&&row?.status){
    const id=String(row.id||event.id||row.email||'');
    const at=Date.parse(row.status_since||row.last_updated||'')||0;
    if(id&&at){
      const old=latestDutyEvents.get(id);
      if(!old||at>=old.at)latestDutyEvents.set(id,{at,event});
    }
  }
  if(!event?.directory_profile&&row){
    const id=String(row.officer_email||row.email||row.id||event.id||'').toLowerCase();
    const at=Date.parse(row.gps_updated_at||'')||0;
    const old=latestPositionEvents.get(id);
    if(id&&(event.type==='delete'||row.live_location_hidden===true||row.session_active===false||at&&(!old||at>=old.at||row.tracking_session_key&&row.tracking_session_key!==old.event?.data?.tracking_session_key)))latestPositionEvents.set(id,{at,event,received:Date.now()});
  }
  for (const [key, cached] of snapshotCache.entries()) {
    if (!cached?.payload) continue;
    const payload = cached.payload;
    snapshotCache.set(key, {
      ...cached,
      payload: {
        ...payload,
        units: Array.isArray(payload.units) ? applyOfficerLocationEvent(payload.units, event) : payload.units,
        users: Array.isArray(payload.users) ? applyOfficerLocationEvent(payload.users, event) : payload.users,
      },
    });
  }
}

function publishKind(data = {}) {
  if (data.end_session === true) return 'end';
  const hasGps = Number.isFinite(Number(data.latitude)) && Number.isFinite(Number(data.longitude));
  return hasGps && data.heartbeat_only !== true ? 'gps' : 'heartbeat';
}

function publishStampKey(email, kind) {
  return `${PUBLISH_STAMP_PREFIX}${String(email || 'unknown').trim().toLowerCase()}:${kind}`;
}

function lastPublishAt(email, kind) {
  try { return Number(localStorage.getItem(publishStampKey(email, kind)) || 0) || 0; }
  catch { return 0; }
}

function notePublishAt(email, kind, at = Date.now()) {
  try { localStorage.setItem(publishStampKey(email, kind), String(at)); } catch {}
}

async function withPublishLock(email, task) {
  const lockName = `${PUBLISH_LOCK_PREFIX}${String(email || 'unknown').trim().toLowerCase()}`;
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(lockName, { mode: 'exclusive', ifAvailable: true }, lock =>
      lock ? task() : { success: true, suppressed: true, suppressed_reason: 'location_upload_in_flight' });
  }
  if (localPublishPromise) return { success: true, suppressed: true, suppressed_reason: 'location_upload_in_flight' };
  localPublishPromise = Promise.resolve().then(task);
  try { return await localPublishPromise; }
  finally { localPublishPromise = null; }
}

function validCoords(lat, lng) {
  return lat !== null && lat !== undefined && lng !== null && lng !== undefined
    && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))
    && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180
    && !(Number(lat) === 0 && Number(lng) === 0);
}

function scrubUnitLocation(unit = {}) {
  const clean = { ...unit };
  if (clean.live_location_hidden === true && clean.live_location_privacy_user_id === '6ae7d733d4b1a647cd3e6f38') {
    for (const key of Object.keys(clean)) {
      if (/latitude|longitude|heading|speed|accuracy|gps_|last_gps|last_known/.test(key)) clean[key] = null;
    }
    return { ...clean, current_location: '', location: '', show_on_map: false, map_visible: false };
  }
  clean.live_location_hidden = false;
  clean.show_on_map = true;
  const accuracy = Number(clean.accuracy);
  const liveUsable = validCoords(clean.latitude, clean.longitude)
    && Number.isFinite(accuracy)
    && accuracy <= MAX_USABLE_GPS_ACCURACY_METERS;
  if (!liveUsable) {
    if (validCoords(clean.latitude, clean.longitude)) clean.rejected_live_accuracy = Number.isFinite(accuracy) ? accuracy : null;
    clean.latitude = null;
    clean.longitude = null;
    clean.heading = null;
    clean.speed = 0;
    clean.gps_updated_at = null;
  }

  const coarseAccuracy = Number(clean.coarse_accuracy);
  if (validCoords(clean.coarse_latitude, clean.coarse_longitude)
      && (!Number.isFinite(coarseAccuracy) || coarseAccuracy > MAX_USABLE_GPS_ACCURACY_METERS)) {
    clean.coarse_latitude = null;
    clean.coarse_longitude = null;
    clean.coarse_gps_updated_at = null;
  }

  const lastAccuracy = Number(clean.last_known_accuracy);
  if (validCoords(clean.last_known_latitude, clean.last_known_longitude)
      && Number.isFinite(lastAccuracy)
      && lastAccuracy > MAX_USABLE_GPS_ACCURACY_METERS) {
    clean.last_known_latitude = null;
    clean.last_known_longitude = null;
    clean.last_gps_updated_at = null;
  }
  return clean;
}

function isLiveUnit(unit = {}) {
  // Fresh sessions are live. A retained active session may also remain visible as
  // an explicitly stale/last-known marker so supervisors do not lose the officer
  // from the map while a background heartbeat or GPS fix is recovering.
  return unit?.session_active === true || unit?.presence_online === true || unit?.map_visible === true;
}

function scrubSnapshot(payload = {}) {
  return {
    ...payload,
    // Full snapshots expose an enriched `units` roster for the status board,
    // including signed-out/OOS officers and profile photos. Location-only snapshots
    // remain live-only unless an administrator explicitly requests last-known data.
    units: Array.isArray(payload.units)
      ? payload.units.map(scrubUnitLocation).filter(unit => payload.location_only !== true || payload.includes_last_known === true || isLiveUnit(unit))
      : payload.units,
    users: Array.isArray(payload.users) ? payload.users.map(scrubUnitLocation).filter(unit => payload.includes_last_known === true || isLiveUnit(unit)) : payload.users,
  };
}

export async function publishOfficerLocation(data = {}) {
  const email = String(data.officer_email || '').trim().toLowerCase();
  const kind = publishKind(data);
  const forcePublish = data.end_session === true || data.reset_gps === true || data.status_changed === true;
  const requestedGpsGap = Number(data.publish_interval_ms);
  const gpsGap = Number.isFinite(requestedGpsGap) && requestedGpsGap > 0
    ? Math.max(GPS_PUBLISH_MIN_MS, requestedGpsGap)
    : GPS_PUBLISH_MIN_MS;
  const minimumGap = forcePublish ? 0 : (kind === 'gps' ? gpsGap : kind === 'heartbeat' ? HEARTBEAT_PUBLISH_MIN_MS : 0);

  return withPublishLock(email || 'current-user', async () => {
    if (!forcePublish) {
      const requestHealth = getBase44RequestHealth();
      if (requestHealth.rateLimitedUntil) {
        // GPS/heartbeat is background operational traffic. If Base44 has already
        // told this browser to cool down, do not spend another write just to learn
        // the same 429. The next live fix/heartbeat will retry automatically.
        return {
          success: true,
          suppressed: true,
          suppressed_reason: 'api_rate_limit_cooldown',
          retry_after: requestHealth.rateLimitedUntil,
        };
      }
      if (kind === 'heartbeat' && Number(requestHealth.queuedReads || 0) >= 8) {
        return {
          success: true,
          suppressed: true,
          suppressed_reason: 'api_read_pressure',
        };
      }
    }
    if (minimumGap > 0) {
      const identity = email || 'current-user';
      const ownLastAt = lastPublishAt(identity, kind);
      // A fresh GPS update is also a presence heartbeat. Likewise, a just-saved
      // heartbeat/session establishment should suppress an immediate GPS function
      // call for a short burst window so clock-in + tracker startup cannot spend
      // several function requests in the same few seconds.
      const otherKind = kind === 'gps' ? 'heartbeat' : 'gps';
      const otherLastAt = lastPublishAt(identity, otherKind);
      const ownAge = ownLastAt > 0 ? Date.now() - ownLastAt : Infinity;
      const crossAge = otherLastAt > 0 ? Date.now() - otherLastAt : Infinity;
      const ownSuppressed = ownLastAt > 0 && ownAge >= 0 && ownAge < minimumGap;
      const crossSuppressed = otherLastAt > 0 && crossAge >= 0 && crossAge < CROSS_KIND_BURST_GAP_MS;
      if (ownSuppressed || crossSuppressed) {
        return {
          success: true,
          suppressed: true,
          suppressed_reason: crossSuppressed ? 'location_publish_burst_suppressed' : `${kind}_publish_throttled`,
          retry_after_ms: crossSuppressed ? CROSS_KIND_BURST_GAP_MS - crossAge : minimumGap - ownAge,
        };
      }
    }

    const attemptedAt = Date.now();
    if(minimumGap>0)notePublishAt(email||'current-user',kind,attemptedAt);
    const response = await base44.functions.invoke('logLocation', { ...data, force_publish: false });
    const payload = response?.data || response || {};
    if (payload.error) throw new Error(payload.error);
    if (!payload.success || payload.suppressed) return payload;
    if (minimumGap > 0) notePublishAt(email || 'current-user', kind, attemptedAt);
    // Keep the roster until its normal expiry; realtime events apply the saved
    // GPS locally. Clearing on each fix turned 5-second uploads into roster reads.
    if (forcePublish) clearSnapshotCache();
    return payload;
  });
}

export async function endOfficerLocationSession() {
  const response = await base44.functions.invoke('logLocation', { end_session: true });
  const payload = response?.data || response || {};
  if (payload.error) throw new Error(payload.error);
  clearSnapshotCache();
  return payload;
}

export async function getOfficerLocationSnapshot({ locationOnly = false, force = false, includeLastKnown = false } = {}) {
  const key = cacheKey(locationOnly, includeLastKnown);
  const now = Date.now();
  const cached = snapshotCache.get(key);
  // The administrator location feed is a superset of the ordinary live-map feed.
  // Reuse it instead of spending another getOnDutyUnits request for the same units.
  const compatibleCached = locationOnly && !includeLastKnown ? snapshotCache.get('admin-location') : null;
  if (!force && cached && now - cached.at < SNAPSHOT_TTL_MS) return cached.payload;
  if (!force && compatibleCached && now - compatibleCached.at < SNAPSHOT_TTL_MS) return compatibleCached.payload;
  if (force && cached && now - Number(lastForcedAt.get(key) || 0) < FORCE_REFRESH_DEDUPE_MS) return cached.payload;
  if (inflight.has(key)) return inflight.get(key);
  // The full roster already supplies the ordinary map. Share its pending request
  // as well as its completed derivative; startup must not fetch both shapes.
  if (locationOnly && !includeLastKnown && inflight.has('full')) {
    return inflight.get('full').then(payload => scrubSnapshot({ ...payload, location_only: true, includes_last_known: false }));
  }

  // Never turn a known API throttle into another getOnDutyUnits request. Realtime
  // ActiveOfficer events already update the cached roster locally; keep using that
  // verified snapshot until the shared cooldown expires.
  if ((cached || compatibleCached) && getBase44RequestHealth().criticalRetryAt) {
    return { ...(cached || compatibleCached).payload, stale: true, rate_limited: true };
  }

  if (force) {
    lastForcedAt.set(key, now);
    // A force refresh should invalidate the existing stable request key, not create
    // a brand-new random key. Random cache-busting made every status/location event
    // count as a separate network call and defeated the app-wide dedupe layer.
    clearBase44ReadCacheMatching('function:getOnDutyUnits:');
  }
  const requestPayload = locationOnly
    ? { location_only: true, include_last_known: includeLastKnown }
    : {};
  const request = base44.functions.invoke('getOnDutyUnits', requestPayload)
    .then(response => {
      let rawPayload = response?.data || response || {};
      for(let depth=0;depth<2&&!Array.isArray(rawPayload.units)&&!Array.isArray(rawPayload.users)&&rawPayload.data&&typeof rawPayload.data==='object';depth++)rawPayload=rawPayload.data;
      if (rawPayload.error) throw new Error(rawPayload.error);
      // Defense in depth: never let a legacy backend/client return an IP/network
      // estimate (for example ±50,000m) to any Pathfinder map as a live officer fix.
      if(!Array.isArray(rawPayload.units)&&!Array.isArray(rawPayload.users))throw new Error('Officer roster returned an invalid response.');
      const cachedAt = Date.now();
      // Reapply newer authoritative events to a request that began before
      // the status changed, rather than replacing the board with stale data.
      for(const [id,entry] of latestDutyEvents){
        if(cachedAt-entry.at>5*60*1000){latestDutyEvents.delete(id);continue;}
        if(Array.isArray(rawPayload.units))rawPayload.units=applyOfficerLocationEvent(rawPayload.units,entry.event);
        if(Array.isArray(rawPayload.users))rawPayload.users=applyOfficerLocationEvent(rawPayload.users,entry.event);
      }
      for(const [id,entry] of latestPositionEvents){
        if(cachedAt-entry.received>120000){latestPositionEvents.delete(id);continue;}
        if(entry.received<now&&(entry.event?.data?.live_location_hidden===true||entry.event?.data?.session_active===false||entry.event?.type==='delete'))continue;
        if(Array.isArray(rawPayload.units))rawPayload.units=applyOfficerLocationEvent(rawPayload.units,entry.event);
        if(Array.isArray(rawPayload.users))rawPayload.users=applyOfficerLocationEvent(rawPayload.users,entry.event);
      }
      const payload = {...scrubSnapshot(rawPayload),verified_at:new Date(cachedAt).toISOString()};
      snapshotCache.set(key, { at: cachedAt, payload });
      // A full roster contains the live-location fields required by ordinary map
      // consumers. Cache a live-only derivative so a simultaneous map request does
      // not spend a second getOnDutyUnits call with a different request body.
      if (key === 'full') {
        const liveOnlyPayload = scrubSnapshot({ ...payload, location_only: true, includes_last_known: false });
        snapshotCache.set('location', { at: cachedAt, payload: liveOnlyPayload });
      }
      return payload;
    })
    .catch(error => {
      const fallback = snapshotCache.get(key) || (locationOnly ? snapshotCache.get('admin-location') : null);
      if (fallback?.payload) return { ...fallback.payload, stale: true, rate_limited: /429|throttl|rate limit/i.test(String(error?.message || '')) };
      throw error;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, request);
  return request;
}

export async function getOfficerLocationHistory(officerEmail) {
  if (!officerEmail) return [];
  const response = await base44.functions.invoke('getOnDutyUnits', { history_email: officerEmail });
  const payload = response?.data || response || {};
  if (payload.error) throw new Error(payload.error);
  return Array.isArray(payload.history) ? payload.history : [];
}

const locationListeners=new Set();
let sharedLocationSubscriptions=[];
function localDutyChange(e){
  const d=e.detail||{};
  if(!d.status||(!d.officer_id&&!d.email))return;
  const event={type:'update',id:d.officer_id,directory_profile:true,data:{id:d.officer_id,email:d.email,status:d.status,dispatch_duty_active:d.dispatch_duty_active,dispatch_duty_locked:d.dispatch_duty_locked,status_since:d.last_updated,last_updated:d.last_updated}};
  applyRealtimeEventToSnapshotCache(event);
  for(const fn of [...locationListeners])try{fn(event);}catch{}
}
export function subscribeOfficerLocationChanges(listener) {
  if(typeof listener!=='function')return ()=>{};
  locationListeners.add(listener);
  if(locationListeners.size===1)window.addEventListener('bps-officer-status-changed',localDutyChange);
  if(!sharedLocationSubscriptions.length){
    for(const name of ['ActiveOfficer','User']){
      try{
        const unsubscribe=base44.entities[name].subscribe(rawEvent=>{
          const event=name==='User'?{...rawEvent,directory_profile:true}:rawEvent;
          if(name==='User'&&event.type==='delete')clearSnapshotCache();
          else applyRealtimeEventToSnapshotCache(event);
          for(const fn of [...locationListeners]){try{fn(event);}catch(error){console.warn('[Roster] Listener failed:',error?.message);}}
        });
        if(typeof unsubscribe==='function')sharedLocationSubscriptions.push(unsubscribe);
      }catch{/* Canonical refresh remains active. */}
    }
  }
  return ()=>{
    locationListeners.delete(listener);
    if(!locationListeners.size){
      window.removeEventListener('bps-officer-status-changed',localDutyChange);
      for(const unsubscribe of sharedLocationSubscriptions){try{unsubscribe();}catch{}}
      sharedLocationSubscriptions=[];
    }
  };
}
