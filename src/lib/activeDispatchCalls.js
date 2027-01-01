import {noteCadRead,noteCadReadFailure,noteCadSourceHealth,getConfirmedCadRead} from '@/lib/cadSourceHealth';
import { callTimestamp, isVisibleActiveCall } from '../../base44/functions/_shared/callFeedPolicy.js';
import { base44,getBase44RequestHealth } from '@/api/base44Client';
import { withRequestTimeout } from '@/lib/requestTimeout';

const CACHE_KEY = 'bps-cad-active-calls-v9';
const terminalStatuses=new Set(['cleared','cancelled','canceled','closed','completed','resolved']);
const closedEvents=new Map();
const eventsDuringRead = new Map();
const rowClosed=row=>row?.manual_dismissed===true||Boolean(row?.time_cleared||row?.time_closed)||terminalStatuses.has(String(row?.status||'').trim().toLowerCase());
const eventStamp=row=>{const raw=String(row?.updated_date||row?.time_cleared||'');return raw?Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)?raw:raw+'Z')||0:0;};
export function filterKnownClosedCalls(rows){return (rows||[]).filter(row=>!closedEvents.has(String(row?.id||'')));}
function patchSnapshot(rows, event) {
 const id = String(event?.data?.id || event?.id || '');
 if (!id) return rows;
 if (event.type === 'delete' || rowClosed(event.data)) return rows.filter(row => String(row.id) !== id);
 const prior = rows.find(row => String(row.id) === id);
 if (!event.data || (!prior && event.type !== 'create')) return rows;
 if (prior && eventStamp(prior) > eventStamp(event.data) && eventStamp(event.data)) return rows;
 const next = { ...prior, ...event.data, id };
 return prior ? rows.map(row => row === prior ? next : row) : [next, ...rows].slice(0, 500);
}

export function recordCadRealtimeEvent(event){
 const id=String(event?.data?.id||event?.id||'');if(!id)return;
 const row=event?.data||{};
 const closed=event.type==='delete'||rowClosed(row);
 if(closed){closedEvents.set(id,{at:Date.now(),version:eventStamp(row)||Date.now(),deleted:event.type==='delete'});}
 else if(event.type==='create'||event.type==='update'&&!closedEvents.get(id)?.deleted&&row.status&&eventStamp(row)>0&&eventStamp(row)>(closedEvents.get(id)?.version||0)){closedEvents.delete(id);}
 if (inFlight) eventsDuringRead.set(id, event);
 if (!closed && Array.isArray(memoryRows)) memoryRows = patchSnapshot(memoryRows, event);
 if (!closed && Array.isArray(lastGoodRows)) lastGoodRows = patchSnapshot(lastGoodRows, event);
 for(const [key,entry] of closedEvents)if(Date.now()-entry.at>CACHE_MAX_AGE_MS)closedEvents.delete(key);
 if(closed){if(Array.isArray(memoryRows))memoryRows=filterKnownClosedCalls(memoryRows);if(Array.isArray(lastGoodRows))lastGoodRows=filterKnownClosedCalls(lastGoodRows);try{const cached=JSON.parse(window.localStorage.getItem(CACHE_KEY)||'null');if(cached&&Array.isArray(cached.calls))saveLastGoodCalls(filterKnownClosedCalls(cached.calls),cached.savedAt);}catch{}}
}

