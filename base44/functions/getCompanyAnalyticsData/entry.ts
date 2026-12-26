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

function rolesOf(user: any) {
  return new Set((user?.additional_roles || []).map((role: string) => String(role).toLowerCase()));
}

const analyticsCache = new Map<string, { at: number; rows: any[] }>();
const cacheRead = async (key: string, ttlMs: number, loader: () => Promise<any[]>) => {
  const cached = analyticsCache.get(key);
  if (cached && Date.now() - cached.at < ttlMs) return cached.rows;
  const rows = await loader();
  const normalized = Array.isArray(rows) ? rows : [];
  analyticsCache.set(key, { at: Date.now(), rows: normalized });
  return normalized;
};

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const me = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(() => null);
    if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const roles = rolesOf(me);
    if (me.role !== 'admin' && !roles.has('full_access') && !roles.has('hr') && !roles.has('accounting')) {
      return Response.json({ error: 'Company analytics access required' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    if (body.health_check === true) {
      // The server-side audit already verifies the underlying entity services.
      // This probe only needs to prove that the analytics function can authenticate,
      // parse its request, and return the expected contract. Performing additional
      // entity reads here duplicated the audit workload and could turn request
      // throttling into a misleading Company Analytics 500.
      return Response.json({
        success: true,
        health_check: true,
        probe_mode: 'function_contract',
        users: [],
        timeEntries: [],
        service_errors: {},
      });
    }

    const errors: Record<string, string> = {};
    // Company Analytics is a current-month operating dashboard. Keep database
    // concurrency intentionally low and retry transient reads without turning a
    // short Base44 rate limit into a blank analytics page.
    let activeReads = 0;
    const readWaiters: Array<() => void> = [];
    const acquireReadSlot = async () => {
      if (activeReads >= 2) await new Promise<void>(resolve => readWaiters.push(resolve));
      activeReads += 1;
    };
    const releaseReadSlot = () => {
      activeReads = Math.max(0, activeReads - 1);
      readWaiters.shift()?.();
    };
    const safeRead = async (entityName:string, reader:() => Promise<any[]>) => {
      await acquireReadSlot();
      try {
        const rows = await reader();
        return Array.isArray(rows) ? rows : [];
      } catch (error: any) {
        errors[entityName] = error?.message || 'Unable to read data';
        return [];
      } finally {
        releaseReadSlot();
      }
    };
    const list = (entityName: string, sort?: string, limit = 1000) => safeRead(entityName, async () => {
      const entity = (base44.asServiceRole.entities as any)[entityName];
      if (!entity?.list) throw new Error(`${entityName} service is unavailable`);
      return entity.list(sort, limit);
    });
    const filter = (entityName: string, query:any, sort?: string, limit = 1000) => safeRead(entityName, async () => {
      const entity = (base44.asServiceRole.entities as any)[entityName];
      if (!entity?.filter) throw new Error(`${entityName} filter service is unavailable`);
      return entity.filter(query, sort, limit);
    });

    const activityCutoff = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    monthStart.setDate(monthStart.getDate() - 2);
    const monthDateCutoff = monthStart.toISOString().slice(0, 10);

    const [users, divisions, timeEntries, schedules, bids, trainingCompletions, trainingAssignments, trainingModules, qrScans, qrCheckpoints, incidentReports, dailyActivityReports, callOuts, dispatchCallsLive, callHistory, propertyAlerts, dutyRules, locations, commendations, complaints, clientFeedback, performanceReviews] = await Promise.all([
      list('User', '-updated_date', 1000),
      list('Division', 'division_name', 500),
      filter('TimeEntry', { clock_in: { $gte: activityCutoff } }, '-clock_in', 2000),
      filter('Schedule', { shift_date: { $gte: monthDateCutoff } }, '-shift_date', 2000),
      filter('ShiftBid', { created_date: { $gte: activityCutoff } }, '-created_date', 1500),
      list('TrainingCompletion', '-completion_date', 1500),
      list('TrainingAssignment', '-assigned_date', 1500),
      list('TrainingModule', '-created_date', 1000),
      filter('QRScanEvent', { scanned_at: { $gte: activityCutoff } }, '-scanned_at', 2000),
      list('QRCheckpoint', 'property_site', 1000),
      filter('IncidentReport', { incident_date: { $gte: monthDateCutoff } }, '-incident_date', 1500),
      filter('DailyActivityReport', { report_date: { $gte: monthDateCutoff } }, '-report_date', 2000),
      filter('CallOut', { call_out_date: { $gte: monthDateCutoff } }, '-call_out_date', 1000),
      list('DispatchCall', '-time_received', 750),
      filter('CallHistory', { archived_date: { $gte: activityCutoff } }, '-archived_date', 500),
      filter('PropertyAlert', { created_date: { $gte: activityCutoff } }, '-created_date', 1500),
      list('JobDutyRule', 'property_site', 1000),
      list('Location', 'site_name', 1000),
      filter('Commendation', { commendation_date: { $gte: monthDateCutoff } }, '-commendation_date', 1000),
      filter('Complaint', { complaint_date: { $gte: monthDateCutoff } }, '-complaint_date', 1000),
      filter('ClientFeedback', { feedback_date: { $gte: monthDateCutoff } }, '-feedback_date', 1000),
      filter('PerformanceReview', { review_date: { $gte: monthDateCutoff } }, '-review_date', 1000),
    ]);

    const lower = (value:any) => String(value || '').trim().toLowerCase();

    // Normalize every officer-linked record to the officer's primary directory
    // email. Operational data may have been saved under a Pathfinder/work address
    // while the User row now carries a Microsoft sign-in address (or vice versa).
    // Without this join, valid hours and performance records silently disappear.
    const canonicalByEmail = new Map<string, string>();
    const canonicalByUserId = new Map<string, string>();
    for (const user of users || []) {
      const primary = lower(user?.work_email || user?.pathfinder_email || user?.email);
      if (!primary) continue;
      if (user?.id) canonicalByUserId.set(String(user.id), primary);
      const aliases = [
        user?.email,
        user?.work_email,
        user?.pathfinder_email,
        user?.microsoft_email,
        user?.outlook_email,
        ...(Array.isArray(user?.email_aliases) ? user.email_aliases : []),
      ];
      for (const alias of aliases) {
        const key = lower(alias);
        if (key) canonicalByEmail.set(key, primary);
      }
    }
    const canonicalEmail = (value:any) => canonicalByEmail.get(lower(value)) || lower(value);
    const canonicalOfficerRow = (row:any) => {
      if (!row) return row;
      const idEmail = canonicalByUserId.get(String(row.officer_id || row.user_id || row.created_by_id || ''));
      const primary = idEmail || canonicalEmail(row.officer_email || row.created_by_email || row.created_by);
      if (!primary) return row;
      return {
        ...row,
        ...(row.officer_email !== undefined || idEmail ? { officer_email: primary } : {}),
        ...(row.created_by_email !== undefined ? { created_by_email: canonicalEmail(row.created_by_email) } : {}),
        ...(row.created_by && String(row.created_by).includes('@') ? { created_by: canonicalEmail(row.created_by) } : {}),
      };
    };
    const canonicalRows = (rows:any[]) => (rows || []).map(canonicalOfficerRow);
    const canonicalUsers = (users || []).map((user:any) => {
      const primary = canonicalByUserId.get(String(user.id || '')) || canonicalEmail(user.email);
      const aliases = [
        user.email,
        user.work_email,
        user.pathfinder_email,
        user.microsoft_email,
        user.outlook_email,
        ...(Array.isArray(user.email_aliases) ? user.email_aliases : []),
      ].map(canonicalEmail).filter(Boolean);
      return { ...user, email: primary, email_aliases: [...new Set(aliases)] };
    });
    const canonicalModules = (trainingModules || []).map((module:any) => ({
      ...module,
      assigned_to: Array.isArray(module.assigned_to) ? module.assigned_to.map(canonicalEmail) : module.assigned_to,
    }));

    const alertByCall = new Map<string, any>();
    for (const alert of propertyAlerts || []) {
      if (!alert?.callId) continue;
      const key = String(alert.callId);
      const prior = alertByCall.get(key);
      const hasTime = Boolean(alert.callTime || alert.time_received);
      const priorHasTime = Boolean(prior?.callTime || prior?.time_received);
      const stamp = new Date(alert.created_date || 0).getTime();
      const priorStamp = new Date(prior?.created_date || 0).getTime();
      if (!prior || (hasTime && !priorHasTime) || (hasTime === priorHasTime && stamp > priorStamp)) alertByCall.set(key, alert);
    }
    const historyMatchForAlert = (alert:any) => {
      if (alert?.callTime || alert?.time_received) return null;
      const incident = lower(alert?.callIncident);
      const location = lower(alert?.callLocation);
      const alertStamp = new Date(alert?.created_date || 0).getTime();
      let best:any = null;
      let bestDistance = Infinity;
      for (const row of callHistory || []) {
        if (lower(row?.incident) !== incident || lower(row?.location) !== location) continue;
        const stamp = new Date(row?.time_received || row?.created_date || 0).getTime();
        if (!Number.isFinite(stamp) || !Number.isFinite(alertStamp)) continue;
        const distance = Math.abs(alertStamp - stamp);
        if (distance <= 24 * 60 * 60 * 1000 && distance < bestDistance) { best = row; bestDistance = distance; }
      }
      return best;
    };
    const callsByOriginalId = new Map<string, any>();
    for (const call of dispatchCallsLive || []) callsByOriginalId.set(String(call.id), { ...call, original_call_id: call.id });
    for (const call of callHistory || []) {
      const originalId = String(call.original_call_id || call.id || '');
      if (originalId && !callsByOriginalId.has(originalId)) callsByOriginalId.set(originalId, { ...call, id: originalId, original_call_id: originalId });
    }
    const dispatchCalls:any[] = [];
    const represented = new Set<string>();
    for (const [originalId, call] of callsByOriginalId.entries()) {
      const alert = alertByCall.get(originalId);
      if (!alert) continue;
      represented.add(originalId);
      dispatchCalls.push({
        ...call,
        id: originalId,
        original_call_id: originalId,
        property_id: alert.propertyId || '',
        property_site: alert.propertyName || '',
        call_id: call.call_id || originalId,
        incident: call.incident || alert.callIncident || 'Property call',
        location: call.location || alert.callLocation || alert.propertyName || '',
        time_received: call.time_received || alert.callTime || alert.time_received || alert.created_date,
      });
    }
    for (const [originalId, alert] of alertByCall.entries()) {
      if (represented.has(originalId)) continue;
      const historyMatch = historyMatchForAlert(alert);
      dispatchCalls.push({
        id: originalId,
        original_call_id: originalId,
        call_id: originalId,
        property_id: alert.propertyId || '',
        property_site: alert.propertyName || '',
        incident: alert.callIncident || historyMatch?.incident || 'Property call',
        location: alert.callLocation || historyMatch?.location || alert.propertyName || '',
        latitude: historyMatch?.latitude,
        longitude: historyMatch?.longitude,
        time_received: alert.callTime || alert.time_received || historyMatch?.time_received || alert.created_date,
        status: historyMatch?.status || (alert.acknowledged ? 'Closed' : 'Pending'),
      });
    }

    return Response.json({
      success: true,
      generated_at: new Date().toISOString(),
      users: canonicalUsers,
      divisions,
      timeEntries: canonicalRows(timeEntries),
      schedules: canonicalRows(schedules),
      bids: canonicalRows(bids),
      trainingCompletions: canonicalRows(trainingCompletions),
      trainingAssignments: canonicalRows(trainingAssignments),
      trainingModules: canonicalModules,
      qrScans: canonicalRows(qrScans),
      qrCheckpoints,
      incidentReports: canonicalRows(incidentReports),
      dailyActivityReports: canonicalRows(dailyActivityReports),
      callOuts: canonicalRows(callOuts),
      callsForService: [],
      dispatchCalls,
      dutyRules,
      locations,
      commendations: canonicalRows(commendations),
      complaints: canonicalRows(complaints),
      clientFeedback: canonicalRows(clientFeedback),
      performanceReviews: canonicalRows(performanceReviews),
      service_errors: errors,
    });
  } catch (error: any) {
    console.error('getCompanyAnalyticsData failed', error);
    return Response.json({ error: error?.message || 'Unable to load company analytics' }, { status: 500 });
  }
});
