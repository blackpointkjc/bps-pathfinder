import {isDispatchDuty} from "../../shared/dispatchDuty.ts";
const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { createClientFromRequest } from 'npm:@base44/sdk';
const __portalReauthAfter = '2026-11-01T22:38:04.000Z';
async function __portalLoginIsCurrent(request,sdk,user){
 try{
  if(!user||user.disabled||user.termination_date||['suspended','denied','terminated'].includes(String(user.account_status||'').toLowerCase())||['suspended','terminated'].includes(String(user.employment_status||'').toLowerCase()))return false;
  const token=String(request.headers.get('authorization')||request.headers.get('on-behalf-of')||'').replace(/^Bearer\s+/i,'');
  if(!token)return false;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(v=>v.toString(16).padStart(2,'0')).join('');
  const rows=await sdk.asServiceRole.entities.PortalAuthSession.filter({token_hash:hash},'-created_date',1),session=rows[0];
  return !!session&&session.user_id===user.id&&!session.revoked&&Date.parse(session.started_at)>=Date.parse(__portalReauthAfter)&&Date.now()-Date.parse(session.last_activity_at)<13*60*60*1000;
 }catch{return false;}
}
const __limitFullAccess = (user:any) => user && String(user.id)!=='6ae7d733d4b1a647cd3e6f38' ? {...user,additional_roles:(user.additional_roles||[]).filter((role:any)=>String(role).toLowerCase()!=='full_access')} : user;

const lower = (value: unknown) => String(value || '').trim().toLowerCase();
const hasCoordinates = (lat: any, lon: any) => lat != null && lon != null && String(lat).trim() !== '' && String(lon).trim() !== '' && Number.isFinite(Number(lat)) && Number.isFinite(Number(lon)) && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180 && !(Number(lat) === 0 && Number(lon) === 0);
const list = (value: any) => Array.isArray(value) ? value.map(lower).filter(Boolean) : String(value || '').split(',').map(lower).filter(Boolean);

function distanceMiles(lat1: number, lon1: number, lat2: number, lon2: number) {
  const r = 3958.8;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return r * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function hasRole(user: any, role: string) {
  return (user?.additional_roles || []).map(lower).includes(lower(role));
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function withRetry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error:any) {
      lastError = error;
      const message = lower(error?.message || error?.response?.data?.error);
      if (Number(error?.status || error?.response?.status) === 429 || /rate limit|too many requests|429/.test(message)) throw error;
      const transient = message.includes('rate limit') || message.includes('429') || message.includes('timeout') || message.includes('temporar') || message.includes('500');
      if (!transient || attempt === attempts - 1) throw error;
      await wait(attempt === 0 ? 250 : 750);
    }
  }
  throw lastError;
}

function managementSiteGroup(value:any){
 const text=String(value||'').trim().toLowerCase();
 if(/creighton|armstrong/.test(text))return 'north';
 if(/oliver crossing|oliver/.test(text))return 'oliver';
 if(/chippenham/.test(text))return 'chippenham';
 return '';
}
function resolveManagementClockInGroup(entry:any){
 if(!entry?.clock_in||entry.clock_out||entry.archived===true)return '';
 const at=Date.parse(entry.clock_in);
 if(!Number.isFinite(at)||at>Date.now())return '';
 // Management assignment geography must come from the actual open TimeEntry.
 // Never infer the clock-in site from a CAD/GPS session's reported location.
 return managementSiteGroup([entry.location,entry.location_name,entry.site_name,entry.location_id,entry.site_id,entry.property_id].filter(Boolean).join(' '));
}

// TimeClock stores "Site name - address"; use exact ID/name/address or the
// exact site-name portion, not a substring or a division-wide match.
function clockedAtProperty(entry:any,property:any){
 if(!entry?.clock_in||entry.clock_out||entry.archived===true||property?.id==='public-helpme')return false;
 const at=Date.parse(entry.clock_in);if(!Number.isFinite(at)||at>Date.now())return false;
 const normalize=(v:any)=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
 const location=normalize(entry.location);
 const site=normalize(property.site_name),address=normalize(property.address),id=normalize(property.id);
 const entryId=normalize(entry.location_id||entry.site_id||entry.property_id);
 return Boolean((entryId&&entryId===id)||(location&&(location===id||location===site||location===address||(site&&address&&location===site+' - '+address)||(site&&location.split(/\s+-\s+|:\s+/)[0]===site))));
}
function isFieldOfficer(user: any) {
  if(isDispatchDuty(user))return false;
  const rank = lower(user?.rank);
  if (!user?.email || user?.termination_date || user.disabled || ['suspended','terminated','inactive','denied'].includes(lower(user.account_status)) || ['suspended','terminated'].includes(lower(user.employment_status))) return false;
  if (hasRole(user, 'client') || hasRole(user, 'student') || hasRole(user, 'pending')) return false;
  if (Boolean(user.dispatch_role) && !hasRole(user, 'officer')) return false;
  return hasRole(user, 'officer') || ['officer', 'unarmed officer', 'senior officer', 'corporal', 'sergeant', 'first sergeant', 'lieutenant', 'captain', 'major', 'lt colonel', 'lieutenant colonel', 'colonel'].includes(rank);
}