const CACHE_MAX_AGE_MS = 65 * 60 * 1000;
const MEMORY_DEDUPE_MS = 24_000;
let inFlight = null;
let memoryRows = null;
let memoryRowsAt = 0;
let requestBackoffUntil = 0;
let lastGoodRows=null;
const BACKEND_FEED_LIMIT = 500;
const SEMANTIC_DUPLICATE_WINDOW_MS = 10 * 60 * 1000;
const isPublicAlias=id=>/^(web-|rva-)/.test(String(id||''));
const normalizedLocation=call=>normalizedText(call?.location).replace(/\b(?:blk|block)\b/g,' ').replace(/\s+/g,' ').trim();
function normalizedText(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function filterVisibleActiveCalls(rows = []) {
  return filterKnownClosedCalls(rows).filter(call => isVisibleActiveCall(call));
}

function preferCall(current, candidate) {
  if (!current) return candidate;
  const score = call =>
    (call?.pathfinder_source_active===true ? 16 : 0) +
    (call?.official_cad_verified && (call?.agency_cad_number || call?.call_id) ? 8 : 0)
    + (call?.agency_cad_number ? 4 : 0)
    + (call?.external_call_id ? 2 : 0)
    + (Array.isArray(call?.assigned_units) && call.assigned_units.length ? 2 : 0)
    + (call?.latitude && call?.longitude ? 1 : 0);
  const currentScore = score(current);
  const candidateScore = score(candidate);
  if (candidateScore !== currentScore) return candidateScore > currentScore ? candidate : current;
  return callTimestamp(candidate) >= callTimestamp(current) ? candidate : current;
}

export function dedupeOperationalCalls(rows = []) {
  const sorted = filterVisibleActiveCalls(rows).sort((a, b) => callTimestamp(b) - callTimestamp(a));
  const stable = new Map();
  const unkeyed = [];

  for (const call of sorted) {
    const descriptionKey = String(call?.description || '').match(/\[GRAC:([^\]]+)\]/)?.[1];
    const explicitlyLocal=['CAD clone','dispatch_manual','field_initiated'].includes(call?.source);
    const stableKey = explicitlyLocal ? 'local:'+String(call.id) : call?.external_call_id
      || (call?.agency_cad_number ? `${call.source || call.agency || ''}:cad:${call.agency_cad_number}` : '')
      || descriptionKey
      || '';
    if (!stableKey) {
      unkeyed.push(call);
      continue;
    }
    const scopedKey = normalizedText(call.agency) + ':' + stableKey;
    stable.set(scopedKey, preferCall(stable.get(scopedKey), call));
  }

  const candidates = [...stable.values(), ...unkeyed].sort((a, b) => callTimestamp(b) - callTimestamp(a));
  const result = [];
  for (const call of candidates) {
    const incident = normalizedText(call?.incident);
    const location = normalizedLocation(call);
    const stamp = callTimestamp(call);
    const duplicateIndex = result.findIndex(existing =>
      incident
      && !(existing.id!==call.id && ([existing.source,call.source].some(source=>['CAD clone','dispatch_manual','field_initiated'].includes(source))))
      && normalizedText(existing?.agency) === normalizedText(call?.agency)
      && !(existing?.agency_cad_number && call?.agency_cad_number && existing.agency_cad_number !== call.agency_cad_number)
      && !(existing?.external_call_id && call?.external_call_id && existing.external_call_id !== call.external_call_id && (!(isPublicAlias(existing.external_call_id)||isPublicAlias(call.external_call_id)) || callTimestamp(existing)!==stamp))
      && location
      && normalizedText(existing?.incident) === incident
      && normalizedLocation(existing) === location
      && Math.abs(callTimestamp(existing) - stamp) <= SEMANTIC_DUPLICATE_WINDOW_MS
    );
    if (duplicateIndex >= 0) {
      result[duplicateIndex] = preferCall(result[duplicateIndex], call);
    } else {
      result.push(call);
    }
  }
  return result.sort((a,b)=>Number(Boolean(b.pathfinder_source_active||b.pathfinder_property_alert||b.pathfinder_assignment_unit_ids?.length||b.assigned_units?.length))-Number(Boolean(a.pathfinder_source_active||a.pathfinder_property_alert||a.pathfinder_assignment_unit_ids?.length||a.assigned_units?.length))||callTimestamp(b)-callTimestamp(a));
}

function readLastGoodCalls() {
  try {
    const cached = JSON.parse(window.localStorage.getItem(CACHE_KEY) || 'null');
    if (!cached || !Array.isArray(cached.calls)) return [];
    if (Date.now() - Number(cached.savedAt || 0) > CACHE_MAX_AGE_MS) return [];
    return filterVisibleActiveCalls(cached.calls);
  } catch {
    return [];
  }
}

export function saveLastGoodCalls(calls, savedAt=Date.now()) {
  if (!Array.isArray(calls)) return;
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify({
      savedAt,
      calls,
    }));
  } catch {
    // The live result remains authoritative when storage is unavailable.
  }
}

/**
 * Load operational CAD rows through one bounded backend read. Concurrent dashboard
 * consumers share the same promise. If the function is unavailable during an
 * update, fall back to the entity SDK; if both fail, preserve the last confirmed
 * queue instead of turning a transient request failure into an empty screen.
 */
