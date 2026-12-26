const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { isOutOfOffice } from './absencePolicy.ts';
import { createClientFromRequest } from 'npm:@base44/sdk';
import { readBriefingSource, briefingRetryAt } from './sourceRead.ts';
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

    const input = await req.json().catch(() => ({}));
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
    const previousDate = new Date(today+'T12:00:00Z'); previousDate.setUTCDate(previousDate.getUTCDate()-1);
    const yesterday=previousDate.toISOString().slice(0,10);
    async function completeRows(name:string, query:any = null) {
      const rows:any[]=[];
      for(let skip=0;skip<10000;skip+=500) {
        const entity=base44.asServiceRole.entities[name];
        const page=query ? await entity.filter(query,'-id',500,skip) : await entity.list('-id',500,skip);
        rows.push(...page);
        if(page.length<500)return rows;
      }
      throw new Error(name+' list exceeds the complete briefing limit');
    }
    const email = lower(me.email);
    const roles = new Set([me.role, ...(me.additional_roles || [])].filter(Boolean).map(lower));
    const operational = !roles.has('client') && !roles.has('student') && me.user_type !== 'client';
    const officerLike = operational && (roles.has('officer') || roles.has('supervisor') || me.role === 'admin' || me.role === 'dispatch');
    const supervisorLike = me.role === 'admin' || roles.has('supervisor') || roles.has('full_access') || (me.is_supervisor === true || ['corporal','first sergeant','sergeant','sgt','lieutenant','lt','lt colonel','lt col','lieutenant colonel','captain','major','colonel'].includes(String(me.rank || '').toLowerCase().replace(/[.]/g, '').trim()));
    const sourceErrors: string[] = [];

    const readDeadline=Date.now()+24000;
    async function loadSource(label: string, loader: () => Promise<any>, options: { required?: boolean; fallback?: any; reportError?: boolean; attempts?: number } = {}) {
      const fallback = options.fallback ?? [];
      let lastError: any = null;
      try {
        return await readBriefingSource(JSON.stringify([me.id, [...roles].sort(), today, label]), loader, readDeadline) ?? fallback;
      } catch (error) { lastError = error; }
      console.error(`getWelcomeBriefingData could not load ${label}`, lastError);
      if (options.reportError !== false) sourceErrors.push(label);
      if (options.required) throw lastError || new Error(`Unable to load ${label}`);
      return fallback;
    }

    // Lightweight live briefing refresh. The full staffing snapshot is a series
    // of expensive service-role reads; rerunning it for each new mention/task
    // starved the queue and left the cards showing stale counts.
    if (input.section === 'activity') {
      const [mentions, announcements, receipts, notifications, assignedTasks] = [
        operational ? await loadSource('Teams mentions', () => base44.asServiceRole.entities.ChatMention.filter({ recipient_email: me.email, read: false }, '-created_date', 100)) : [],
        await loadSource('announcements', () => base44.asServiceRole.entities.Announcement.list('-created_date', 100)),
        await loadSource('announcement receipts', () => base44.asServiceRole.entities.AnnouncementReceipt.filter({ user_email: me.email }, '-read_at', 300)),
        await loadSource('notifications', () => base44.asServiceRole.entities.Notification.filter({ recipient_email: me.email, is_read: false }, '-created_date', 100)),
        supervisorLike && !isOutOfOffice(me)
          ? await loadSource('assigned tasks', () => base44.asServiceRole.entities.Task.filter({ assigned_to: me.id, status: { $in: ['open', 'in_progress'] } }, '-created_date', 100))
          : [],
      ];
      return Response.json({ success: true, section: 'activity', mentions, announcements,
        receipts, notifications, assignedTasks, sourceErrors, updated_at: new Date().toISOString(),
        retry_after: briefingRetryAt() });
    }

    // Load property alerts before the large staffing/communications snapshot.
    // Project only the fields the briefing uses, and offer a small recovery request
    // so a failed alert read does not rerun every company-wide query.
    const propertyFields = ['id', 'created_date', 'callId', 'propertyId', 'propertyName',
      'callIncident', 'callLocation', 'callPriority', 'callStatus', 'cadNumber',
      'callTime', 'time_received', 'lifecycle_status', 'is_test', 'acknowledged'];
    const propertyAlerts = operational
      ? await loadSource('property alerts', () => completeRows('PropertyAlert', {created_date:{$gte:new Date(Date.now()-90*86400000).toISOString()}}))
      : [];
    const propertyAlertReceipts = operational
      ? await loadSource('property alert receipts', () => base44.asServiceRole.entities.PropertyAlertReceipt.filter({ user_email: email }, '-dismissed_at', 150, 0, ['id', 'call_id', 'property_id', 'dismissed_at']))
      : [];
    if (input.section === 'property_alerts') {
      return Response.json({ success: true, propertyAlerts, propertyAlertReceipts, sourceErrors, retry_after: briefingRetryAt() });
    }

    // IMPORTANT: keep these reads serialized. This snapshot runs at login and feeds
    // many cards at once. Parallel service-role bursts previously triggered 429s;
    // the old safe() wrapper then replaced the failed sources with empty arrays,
    // causing false "0 / none found" briefing results.
    const recentUserTimeEntries = officerLike
      ? await loadSource('your time entries', () => base44.asServiceRole.entities.TimeEntry.filter({ officer_email: me.email }, '-clock_in', 20), { required: false })
      : [];

    const liveOfficers = officerLike
      ? await loadSource('your live duty session', () => base44.asServiceRole.entities.ActiveOfficer.filter({ officer_email: me.email }, '-last_update', 5), { required: false })
      : [];

    const allSchedules = operational
      ? await loadSource("today's schedule", () => completeRows('Schedule', {shift_date:{$gte:yesterday,$lte:today},archived:{$ne:true}}), { required: false })
      : [];

    const timeEntries = operational
      ? await loadSource('active staffing/time entries', () => completeRows('TimeEntry', {clock_out:null,archived:{$ne:true}}), { required: false })
      : [];

    const allUsers = operational
      ? await loadSource('company users', () => completeRows('User'), { required: false })
      : [];

    const allUnits = operational
      ? await loadSource('CAD units', () => base44.asServiceRole.entities.Unit.list('-last_update_at', 250), { required: false })
      : [];

    const allLiveOfficers = operational
      ? await loadSource('live officer sessions', () => base44.asServiceRole.entities.ActiveOfficer.list('-last_update', 250), { required: false })
      : [];

    const vehicleAssignments = officerLike
      ? await loadSource('vehicle assignments', () => base44.asServiceRole.entities.VehicleAssignment.filter({ assignment_date: today }, '-created_date', 100))
      : [];

    const overrides = officerLike
      ? await loadSource('status overrides', () => base44.asServiceRole.entities.OfficerStatusOverride.filter({ officer_id: me.id, active: true }, '-created_date', 10))
      : [];

    // Communications and secondary briefing sources are optional, but failures are
    // reported to the UI instead of being indistinguishable from a genuine zero.
    const mentions = operational
      ? await loadSource('Teams mentions', () => base44.asServiceRole.entities.ChatMention.filter({ recipient_email: me.email, read: false }, '-created_date', 100))
      : [];

    const announcements = await loadSource('announcements', () => base44.asServiceRole.entities.Announcement.list('-created_date', 100));
    const receipts = await loadSource('announcement receipts', () => base44.asServiceRole.entities.AnnouncementReceipt.filter({ user_email: me.email }, '-read_at', 300));
    const notifications = await loadSource('notifications', () => base44.asServiceRole.entities.Notification.filter({ recipient_email: me.email, is_read: false }, '-created_date', 50), { attempts: 1 });

    const assignedTasks = supervisorLike && !isOutOfOffice(me)
      ? await loadSource('assigned tasks', () => base44.asServiceRole.entities.Task.filter({ assigned_to: me.id, status: { $in: ['open', 'in_progress'] } }, '-created_date', 50), { attempts: 1 })
      : [];


    // PropertyAlert already contains the call/lifecycle snapshot used by this UI.
    const dispatchCalls: any[] = [];

    const units = officerLike ? (allUnits || []).filter((unit: any) => String(unit.user_id || '') === String(me.id)) : [];
    const ownEmails=new Set([me.email,me.work_email,me.pathfinder_email,me.microsoft_email,me.outlook_email,...(me.email_aliases||[])].map(lower).filter(Boolean));
    const schedules = officerLike ? (allSchedules || []).filter((shift: any) => ownEmails.has(lower(shift.officer_email))) : [];

    return Response.json({
      success: true,
      today,
      sourceErrors,
      retry_after: briefingRetryAt(),
      messages: [],
      mentions,
      announcements,
      receipts,
      notifications,
      propertyAlerts,
      propertyAlertReceipts,
      recentUserTimeEntries,
      liveOfficers,
      units,
      assignedTasks,
      schedules,
      vehicleAssignments,
      overrides,
      allUsers,
      allUnits,
      allLiveOfficers,
      allSchedules,
      timeEntries,
      dispatchCalls,
    });
  } catch (error) {
    console.error('getWelcomeBriefingData failed', error);
    return Response.json({ error: error?.message || 'Unable to load welcome briefing' }, { status: 500 });
  }
});