Deno.serve(async (req) => {
  let releaseLease = async () => {};
  let renewLease = async () => {};
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    let user:any = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(() => null);
    if(!user&&__portalService)user={id:'automatic-dispatch-service',role:'dispatch',additional_roles:[],is_service:true};
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const authorized = user.is_service === true || user.role === 'admin' || user.role === 'dispatch' || Boolean(user.dispatch_role)
      || hasRole(user, 'full_access') || hasRole(user, 'cad_access') || hasRole(user, 'supervisor') || hasRole(user, 'dispatch');
    if (!authorized) return Response.json({ error: 'Dispatch or supervisor access required' }, { status: 403 });

    const input = await req.json().catch(() => ({}));
    const callId = String(input.call_id || '');
    const simulation = input.simulation === true;
    if (!callId) return Response.json({ error: 'Missing call_id' }, { status: 400 });

    const activeCall = await withRetry(() => base44.asServiceRole.entities.DispatchCall.get(callId)).catch(() => null);
    const archivedCalls = !activeCall && simulation
      ? await base44.asServiceRole.entities.CallHistory.filter({ original_call_id: callId }, '-archived_date', 1)
      : [];
    const call = activeCall || archivedCalls?.[0] || null;
    // Keep every automatic-dispatch check lightweight. The prior implementation
    // loaded thousands of unrelated accounting/CAD rows on every refresh, which
    // made a healthy dispatch decision vulnerable to rate limits and generic 500s.
    // Resolve the exact alert/property first, then load only operational datasets.
    if (!call) return Response.json({ error: 'Call not found' }, { status: 404 });
    if (!simulation && (call.time_closed || ['cleared', 'cancelled', 'canceled', 'closed', 'completed', 'resolved'].includes(lower(call.status)))) return Response.json({ success: true, skipped: true, reason: 'Call is no longer active' });
    const publicCall=call.source==='public_helpme';
    // Evaluate new public calls immediately; a recently authenticated
    // dispatcher is not necessarily watching CAD. Existing assigned units and
    // officer eligibility still protect against duplicate/unsafe assignment.

    let alert = input.property_alert_id
      ? await withRetry(() => base44.asServiceRole.entities.PropertyAlert.get(String(input.property_alert_id))).catch(() => null)
      : (await withRetry(() => base44.asServiceRole.entities.PropertyAlert.filter({ callId }, '-created_date', 1)))?.[0] || null;
    if(!alert&&publicCall){alert=await base44.asServiceRole.entities.PropertyAlert.create({callId,propertyId:'public-helpme',propertyName:'Public request for assistance',callIncident:call.incident,callLocation:call.location,callTime:call.time_received,time_received:call.time_received,callStatus:call.status,callPriority:call.priority,source_key:'public-helpme:'+callId,distanceMeters:0,acknowledged:false});}
    if (!alert || String(alert.callId) !== callId) return Response.json({ error: 'No property alert is linked to this CAD call' }, { status: 400 });
    if (!simulation && (alert.is_test === true || ['resolved','false_alarm','test'].includes(lower(alert.lifecycle_status)))) return Response.json({ success:true, skipped:true, reason:'Alert is not active' });
    // GRAC dispatch eligibility expires 15 minutes after the ORIGINAL agency
    // received time, not 15 minutes after Pathfinder discovered the incident.
    const isExternalAgency=['richmond','henrico','chesterfield'].includes(lower(call.source))||lower(call.source).startsWith('grac')||lower(call.source_channel).startsWith('grac');
    const utc=(value)=>{const raw=String(value||'').trim();return raw?Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)?raw:raw+'Z'):NaN;};
    const receivedAt=utc(call.time_received);
    const detectedAt=utc(alert.created_date);
    const detectionDelay=detectedAt-receivedAt;
    const gracDispatchCurrent=()=>!isExternalAgency||(Number.isFinite(receivedAt)&&Number.isFinite(detectedAt)&&detectionDelay>=-60000&&detectionDelay<15*60000&&Date.now()-receivedAt>=-60000&&Date.now()-receivedAt<15*60000);
    const expiredGrac=()=>Response.json({success:true,skipped:true,mode:'manual_review',decision:'expired',assignment_created:false,reason:'Late upstream incident or 15-minute dispatch cutoff reached; manual review only'});
    const incidentAt=utc(call.time_received||alert.callTime||alert.time_received||call.created_date);
    const incidentAgeMs=Date.now()-incidentAt;
    if(!simulation&&(call.manual_dismissed===true||call.time_cleared||(publicCall&&(!Number.isFinite(incidentAt)||incidentAt<=0||incidentAgeMs< -60000||incidentAgeMs>15*60000))))
      return Response.json({success:true,skipped:true,reason:'Closed incident or expired public assistance request'});
    if(!simulation&&!gracDispatchCurrent())return expiredGrac();
    // Conditional update of the existing alert is the cross-worker claim. A
    // failed claim/read must never be interpreted as permission to dispatch.
    const token = crypto.randomUUID();
    const leaseMs = 5 * 60_000;
    const alertEntity = base44.asServiceRole.entities.PropertyAlert;
    const claimed = await alertEntity.updateMany({
      id: alert.id,
      $or: [{auto_dispatch_locked_until: {$exists:false}}, {auto_dispatch_locked_until:null},
        {auto_dispatch_locked_until: {$lte:new Date().toISOString()}}],
    }, {$set:{auto_dispatch_lock_token:token,auto_dispatch_locked_until:new Date(Date.now()+leaseMs).toISOString()}});
    if (claimed.updated !== 1) return Response.json({success:true,skipped:true,reason:'evaluation_in_progress'});
    releaseLease = async () => {
      await alertEntity.updateMany({id:alert.id,auto_dispatch_lock_token:token},
        {$set:{auto_dispatch_lock_token:'',auto_dispatch_locked_until:new Date(0).toISOString()}});
    };
    renewLease = async () => {
      const renewed = await alertEntity.updateMany({
        id:alert.id,auto_dispatch_lock_token:token,auto_dispatch_locked_until:{$gt:new Date().toISOString()}
      }, {$set:{auto_dispatch_locked_until:new Date(Date.now()+leaseMs).toISOString()}});
      if (renewed.updated !== 1) throw new Error('Automatic-dispatch lease expired; retry safely');
    };

    const publicFallback=publicCall&&alert.propertyId==='public-helpme';
    const property = publicFallback?{id:'public-helpme',site_name:'Public assistance',address:call.location,latitude:call.latitude,longitude:call.longitude,auto_dispatch_enabled:true,auto_dispatch_mode:'live',auto_dispatch_live_approved_at:call.time_received,auto_dispatch_live_approved_by:'public-dispatch-policy',auto_dispatch_response_radius_miles:5}:await withRetry(() => base44.asServiceRole.entities.Location.get(String(alert.propertyId))).catch(() => null);
    if (!property) return Response.json({ error: 'Linked property configuration was not found' }, { status: 400 });
    if(!simulation&&property.active===false)return Response.json({success:true,skipped:true,reason:'Property is inactive'});

    // Automatic assignment is opt-in per property. Shadow remains the default;
    // only an explicit saved live mode may change operational records.
    // Company-wide critical staffing rule: property calls categorized as
    // OFFICER or D.O.A. require four responding eligible units.
    const fourUnitCall = /(?:^|[^A-Z0-9])(?:OFFICER|D\.?\s*O\.?\s*A\.?)(?=$|[^A-Z0-9])/i.test(String(call.incident||''));
    const requiredUnits=Math.max(fourUnitCall?4:1,Number(property.auto_dispatch_required_units||1),property.auto_dispatch_backup_required?2:1);
    const configuredMode = property.auto_dispatch_enabled === true ? (property.auto_dispatch_mode || 'shadow') : 'disabled';
    const liveApproved = Boolean(property.auto_dispatch_live_approved_at && property.auto_dispatch_live_approved_by);
    const requestedMode = ['disabled', 'manual_review', 'live'].includes(configuredMode) ? configuredMode : 'shadow';
    // A stale/direct data edit cannot bypass the Phase 2B administrator approval gate.
    const mode = fourUnitCall || publicCall ? 'live' : requestedMode === 'live' && !liveApproved ? 'manual_review' : requestedMode;
    // Use the property's saved response-radius rule for both recommendations
    // and LIVE assignment. The prior hardcoded 500-meter limit ignored the Admin
    // setting and rejected otherwise eligible clocked-in officers.
    const radius = Math.min(100, Math.max(0.1, Number(property.auto_dispatch_response_radius_miles || 5)));
    const nearbyLimitMeters = radius * 1609.344;

    // A completed live evaluation is the permanent idempotency receipt for this
    // property-alert event. Refreshes, ingestion reconnects, and timed rechecks
    // must never assign or announce the same alert again.
    if (mode === 'live' && !simulation) {
      const completed = await base44.asServiceRole.entities.AutoDispatchEvaluation.filter({
        property_alert_id: alert.id,
        mode: 'live',
        decision: 'assigned',
        $or: [{superseded_by:{$exists:false}},{superseded_by:null},{superseded_by:''}],
      }, '-evaluated_at', 1);
      if (completed?.length && (completed[0].recommended_unit_ids||[]).length>=requiredUnits) {
        const selectedIds = new Set((completed[0].recommended_unit_ids || []).map(String));
        return Response.json({
          success: true,
          mode: 'live',
          shadow_mode: false,
          simulation: false,
          assignment_created: false,
          unit_status_changed: false,
          duplicate_event: true,
          call_id: callId,
          decision: 'assigned',
          recommendations: (completed[0].ranking || []).filter((item: any) => selectedIds.has(String(item.unit_id))),
          excluded_units: completed[0].excluded_units || [],
          evaluation_id: completed[0].id,
          staffing_shortfall: 0,
          message: 'This property alert was already assigned. No duplicate action was taken.',
        });
      }
    }

    let users = await withRetry(() => base44.asServiceRole.entities.User.list('-updated_date', 750));
    let activeOfficers = await withRetry(() => base44.asServiceRole.entities.ActiveOfficer.list('-last_update', 300));
    let timeEntries = await withRetry(() => base44.asServiceRole.entities.TimeEntry.filter({ archived: { $ne: true }, $or: [{ clock_out: null }, { clock_out: '' }, { clock_out: { $exists: false } }] }, '-clock_in', 1500));
    let assignments = await withRetry(() => base44.asServiceRole.entities.CallAssignment.filter({ call_id: callId }, '-assigned_at', 800));

    const propertyLat = property.latitude == null || property.latitude === '' ? NaN : Number(property.latitude);
    const propertyLon = property.longitude == null || property.longitude === '' ? NaN : Number(property.longitude);
    if (!Number.isFinite(propertyLat) || !Number.isFinite(propertyLon)) {
      // Never derive false (0,0) coordinates from null. No safe geographic
      // auto-assignment is possible; retain the CAD call for dispatch review.
      return Response.json({success:true,mode:'manual_review',decision:'location_unverified',assignment_created:false,reason:'Address could not be verified for automatic officer assignment. Call remains active for dispatcher review.'});
    }

    // Admin-only test units make Phase 2A simulation deterministic without
    // modifying production users, live GPS sessions, assignments, or statuses.
    // They exist only in memory for this request.
    if (simulation && Array.isArray(input.test_units)) {
      if (user.role !== 'admin') {
        return Response.json({ error: 'Administrator access is required for synthetic dispatch tests' }, { status: 403 });
      }
      const nowIso = new Date().toISOString();
      users = input.test_units.map((unit: any, index: number) => ({
        id: String(unit.id || `simulation-unit-${index + 1}`),
        email: String(unit.email || `simulation-${index + 1}@example.invalid`),
        full_name: String(unit.name || `Simulation Unit ${index + 1}`),
        unit_number: String(unit.unit_number || `T${index + 1}`),
        rank: String(unit.rank || 'officer'),
        additional_roles: ['officer'],
        status: String(unit.status || 'Available'),
        assigned_location_ids: [property.id],
        division: property.division,
        subdivision: property.subdivision,
        officer_certifications: unit.qualifications || [],
        equipment: unit.equipment || [],
      }));
      activeOfficers = input.test_units.map((unit: any, index: number) => ({
        id: `simulation-session-${index + 1}`,
        officer_email: String(unit.email || `simulation-${index + 1}@example.invalid`),
        unit_number: String(unit.unit_number || `T${index + 1}`),
        status: String(unit.status || 'Available'),
        session_active: unit.session_active !== false,
        clock_in_time: unit.clock_in_time || nowIso,
        last_update: unit.last_update || nowIso,
        gps_updated_at: unit.gps_updated_at || nowIso,
        accuracy: unit.accuracy ?? 10,
        latitude: unit.latitude,
        longitude: unit.longitude,
        current_location: property.site_name || property.address,
      }));
      timeEntries = input.test_units.filter((unit: any) => unit.session_active !== false).map((unit: any, index: number) => ({
        id: `simulation-entry-${index + 1}`,
        officer_email: String(unit.email || `simulation-${index + 1}@example.invalid`),
        clock_in: unit.clock_in_time || nowIso,
        location: property.site_name || property.address,
        archived: false,
      }));
      assignments = [];
    }

    const requiredQualifications = list(property.auto_dispatch_required_qualifications);
    const requiredEquipment = list(property.auto_dispatch_required_equipment);
    const requiredRanks = list(property.auto_dispatch_required_ranks);
    const now = Date.now();
    const freshCutoff = now - 2 * 60 * 1000;
    const heartbeatCutoff = now - 5 * 60 * 1000;

    const activeByEmail = new Map<string, any>();
    for (const active of activeOfficers || []) {
      const email = lower(active.officer_email);
      if (!email) continue;
      const previous = activeByEmail.get(email);
      if (!previous || new Date(active.last_update || active.updated_date || 0).getTime() > new Date(previous.last_update || previous.updated_date || 0).getTime()) {
        activeByEmail.set(email, active);
      }
    }
    const openEntryByEmail = new Map<string, any>();
    for (const entry of timeEntries || []) {
      const email = lower(entry.officer_email);
      if (!email || !entry.clock_in || entry.clock_out || entry.archived === true) continue;
      const previous = openEntryByEmail.get(email);
      if (!previous || new Date(entry.clock_in).getTime() > new Date(previous.clock_in).getTime()) {
        openEntryByEmail.set(email, entry);
      }
    }
    const ranked: any[] = [];
    const excluded: any[] = [];
    for (const officer of users || []) {
      if (!isFieldOfficer(officer)) continue;
      const reasons: string[] = [];
      const email = lower(officer.email);
      const session = activeByEmail.get(email);
      const openEntry = openEntryByEmail.get(email);
      const onSiteClockIn=clockedAtProperty(openEntry,property);
      const unitNumber=String(session?.unit_number||officer.unit_number||'').trim().replace(/^unit\s*/i,'');
      const isManagementUnit=['101','102'].includes(unitNumber);
      const managementClockInGroup=resolveManagementClockInGroup(openEntry);
      const propertySiteGroup=managementSiteGroup(property.site_name||property.address);
      const sessionAt = new Date(session?.last_update || session?.updated_date || session?.created_date || 0).getTime();
      const liveSessionFresh = Boolean(session && session.session_active !== false
        && Number.isFinite(sessionAt) && sessionAt >= heartbeatCutoff);
      // Dispatch eligibility is live presence and CAD status, independent of payroll punches.
      const status = lower((liveSessionFresh ? session?.status : '') || officer.status || (openEntry ? 'Available' : ''));
      const gpsAt = new Date(session?.gps_updated_at || 0).getTime();
      const accuracy = Number(session?.accuracy);
      const lat = Number(session?.latitude);
      const lon = Number(session?.longitude);
      const reliableGps = Boolean(liveSessionFresh
        && Number.isFinite(gpsAt) && gpsAt >= freshCutoff
        && hasCoordinates(session?.latitude, session?.longitude)
        && session?.accuracy != null && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 100);

      if (!liveSessionFresh) reasons.push('Officer is offline or connection is stale');
      if (!status || !['available','dispatched','enroute','en route','on scene','busy','on patrol'].includes(status)) reasons.push(`Status is ${session?.status || officer.status || 'unknown'}`);
      if (!reliableGps&&!onSiteClockIn) reasons.push('Fresh GPS required for an off-site response');
      const authorizationValues = [
        officer.assigned_location, officer.assigned_location_id, officer.location_id,
        ...(Array.isArray(officer.assigned_locations) ? officer.assigned_locations : []),
        ...(Array.isArray(officer.assigned_sites) ? officer.assigned_sites : []),
        officer.division, officer.subdivision, session?.current_location, openEntry?.location,
      ].map(lower).filter(Boolean);
      const propertyValues = [property.id, property.site_name, property.address, property.division, property.subdivision].map(lower).filter(Boolean);
      const authorizedForProperty = authorizationValues.some(authorization =>
        propertyValues.some(propertyValue => authorization === propertyValue
          || (propertyValue.length >= 4 && (authorization.includes(propertyValue) || propertyValue.includes(authorization))))
      );
      if (officer.dispatch_hold_new_calls === true) reasons.push('Dispatch hold blocks new calls');

      const officerQualifications = [
        ...list(officer.officer_certifications),
        ...list(officer.certifications),
        ...list(officer.qualifications),
        ...list(officer.licenses),
      ];
      const officerEquipment = [
        ...list(officer.equipment),
        ...list(officer.assigned_equipment),
        ...list(officer.vehicle_type),
        ...list(officer.assigned_vehicle),
      ];
      const missingQualifications = requiredQualifications.filter((item: string) => !officerQualifications.includes(item));
      const missingEquipment = requiredEquipment.filter((item: string) => !officerEquipment.includes(item));
      if (missingQualifications.length) reasons.push(`Missing qualification: ${missingQualifications.join(', ')}`);
      if (missingEquipment.length) reasons.push(`Missing equipment: ${missingEquipment.join(', ')}`);
      if (requiredRanks.length && !requiredRanks.includes(lower(officer.rank))) reasons.push('Rank does not meet property policy');

      const distance = reliableGps ? distanceMiles(hasCoordinates(call.latitude, call.longitude) ? Number(call.latitude) : propertyLat, hasCoordinates(call.latitude, call.longitude) ? Number(call.longitude) : propertyLon, lat, lon) : Number.POSITIVE_INFINITY;
      const distanceMeters = Number.isFinite(distance) ? distance * 1609.344 : Number.POSITIVE_INFINITY;
      if(isManagementUnit){
        if(!managementClockInGroup)reasons.push('Management unit must be clocked in at an approved management property');
        const allowedSitePair=(managementClockInGroup==='north'&&propertySiteGroup==='north')||(managementClockInGroup===propertySiteGroup&&['oliver','chippenham'].includes(managementClockInGroup));
        if(managementClockInGroup&&!allowedSitePair)reasons.push('Management unit is restricted to its assigned property area');
        if(!reliableGps)reasons.push('Management unit requires a fresh live GPS position');
        else {
          if(!Number.isFinite(distance)||distance>1)reasons.push('Management unit is more than one mile from this call');
          const clockInLat=Number(openEntry?.clock_in_latitude);
          const clockInLon=Number(openEntry?.clock_in_longitude);
          if(!hasCoordinates(openEntry?.clock_in_latitude,openEntry?.clock_in_longitude)) {
            reasons.push('Management unit clock-in has no verified GPS coordinates');
          } else {
            const distanceFromClockInSite=distanceMiles(clockInLat,clockInLon,lat,lon);
            if(!Number.isFinite(distanceFromClockInSite)||distanceFromClockInSite>1)
              reasons.push('Live GPS is more than one mile from the management unit clock-in site');
          }
        }
      }
      // An open clock-in for the exact affected site takes precedence over distance.
      // Other eligible officers remain backups, or primary if no site officer is eligible.

      const locationFallback = !reliableGps;
      const clockInTime = openEntry?.clock_in || session?.clock_in_time || null;
      const summary = {
        unit_id: officer.id,
        officer_email: officer.email,
        unit_number: session?.unit_number || officer.unit_number || '',
        officer_name: officer.full_name || [officer.first_name, officer.last_name].filter(Boolean).join(' '),
        status: session?.status || officer.status || (openEntry ? 'Available' : ''),
        distance_miles: Number.isFinite(distance) ? Number(distance.toFixed(2)) : null,
        eta_minutes: Number.isFinite(distance) ? Math.max(1, Math.ceil(distance * 2)) : null,
        site_clocked_in:onSiteClockIn,
        location_fallback: locationFallback,
        authorization_fallback: locationFallback && !authorizedForProperty,
        clock_in_time: clockInTime,
      };
      if (reasons.length) {
        excluded.push({ ...summary, reasons });
      } else {
        const score = locationFallback ? 10000 : Number(distance.toFixed(3));
        ranked.push({
          ...summary,
          score,
          reasons: ['Online','Not Out of Service',...(onSiteClockIn?['Clocked in at affected property','Site officer priority']:['Fresh reliable GPS','Ranked by distance to call'])],
        });
      }
    }

    // Read persisted assignment history, not roster order, for fair rotation.
    const workload = new Map<string, {open:number,last:number}>();
    if (ranked.length && !simulation) {
      const ids = ranked.map(r => String(r.unit_id));
      const recent = await withRetry(() => base44.asServiceRole.entities.CallAssignment.filter({unit_id:{$in:ids}}, '-assigned_at', 1000));
      for (const a of recent || []) {
        const id = String(a.unit_id);
        if (!ids.includes(id) || String(a.call_id) === callId) continue;
        const w = workload.get(id) || {open:0,last:0};
        if (!a.cleared_at && !['cleared','cancelled','canceled','closed','completed','resolved'].includes(lower(a.status))) w.open++;
        w.last = Math.max(w.last, Date.parse(a.assigned_at || '') || 0);
        workload.set(id,w);
      }
    }
    ranked.sort((a, b) => {
      if(Boolean(a.site_clocked_in)!==Boolean(b.site_clocked_in))return a.site_clocked_in?-1:1;
      const aw = workload.get(String(a.unit_id)) || {open:0,last:0};
      const bw = workload.get(String(b.unit_id)) || {open:0,last:0};
      const busy = (r:any) => !['available','on patrol'].includes(lower(r.status));
      if (busy(a) !== busy(b)) return busy(a) ? 1 : -1;
      if (aw.open !== bw.open) return aw.open - bw.open;
      // At the same property rotate by longest time since assignment. Off-site
      // units retain nearest-first priority, rotating within a quarter mile.
      if (!a.site_clocked_in && Math.abs(a.score-b.score)>0.25) return a.score-b.score;
      if (aw.last !== bw.last) return aw.last-bw.last;
      if (a.score !== b.score) return a.score-b.score;
      return String(a.unit_id).localeCompare(String(b.unit_id));
    });
    const existingCallAssignments = (assignments || []).filter((item: any) =>
      String(item.call_id) === callId && !['cleared', 'cancelled','canceled','closed','completed','resolved'].includes(lower(item.status))
    );
    const existingAssignedUnitIds = new Set([...existingCallAssignments.map((item: any) => String(item.unit_id)),...(call.assigned_units||[]).map(String)]);
    const previouslyCleared=new Set((assignments||[]).filter((a:any)=>lower(a.status)==='cleared').map((a:any)=>String(a.unit_id)));
    const remainingUnitsRequired = Math.max(0, requiredUnits - existingAssignedUnitIds.size);
    const newRecommendations = ranked
      .filter((item: any) => !existingAssignedUnitIds.has(String(item.unit_id))&&!previouslyCleared.has(String(item.unit_id)))
      .slice(0, remainingUnitsRequired);
    const existingAssignmentSummaries = existingCallAssignments.map((assignment: any) => {
      const officer = (users || []).find((item: any) => String(item.id) === String(assignment.unit_id));
      const session = activeByEmail.get(lower(officer?.email));
      const lat = Number(session?.latitude);
      const lon = Number(session?.longitude);
      const distance = hasCoordinates(session?.latitude, session?.longitude)
        ? distanceMiles(hasCoordinates(call.latitude, call.longitude) ? Number(call.latitude) : propertyLat, hasCoordinates(call.latitude, call.longitude) ? Number(call.longitude) : propertyLon, lat, lon)
        : Number.NaN;
      return {
        unit_id: String(assignment.unit_id),
        officer_email: officer?.email || '',
        unit_number: session?.unit_number || officer?.unit_number || '',
        officer_name: officer?.full_name || [officer?.first_name, officer?.last_name].filter(Boolean).join(' '),
        status: session?.status || officer?.status || assignment.status || '',
        distance_miles: Number.isFinite(distance) ? Number(distance.toFixed(2)) : null,
        eta_minutes: Number.isFinite(distance) ? Math.max(1, Math.ceil(distance * 2)) : null,
        role: assignment.role || 'backup',
        already_assigned: true,
      };
    });
    let recommendations = [...existingAssignmentSummaries, ...newRecommendations];
    let totalStaffedUnits = existingAssignedUnitIds.size + newRecommendations.length;
    let staffingShortfall = Math.max(0, requiredUnits - totalStaffedUnits);
    let decision = mode === 'disabled' ? 'disabled'
      : mode === 'manual_review' ? 'manual_review'
      : mode !== 'live' || simulation
        ? (recommendations.length ? 'recommended' : 'no_eligible_unit')
        : totalStaffedUnits === 0
          ? 'no_eligible_unit'
          : staffingShortfall > 0 ? 'partially_assigned' : 'assigned';
    const cadNumber = call.agency_cad_number || call.bps_reference || call.call_id || call.id;
    // The assignment row is written before its notifications and call mirror.
    // Resume only assignments owned by this alert if a previous run stopped mid-write.
    const pendingDelivery = existingAssignmentSummaries.filter(summary =>
      existingCallAssignments.some((assignment: any) => String(assignment.unit_id) === summary.unit_id
        && !assignment.cleared_at
        && assignment.description === `Automatically assigned from verified property alert ${alert.id}`));
    const deliveries = [...pendingDelivery, ...newRecommendations];

    await renewLease();
    // Ranking and database reads may take long enough to cross the cutoff.
    if(!simulation&&!gracDispatchCurrent())return expiredGrac();
    let assignmentCreated = false;
    let unitStatusChanged = false;
    if (['assigned', 'partially_assigned'].includes(decision) && deliveries.length) {
      const nowIso = new Date().toISOString();
      const committedNewIds = new Set();
      let expiredDuringDelivery=false;
      const existingAssignedIds = new Set(Array.isArray(call.assigned_units) ? call.assigned_units.map(String) : []);
      const nextAssignedIds = new Set(existingAssignedIds);
      let hasPrimaryAssignment = existingCallAssignments.some((item: any) => lower(item.role) === 'primary');

      for (const recommendation of deliveries) {
        await renewLease();
        if(!gracDispatchCurrent()){expiredDuringDelivery=true;break;}
        const unitId = String(recommendation.unit_id);
        const assignmentRole = recommendation.already_assigned ? recommendation.role : hasPrimaryAssignment ? 'backup' : 'primary';
        hasPrimaryAssignment = true;
        const existingAssignments = await base44.asServiceRole.entities.CallAssignment.filter({ call_id: callId, unit_id: unitId }, '-assigned_at', 20);
        const hasActiveAssignment = (existingAssignments || []).some((item: any) => !['cleared', 'cancelled','canceled','closed','completed','resolved'].includes(lower(item.status)));
        // Automatic dispatch must never resurrect an officer who already cleared this call.
        // A dispatcher can explicitly reassign later through the manual assignment workflow,
        // but realtime/refresh reevaluation cannot recreate the cleared assignment.
        const wasPreviouslyCleared = (existingAssignments || []).some((item: any) => lower(item.status) === 'cleared');
        if (!hasActiveAssignment && (wasPreviouslyCleared || recommendation.already_assigned)) continue;
        if(!hasActiveAssignment&&isDispatchDuty(await base44.asServiceRole.entities.User.get(unitId)))continue;
        // Check again after the last network read and before creating any assignment.
        if(!gracDispatchCurrent()){expiredDuringDelivery=true;break;}
        nextAssignedIds.add(unitId);
        if (!hasActiveAssignment && !wasPreviouslyCleared && !recommendation.already_assigned) {
          await base44.asServiceRole.entities.CallAssignment.create({
            call_id: callId,
            unit_id: unitId,
            role: assignmentRole,
            assigned_at: new Date().toISOString(),
            status: 'pending',
            description: `Automatically assigned from verified property alert ${alert.id}`,
          });
          assignmentCreated = true;
          committedNewIds.add(unitId);
        }

        const officer = (users || []).find((item: any) => String(item.id) === unitId);
        const session = activeByEmail.get(lower(officer?.email));
        const currentId=String(session?.current_call_id||officer?.current_call_id||'');
        const currentStatus=lower(session?.status||officer?.status);
        const queued=Boolean(currentId&&currentId!==callId)||['busy','enroute','en route','on scene','dispatched'].includes(currentStatus)&&currentId!==callId;
        const statusUpdate = {status:'Dispatched',current_call_id:callId,current_call_info:`${cadNumber} · ${call.incident||'Property alert'} · ${property.site_name||property.address}`,last_updated:nowIso,status_since:nowIso};
        const progressed = (existingAssignments || []).some((item: any) => ['accepted','acknowledged','enroute','on_scene','on scene'].includes(lower(item.status)));
        if (!queued && !progressed && (currentId !== callId || currentStatus !== 'dispatched')) {
          if(officer){await base44.asServiceRole.entities.User.update(officer.id,statusUpdate);unitStatusChanged=true;}
          if(session){await base44.asServiceRole.entities.ActiveOfficer.update(session.id,{status:'Dispatched',current_call_id:callId,current_call_info:statusUpdate.current_call_info,last_update:nowIso,session_active:true});unitStatusChanged=true;}
        }
        const linkedUnits=await base44.asServiceRole.entities.Unit.filter({user_id:unitId});
        await Promise.all((linkedUnits||[]).map((unit:any)=>base44.asServiceRole.entities.Unit.update(unit.id,{...(queued?{}:{status:'Dispatched'}),assigned_call_ids:Array.from(new Set([...(unit.assigned_call_ids||[]).map(String),callId])),last_update_at:nowIso})));

        const assignmentEventKey = `autodispatch:${alert.id}:assignment:${unitId}`;
        const existingLogs = await base44.asServiceRole.entities.CallStatusLog.filter({ event_key: assignmentEventKey }, '-created_date', 1);
        if (!existingLogs?.length) {
          const unitLabel = recommendation.unit_number ? `Unit ${recommendation.unit_number}` : (recommendation.officer_name || 'Assigned unit');
          await base44.asServiceRole.entities.CallStatusLog.create({
            call_id: callId,
            incident_type: call.incident || '',
            location: call.location || property.address || '',
            old_status: call.status || '',
            new_status: 'Dispatched',
            unit_id: unitId,
            unit_name: unitLabel,
            notes: queued?'Automatic assignment added to officer queue; current incident retained':assignmentRole === 'primary' ? 'Automatic property-alert primary assignment' : 'Automatic property-alert backup assignment',
            latitude: propertyLat,
            longitude: propertyLon,
            event_key: assignmentEventKey,
            event_type: assignmentRole === 'primary' ? 'unit_dispatched' : 'additional_unit',
            ...(isExternalAgency?{call_received_at:call.time_received}:{}),
            announcement_text: `Property alert. ${unitLabel}, ${queued?'next assignment, after current incident':'respond'} to ${property.site_name || property.address}. ${call.incident || 'Property alert'}. Priority ${call.priority || 'medium'}. CAD number ${cadNumber}.`,
            announcement_priority: call.priority === 'critical' ? 'critical' : call.priority === 'high' ? 'high' : 'normal',
            cad_number: String(cadNumber),
            triggering_action: 'geofenceDispatchAssignment.live',
            audio_enabled: true,
            sensitive: false,
          });
        }

        if (officer?.email) {
          const existingNotifications = await base44.asServiceRole.entities.Notification.filter({ recipient_email: lower(officer.email), related_id: callId, type: 'call_assignment' }, '-created_date', 20);
          if (!existingNotifications?.length) {
            await base44.asServiceRole.entities.Notification.create({
              recipient_email: lower(officer.email),
              type: 'call_assignment',
              title: `Automatic Dispatch · ${cadNumber}`,
              message: `Unit ${recommendation.unit_number || ''}, ${queued?'next assignment after your current call:':'respond to'} ${property.site_name || property.address}. ${call.incident || 'Property alert'}. Priority ${call.priority || 'medium'}. Safety warning: ${property.property_safety_warnings || call.hazards || 'None listed'}.`,
              is_read: false,
              related_id: callId,
              priority: ['critical', 'high'].includes(lower(call.priority)) ? 'critical' : 'high',
              requires_acknowledgment: true,
              source_name: 'Automatic Property Dispatch',
            });
          }
        }
      }

      if(expiredDuringDelivery){
        // Keep assignments actually committed before expiry; never claim that
        // uncommitted backup recommendations were sent.
        if(!assignmentCreated)return expiredGrac();
        recommendations=[...existingAssignmentSummaries,...newRecommendations.filter(item=>committedNewIds.has(String(item.unit_id)))];
        totalStaffedUnits=existingAssignedUnitIds.size+committedNewIds.size;
        staffingShortfall=Math.max(0,requiredUnits-totalStaffedUnits);
        decision=staffingShortfall?'partially_assigned':'assigned';
      }
      await Promise.all([
        base44.asServiceRole.entities.DispatchCall.update(callId, {
          assigned_units: Array.from(nextAssignedIds),
          status: call.status === 'New' ? 'Dispatched' : call.status,
          time_dispatched: call.time_dispatched || nowIso,
        }),
        base44.asServiceRole.entities.PropertyAlert.update(alert.id, {
          lifecycle_status: decision === 'partially_assigned' ? 'partially_assigned' : 'assigned',
          acknowledged: false,
        }),
      ]);
    }

    // A live staffing shortage is a durable operational event. Emit the visual,
    // audio, supervisor notification, and audit record once; timed rechecks
    // update the evaluation but cannot replay this warning.
    if (mode === 'live' && !simulation && staffingShortfall > 0 && gracDispatchCurrent()) {
      const shortageKind = totalStaffedUnits === 0 ? 'no-eligible-unit' : 'backup-shortfall';
      const shortageEventKey = `autodispatch:${alert.id}:staffing-shortfall:${shortageKind}`;
      const existingShortageLogs = await base44.asServiceRole.entities.CallStatusLog.filter({ event_key: shortageEventKey }, '-created_date', 1);
      if (!existingShortageLogs?.length && gracDispatchCurrent()) {
        // A supervisor needs to know what the call is about, where it is, and
        // whether anyone is actually going — not only the CAD number.
        const propertyLabel = property.site_name || property.address || call.location || 'Monitored property';
        const incidentLabel = String(call.incident || 'Property alert').trim();
        const responders = [...existingAssignedUnitIds].map((unitId: any) => {
          const officer = (users || []).find((item: any) => String(item.id) === String(unitId));
          const session = activeByEmail.get(lower(officer?.email));
          const unitNumber = session?.unit_number || officer?.unit_number || '';
          const officerName = officer?.full_name || [officer?.first_name, officer?.last_name].filter(Boolean).join(' ');
          return [unitNumber ? `Unit ${unitNumber}` : '', officerName].filter(Boolean).join(' ');
        }).filter(Boolean);
        const responseLine = responders.length ? `Responding: ${responders.join(', ')}.` : 'No officer responding.';
        const shortageMessage = totalStaffedUnits === 0
          ? `${incidentLabel} at ${propertyLabel}. No eligible unit available, no officer responding. CAD number ${cadNumber}.`
          : `${incidentLabel} at ${propertyLabel}. ${staffingShortfall} additional qualified unit${staffingShortfall === 1 ? '' : 's'} still needed. ${responseLine} CAD number ${cadNumber}.`;
        await base44.asServiceRole.entities.CallStatusLog.create({
          call_id: callId,
          incident_type: call.incident || 'Property alert',
          location: call.location || property.address || '',
          old_status: call.status || '',
          new_status: call.status || 'New',
          notes: shortageMessage,
          event_key: shortageEventKey,
          event_type: totalStaffedUnits === 0 ? 'property_alert' : 'backup_requested',
          call_received_at:call.time_received,
          announcement_text: shortageMessage,
          announcement_priority: ['critical', 'high'].includes(lower(call.priority)) ? lower(call.priority) : 'high',
          cad_number: String(cadNumber),
          triggering_action: 'geofenceDispatchAssignment.staffing_shortfall',
          audio_enabled: true,
          sensitive: false,
        });
        const operationalRecipients = (users || []).filter((recipient: any) => {
          const recipientRoles = new Set((recipient.additional_roles || []).map(lower));
          return recipient.email && (recipient.role === 'admin' || recipient.role === 'dispatch' || Boolean(recipient.dispatch_role)
            || recipientRoles.has('supervisor') || recipientRoles.has('full_access') || recipientRoles.has('cad_access'));
        });
        for (const recipient of operationalRecipients) {
          const notificationTitle = totalStaffedUnits === 0
            ? `No eligible unit available · ${cadNumber}`
            : `Automatic dispatch needs backup · ${cadNumber}`;
          const prior = await base44.asServiceRole.entities.Notification.filter({
            recipient_email: lower(recipient.email),
            related_id: callId,
            title: notificationTitle,
          }, '-created_date', 1);
          if (!prior?.length) await base44.asServiceRole.entities.Notification.create({
            recipient_email: lower(recipient.email),
            type: 'system_issue',
            title: notificationTitle,
            message: shortageMessage,
            is_read: false,
            related_id: callId,
            priority: 'critical',
            requires_acknowledgment: true,
            source_name: 'Automatic Property Dispatch',
          });
        }
        await base44.asServiceRole.entities.AuditLog.create({
          entity_type: 'PropertyAlert',
          entity_id: alert.id,
          action: 'status_change',
          actor_id: user.id,
          actor_name: 'Automatic Property Dispatch',
          before_value: JSON.stringify({ required_units: requiredUnits }),
          after_value: JSON.stringify({ staffed_units: totalStaffedUnits, staffing_shortfall: staffingShortfall, event_key: shortageEventKey }),
          field_changed: 'automatic_dispatch_staffing',
          timestamp: new Date().toISOString(),
          description: shortageMessage,
        }).catch(() => null);
      }
    }
    const eventKey = `autodispatch:${alert.source_key || alert.id}:${mode}${simulation ? ':simulation' : ''}`;
    const evaluationData = {
      event_key: eventKey,
      property_alert_id: alert.id,
      call_id: callId,
      cad_number: call.agency_cad_number || call.call_id || call.bps_reference || '',
      property_id: property.id,
      mode,
      decision,
      recommended_unit_ids: recommendations.map((item: any) => item.unit_id),
      ranking: [...existingAssignmentSummaries, ...ranked.filter((item: any) => !existingAssignedUnitIds.has(String(item.unit_id))&&!previouslyCleared.has(String(item.unit_id)))],
      excluded_units: excluded,
      evaluated_at: new Date().toISOString(),
      evaluated_by: user.id,
      configuration_snapshot: {
        configured_mode: configuredMode,
        live_approved: liveApproved,
        live_approved_at: property.auto_dispatch_live_approved_at || null,
        live_approved_by: property.auto_dispatch_live_approved_by || null,
        response_radius_miles: radius,
        required_units: requiredUnits,
        primary_selection_policy:'site_first_available_least_loaded_rotation_then_nearest',
        staffed_units: totalStaffedUnits,
        staffing_shortfall: staffingShortfall,
        backup_required: Boolean(property.auto_dispatch_backup_required),
        required_qualifications: requiredQualifications,
        required_equipment: requiredEquipment,
        required_ranks: requiredRanks,
        simulation,
        call_source: activeCall ? 'active' : 'archived_test',
      },
      description: simulation
        ? 'Phase 2A safety simulation; no assignment or unit status was changed.'
        : decision === 'assigned' ? 'Verified property alert staffed; eligible clocked-in property officers take precedence, then closest eligible units.'
        : decision === 'partially_assigned' ? `Site-priority eligible unit(s) assigned; ${staffingShortfall} additional qualified unit(s) still required.`
        : decision === 'no_eligible_unit' ? 'No eligible unit available. Manual assignment remains available.' : 'Phase 2 shadow recommendation; no assignment or unit status was changed.',
    };
    await renewLease();
    const existing = await base44.asServiceRole.entities.AutoDispatchEvaluation.filter({ event_key: eventKey, $or:[{superseded_by:{$exists:false}},{superseded_by:null},{superseded_by:''}] }, '-evaluated_at', 1);
    const evaluation = existing?.length
      ? await base44.asServiceRole.entities.AutoDispatchEvaluation.update(existing[0].id, evaluationData)
      : await base44.asServiceRole.entities.AutoDispatchEvaluation.create(evaluationData);

    return Response.json({
      success: true,
      shadow_mode: mode !== 'live' || simulation,
      mode,
      simulation,
      assignment_created: assignmentCreated,
      unit_status_changed: unitStatusChanged,
      call_id: callId,
      property: { id: property.id, name: property.site_name, address: property.address },
      decision,
      recommendations,
      excluded_units: excluded,
      evaluation_id: evaluation?.id,
      staffing_shortfall: staffingShortfall,
      configuration_snapshot: evaluationData.configuration_snapshot,
      message: decision === 'assigned' ? 'Site-priority eligible unit assignment created.'
        : decision === 'partially_assigned' ? `Site-priority eligible unit assigned; ${staffingShortfall} additional qualified unit(s) still required.`
        : decision === 'no_eligible_unit' ? 'No eligible unit available.' : 'Shadow recommendation created. Dispatcher retains full control.',
    });
  } catch (error:any) {
    console.error('geofenceDispatchAssignment failed', error);
    const limited = Number(error?.status || error?.response?.status) === 429 || /rate limit|too many requests|429/i.test(String(error?.message));
    return Response.json({ error: error?.message || 'Unable to evaluate automatic dispatch' }, { status: limited ? 429 : 500, headers:limited ? {'Retry-After':'60'} : {} });
  } finally {
    await releaseLease().catch(error => console.warn('Dispatch lease release deferred to expiry', error?.message));
  }
});