export async function loadActiveDispatchCallRows(limit = 100) {
  if (Array.isArray(memoryRows) && Date.now() - memoryRowsAt < MEMORY_DEDUPE_MS) {
    return filterVisibleActiveCalls(memoryRows).slice(0, limit);
  }
  const sharedRetry=Date.parse(getBase44RequestHealth().criticalRetryAt||"")||0;
  if (Date.now() < Math.max(requestBackoffUntil,sharedRetry)) {
    if (Array.isArray(memoryRows)) return filterVisibleActiveCalls(memoryRows).slice(0, limit);
    const cached = readLastGoodCalls();
    if (Array.isArray(lastGoodRows))return filterVisibleActiveCalls(lastGoodRows).slice(0,limit);
    if (cached.length) return cached.slice(0, limit);
    throw Object.assign(new Error('Active calls are waiting for the API retry window.'),{status:429,retry_after_ms:Math.max(requestBackoffUntil,sharedRetry)-Date.now()});
  }
  if (inFlight) return (await inFlight).slice(0, limit);

  inFlight = (async () => {
    let primaryError;
    try {
      // Read the operational queue through the service-role function. Direct entity
      // reads depend on each viewer's RLS and were leaving Command Dashboard blank
      // for valid CAD/supervisor accounts even though active calls existed.
      const response = await withRequestTimeout(
        // Every consumer uses the same backend request shape. Components ask for
        // 100/200/500 rows, which previously produced separate cache keys and
        // three network calls for the same feed during one page load.
        base44.functions.invoke('getActiveDispatchCalls', { limit: BACKEND_FEED_LIMIT }),
        12000,
        'Active call feed',
      );
      const payload = response?.data || response || {};
      if (payload.error) throw new Error(payload.error);
      const calls = payload.calls;
      if (!Array.isArray(calls)) throw new Error('Active call feed returned an invalid response.');
      const reconciled = [...eventsDuringRead.values()].reduce(patchSnapshot, calls);
      const deduped = dedupeOperationalCalls(reconciled);
      memoryRows = deduped;
      lastGoodRows=deduped;
      noteCadSourceHealth(payload.source_health);
      const serverReadAt = Date.parse(payload.fetched_at || '');
      memoryRowsAt = Number.isFinite(serverReadAt) ? Math.min(serverReadAt, Date.now()) : Date.now();
      saveLastGoodCalls(deduped,memoryRowsAt);
      if (payload.stale === true) {
        noteCadReadFailure(payload.warnings?.join('; ') || 'Live call snapshot could not refresh.');
        requestBackoffUntil = Date.now() + Math.max(0, Number(payload.retry_after_ms) || 0);
      } else {
        noteCadRead(memoryRowsAt);
        requestBackoffUntil = 0;
      }
      return deduped;
    } catch (error) {
      primaryError = error;
      noteCadReadFailure(error);
      const serverWait = Number(error?.response?.data?.retry_after_ms || error?.data?.retry_after_ms);
      // Live calls resume quickly after a throttle; a long server pause must not
      // leave the queue frozen on its last snapshot for minutes.
      if (Number.isFinite(serverWait) && serverWait > 0) requestBackoffUntil = Date.now() + Math.min(20000, serverWait);
      if (Number(error?.status || error?.response?.status) === 429 || /429|rate limit|too many requests/i.test(String(error?.message || error?.response?.data?.error || ''))) {
        const retrySeconds=Number(String(error?.message||error?.response?.data?.error||'').match(/retry after\s+(\d+(?:\.\d+)?)\s*s/i)?.[1]);
        requestBackoffUntil=Date.now()+Math.min(20000,Math.max(2000,Number(error?.retry_after_ms)||(Number.isFinite(retrySeconds)?retrySeconds*1000:8000)));
        if (Array.isArray(lastGoodRows)) return filterVisibleActiveCalls(lastGoodRows);
        const cached = readLastGoodCalls();
        if (cached.length) return cached;
        throw error;
      }
    }

    // Never fall back to an unverified raw entity list: historical open statuses
    // are exactly what inflated the active board to the 500-row response cap.
    if(Array.isArray(lastGoodRows))return filterVisibleActiveCalls(lastGoodRows);
    const cached = readLastGoodCalls();
    if (cached.length) return cached;
    throw primaryError;
  })().finally(() => {
    inFlight = null;
    eventsDuringRead.clear();
  });

  return (await inFlight).slice(0, limit);
}

export function clearActiveDispatchCallMemoryCache() {
  memoryRows = null;
  memoryRowsAt = 0;
}

export { readLastGoodCalls };
export function readSharedActiveCalls(limit = 500) {
  return filterVisibleActiveCalls(memoryRows || lastGoodRows || readLastGoodCalls()).slice(0, limit);
}

export const getActiveDispatchCallReadTime = getConfirmedCadRead;