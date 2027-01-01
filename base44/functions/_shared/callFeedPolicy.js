// Shared by the backend feed and every browser live-call consumer.
export const ACTIVE_WINDOW_MS = 60 * 60 * 1000;
const TERMINAL = new Set(['cleared', 'cancelled', 'canceled', 'closed', 'completed', 'resolved']);
export function callTimestamp(call) {
  const value = call?.time_received || call?.created_date;
  if (!value) return 0;
  const raw = String(value).trim();
  const stamp = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : raw + 'Z');
  return Number.isFinite(stamp) ? stamp : 0;
}
export function isValidCallRecord(call) {
  if (!call || call.is_test === true || call.is_demo === true || call.is_sample === true) return false;
  const incident = String(call.incident || '').trim();
  const location = String(call.location || '').trim();
  if (!incident || !location || /<\/?(?:html|body|table|script|div)\b/i.test(incident + location)) return false;
  if (/^(?:incident(?: type)?|call type|time received|loading\.{0,3}|no (?:active )?calls(?: found)?)$/i.test(incident)) return false;
  // A record typed as Test/Demo/Sample is a placeholder, never a live incident.
  if (/^(?:test|demo|sample|testing)$/i.test(incident) || /^(?:test|demo|sample|testing)$/i.test(location)) return false;
  return !['test', 'demo', 'sample'].includes(String(call.lifecycle_status || '').toLowerCase());
}
export function isVisibleActiveCall(call, now = Date.now()) {
  if (!isValidCallRecord(call) || call.manual_dismissed === true || call.time_cleared || call.time_closed
    || TERMINAL.has(String(call.status || '').trim().toLowerCase())) return false;
  const stamp = callTimestamp(call);
  const imported=['richmond','henrico','chesterfield'].includes(String(call.source||'').toLowerCase());
  const locallyAssigned=Array.isArray(call.pathfinder_assignment_unit_ids)&&call.pathfinder_assignment_unit_ids.length>0;
  // An old property alert or assigned_units mirror is not evidence that GRAC
  // still has this incident. A genuine outstanding local assignment is separate.
  if(imported&&call.pathfinder_source_absent===true&&!locallyAssigned)return false;
  const retained = call.pathfinder_source_active===true || (!imported && call.pathfinder_property_alert===true) || (Array.isArray(call.pathfinder_assignment_unit_ids)&&call.pathfinder_assignment_unit_ids.length>0) || ['public_helpme','dispatch_manual','field_initiated','CAD clone'].includes(call.source) || (call.agency==='BPS' && call.cad_number_source==='bps_internal' && !call.external_call_id) || (!imported && Array.isArray(call.assigned_units) && call.assigned_units.some(id=>String(id||'').trim()));
  return stamp > 0 && stamp <= now + 120000 && (retained || now - stamp <= ACTIVE_WINDOW_MS);
}

// Map presentation has its own strict rolling hour. Retention for CAD
// work queues or local assignments never extends the map marker window.
export const LIVE_MAP_WINDOW_MS=60*60*1000;
export function isRecentActiveMapIncident(call,now=Date.now()){
 const received=callTimestamp(call);
 return isVisibleActiveCall(call,now)&&call.property_closed!==true&&received>now-LIVE_MAP_WINDOW_MS&&received<=now;
}
export function isLiveMapCall(call,now=Date.now()){
 if(!isRecentActiveMapIncident(call,now))return false;
 const lat=call.latitude,lng=call.longitude;
 if(lat==null||lng==null||String(lat).trim()===''||String(lng).trim()==='')return false;
 const y=Number(lat),x=Number(lng);
 return Number.isFinite(y)&&Number.isFinite(x)&&Math.abs(y)<=90&&Math.abs(x)<=180&&!(x===0&&y===0);
}