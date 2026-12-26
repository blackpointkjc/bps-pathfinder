import {releaseClosedCall,isClosedCall} from './releaseClosedCall.ts';
import {isScheduledPlatformJob} from './scheduledPlatformJob.ts';
const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { reconcileAbsences } from './absenceLifecycle.ts';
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

// Coalesce browser monitors on a warm function instance; mutation endpoints run an immediate sync.
let absenceSweep:Promise<any>|null=null;
let absenceLastRun=0;
let absenceLastResult:any=null;
async function sharedAbsenceSweep(entities:any){
 if(absenceSweep)return absenceSweep;
 if(absenceLastResult&&Date.now()-absenceLastRun<55000)return absenceLastResult;
 absenceSweep=reconcileAbsences(entities);
 try{absenceLastResult=await absenceSweep;absenceLastRun=Date.now();return absenceLastResult;}
 finally{absenceSweep=null;}
}
const STALE_SESSION_LIMIT_MS = 8 * 60 * 60 * 1000;

const lower = (value: unknown) => String(value || '').trim().toLowerCase();

async function hasOpenTimeEntry(base44: any, email: string) {
  const rows = await base44.asServiceRole.entities.TimeEntry.filter({
    officer_email: email,
    archived: { $ne: true },
    $or: [{ clock_out: null }, { clock_out: '' }, { clock_out: { $exists: false } }],
  }, '-clock_in', 1).catch(() => []);
  return Boolean(rows?.length);
}

async function retireLiveOfficer(base44: any, email: string, forceStatus: string | null = null) {
  const mine = await base44.asServiceRole.entities.ActiveOfficer.filter({ officer_email: email }, '-last_update', 100).catch(() => []);
  const now = new Date().toISOString();
  await Promise.all(mine.map((row: any) => base44.asServiceRole.entities.ActiveOfficer.update(row.id, {
    // App/browser presence is separate from duty status. Preserve status and last
    // known GPS unless Clock Out explicitly supplies a new status.
    session_active: false,
    ...(forceStatus ? { status: forceStatus } : {}),
    last_update: now,
    heading: null,
    speed: 0,
    ...(forceStatus === 'Out of Service' ? { current_call_info: '' } : {}),
  }).catch(() => null)));
  return mine.length;
}

async function setOutOfService(base44: any, officer: any, reason: string, alertSupervisors: boolean, prefetchedUnits: any[] | null = null) {
  const now = new Date().toISOString();
  const update = {
    status: 'Out of Service',
    status_since: now,
    last_updated: now,
    current_call_id: null,
    current_call_info: null,
  };

  await base44.asServiceRole.entities.User.update(officer.id, update);

  const units = prefetchedUnits || await base44.asServiceRole.entities.Unit.list(undefined, 1000).catch(() => []);
  const linked = (units || []).filter((unit: any) =>
    unit.user_id === officer.id || lower(unit.user_email) === lower(officer.email)
  );
  await Promise.all(linked.map((unit: any) => base44.asServiceRole.entities.Unit.update(unit.id, {
    status: 'Out of Service',
    last_update_at: now,
    last_updated: now,
    assigned_call_ids: [],
  }).catch(() => null)));

  if (alertSupervisors) {
    await base44.asServiceRole.entities.SupervisorChatMessage.create({
      message: `STATUS ALERT: ${officer.full_name || officer.email || 'Officer'} ${reason}`,
      sender_name: 'Pathfinder CAD System',
      sender_email: 'system@pathfinder.local',
    }).catch(() => null);
  }

  return { id: officer.id, email: officer.email, status: 'Out of Service' };
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const job=await req.clone().json().catch(()=>({}));
    const rawJobUser=await base44.auth.me().catch(()=>null);
    const scheduledJob=isScheduledPlatformJob(rawJobUser,job)&&(job.action==='sweep');
    if(job.scheduled===true&&!scheduledJob)return Response.json({error:'Unauthorized scheduled operation'},{status:403});
    if(scheduledJob&&job.dry_run===true)return Response.json({success:true,dry_run:true,job:'enforceOfficerDutyStatus'});
    const __portalCaller=scheduledJob?rawJobUser:__limitFullAccess(__portalAppIdentity(rawJobUser));
    if(!scheduledJob&&__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const caller = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'sweep');

    if (action === 'reconcile_absences') {
      const roles=new Set((caller.additional_roles||[]).map(lower));
      if(caller.role!=='admin'&&!roles.has('full_access')&&!roles.has('supervisor')&&!roles.has('cad_access')&&!roles.has('officer')) return Response.json({error:'Operational access required'},{status:403});
      return Response.json({success:true,absence:await sharedAbsenceSweep(base44.asServiceRole.entities)});
    }
    if (action === 'session_start') {
      // Refreshing/reopening Pathfinder is never a duty-status transition.
      return Response.json({ success: true, changed: false, status: caller.status || 'Out of Service' });
    }

    if (action === 'logout') {
      const clockedIn = await hasOpenTimeEntry(base44, caller.email);
      const retired = await retireLiveOfficer(base44, caller.email);
      if (clockedIn) {
        // Signing out of the app ends presence only. The open TimeEntry keeps the
        // officer's CAD status locked until they actually Clock Out.
        return Response.json({ success: true, changed: false, status: caller.status || 'Available', clocked_in: true, retired_live_records: retired });
      }
      if (lower(caller.status) === 'out of service') {
        return Response.json({ success: true, changed: false, status: 'Out of Service', retired_live_records: retired });
      }
      const result = await setOutOfService(base44, caller, 'signed out while not clocked in.', false);
      return Response.json({ success: true, changed: true, officer: result, retired_live_records: retired });
    }

    if (action === 'clock_out') {
      const result = lower(caller.status) === 'out of service'
        ? { id: caller.id, email: caller.email, status: 'Out of Service' }
        : await setOutOfService(base44, caller, 'clocked out of duty.', false);
      const retired = await retireLiveOfficer(base44, caller.email, 'Out of Service');
      return Response.json({ success: true, changed: lower(caller.status) !== 'out of service', officer: result, retired_live_records: retired });
    }

    if (action === 'self_check') {
      // Health checks may report connectivity, but never alter duty status.
      return Response.json({ success: true, changed: false, status: caller.status || 'Out of Service', clocked_in: await hasOpenTimeEntry(base44, caller.email) });
    }

    const absence = await sharedAbsenceSweep(base44.asServiceRole.entities);
    // Server health sweep retires only stale browser presence. It never changes
    // CAD duty status. Open TimeEntry remains authoritative until Clock Out.
    const activeSessions = await base44.asServiceRole.entities.ActiveOfficer.list('-last_update', 2000).catch(() => []);
    const referenced=[...new Set((activeSessions||[]).filter((s:any)=>s.current_call_id&&s.session_active!==false).map((s:any)=>String(s.current_call_id)))];
    let closedPointersRepaired=0;
    if(referenced.length){
      const known=await base44.asServiceRole.entities.DispatchCall.filter({id:{$in:referenced}},'-updated_date',referenced.length);
      for(const call of known||[])if(isClosedCall(call)){
        try{await releaseClosedCall(base44.asServiceRole.entities,call);closedPointersRepaired++;}
        catch(error:any){console.warn('Closed call release retry pending',call.id,error?.message);}
      }
    }
    const staleCutoff = Date.now() - STALE_SESSION_LIMIT_MS;
    const stampNow = new Date().toISOString();
    let retired = 0;
    for (const session of activeSessions || []) {
      if (session?.session_active === false) continue;
      const stamp = new Date(session?.last_update || session?.updated_date || session?.created_date || 0).getTime();
      if (!Number.isFinite(stamp) || stamp > staleCutoff) continue;
      const updated = await base44.asServiceRole.entities.ActiveOfficer.update(session.id, {
        session_active: false,
        last_update: stampNow,
        heading: null,
        speed: 0,
      }).catch(() => null);
      if (updated) retired += 1;
    }

    // A punch left open beyond a full day is a forgotten clock-out. It must not
    // hold an offline officer on duty, so their presence and stored status are
    // retired here; CAD, the unit board and the personnel directory then agree.
    const MAX_LIVE_SHIFT_MS = 24 * 60 * 60 * 1000;
    const openEntries = await base44.asServiceRole.entities.TimeEntry.filter({
      archived: { $ne: true },
      $or: [{ clock_out: null }, { clock_out: '' }, { clock_out: { $exists: false } }],
    }, '-clock_in', 500).catch(() => []);
    const abandoned = (openEntries || []).filter((entry: any) => {
      const startedAt = Date.parse(String(entry?.clock_in || ''));
      return Number.isFinite(startedAt) && startedAt <= Date.now() - MAX_LIVE_SHIFT_MS;
    });
    const abandonedOutOfService: string[] = [];
    if (abandoned.length) {
      const emails = [...new Set(abandoned.map((entry: any) => lower(entry.officer_email)).filter(Boolean))];
      const signedIn = new Set((activeSessions || []).filter((session: any) => {
        if (session?.session_active === false) return false;
        const stamp = new Date(session?.last_update || session?.updated_date || session?.created_date || 0).getTime();
        return Number.isFinite(stamp) && stamp > staleCutoff;
      }).map((session: any) => lower(session.officer_email)));
      const officers = await base44.asServiceRole.entities.User.filter({ email: { $in: emails } }).catch(() => []);
      for (const officer of officers || []) {
        const email = lower(officer.email);
        if (!email || signedIn.has(email) || lower(officer.status) === 'out of service') continue;
        await retireLiveOfficer(base44, email, 'Out of Service');
        await setOutOfService(base44, officer, 'shift was left open beyond 24 hours while offline.', false);
        abandonedOutOfService.push(email);
      }
    }

    return Response.json({
      success: true,
      checked: (activeSessions || []).length,
      forced_out_of_service: [],
      stale_sessions_retired: retired,
      abandoned_shifts_cleared: abandonedOutOfService,
      closed_pointers_repaired:closedPointersRepaired,
      absence,
    });
  } catch (error: any) {
    console.error('enforceOfficerDutyStatus failed:', error);
    return Response.json({ error: error?.message || 'Unable to enforce officer duty status' }, { status: 500 });
  }
});