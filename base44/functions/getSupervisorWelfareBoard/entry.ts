const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { createClientFromRequest } from 'npm:@base44/sdk';
import { portalSessionState } from '../../shared/portalLoginGuard.ts';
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

const lower = (v: unknown) => String(v || '').trim().toLowerCase();
const terminalCall = (call: any) => ['cleared','cancelled','canceled','closed','completed','resolved'].includes(lower(call?.status)) || call?.manual_dismissed === true;
const validCoord = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== '' && Number.isFinite(Number(v));
// Duty/welfare records are scoped by assignment rank, not by a client-side
// filter. Command rank Lieutenant+ sees its division; field supervisors see
// only their own substation. Global emergency dispatch itself is unaffected.
const orderedRanks = ['colonel','lt colonel','major','captain','lieutenant','first sergeant','sergeant','corporal','senior officer','officer','unarmed officer'];
const indexRank=(value:any)=>{const name=lower(value).replace(/[.]/g,'');return orderedRanks.indexOf(name==='lieutenant colonel'||name==='lt col'?'lt colonel':name);};
const outranks=(viewer:any,person:any)=>indexRank(viewer.rank)>=0&&indexRank(person.rank)>indexRank(viewer.rank);
const inSupervisorArea = (viewer:any, person:any) => {
  if (!outranks(viewer,person)) return false;
  const supervisorPlatoon = lower(viewer.oversight_platoon || viewer.platoon);
  if ((!supervisorPlatoon || supervisorPlatoon==='command') || lower(person.platoon) !== supervisorPlatoon) return false;
  const senior = ['colonel','lt colonel','lieutenant colonel','major','captain','lieutenant','lt','lt col'].includes(lower(viewer.rank));
  if (!lower(viewer.division) || !lower(viewer.subdivision)) return false;
  if (lower(person.division) !== lower(viewer.division) || lower(person.subdivision) !== lower(viewer.subdivision)) return false;
  return senior || !!(lower(viewer.substation) && lower(person.substation) === lower(viewer.substation));
};


Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&(await portalSessionState(req,base44,__portalCaller)).state==='invalid')return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const me = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(() => null);
    if (!me) return Response.json({ error:'Unauthorized' }, { status:401 });
    const roles = new Set((me.additional_roles || []).map(lower));
    const rank = lower(me.rank);
    const supervisoryRank = ['corporal','first sergeant','sergeant','lieutenant','lt colonel','lieutenant colonel','captain','major','colonel'].includes(rank);
    if (me.role !== 'admin' && lower(me.role) !== 'supervisor' && me.is_supervisor !== true && !roles.has('supervisor') && !roles.has('full_access') && !supervisoryRank) {
      return Response.json({ error:'Supervisor access required' }, { status:403 });
    }

    // One bounded snapshot powers the entire supervisor overview. Read the
    // independent sources together so the board does not wait through five serial
    // database round trips before it can paint.
    const [calls, allAssignments, welfareChecks, statusLogs, users, dutyEntries] = await Promise.all([
      base44.functions.invoke('getActiveDispatchCalls', {limit:500}).then((response:any) => { const data=response?.data||response; if(data?.error||!Array.isArray(data?.calls))throw new Error(data?.error||'Active call feed unavailable'); return data.calls; }),
      base44.asServiceRole.entities.CallAssignment.list('-assigned_at', 600),
      base44.asServiceRole.entities.OfficerWelfareCheck.list('-requested_at', 200),
      base44.asServiceRole.entities.CallStatusLog.list('-created_date', 300),
      base44.asServiceRole.entities.User.list('-updated_date', 750),
      base44.asServiceRole.entities.TimeEntry.list('-clock_in', 750),
    ]);
    const canSeeAllOfficers = me.role === 'admin' || roles.has('full_access');
    const visibleOfficerIds = new Set((users || []).filter((person:any) => canSeeAllOfficers || inSupervisorArea(me, person)).map((person:any) => String(person.id)));
    const visibleOfficerEmails = new Set((users || []).filter((person:any) => canSeeAllOfficers || inSupervisorArea(me, person)).map((person:any) => lower(person.email)).filter(Boolean));
    const activeCalls = (calls || []).filter((call:any) => !terminalCall(call));
    const activeCallIds = new Set(activeCalls.map((call:any) => String(call.id)));
    const assignments = (allAssignments || [])
      .filter((a:any) => activeCallIds.has(String(a.call_id)) && visibleOfficerIds.has(String(a.unit_id)) && !['cleared','cancelled'].includes(lower(a.status)));
    // Officer GPS/status is intentionally NOT loaded here. All live-location data
    // comes from the canonical workforce/location feeds.

    const callById = new Map(activeCalls.map((c:any)=>[String(c.id), c]));
    const userById = new Map((users || []).map((u:any)=>[String(u.id), u]));
    const latestActions=new Map<string,any>();
    for(const log of (statusLogs||[])){
      if(!log.call_id||!log.unit_id||!['unit_on_scene','unit_enroute','unit_acknowledged','unit_cleared'].includes(String(log.event_type||'')))continue;
      const key=`${log.call_id}|${log.unit_id}`;
      if(!latestActions.has(key))latestActions.set(key,log);
    }
    const now = Date.now();
    const openDutyByEmail=new Map<string,any>();
    for(const entry of (dutyEntries||[]).filter((row:any)=>row.clock_in&&!row.clock_out&&row.archived!==true)) {
      const email=lower(entry.officer_email);
      if(email && !openDutyByEmail.has(email))openDutyByEmail.set(email,entry);
    }
    const onDutyEmails = new Set(openDutyByEmail.keys());
    const lastConfirmedWelfare=new Map<string,any>();
    for(const check of (welfareChecks||[])){
      if(lower(check.status)!=='ok'||!check.response_at)continue;
      const key=`${check.call_id}|${check.unit_id}`;
      const previous=lastConfirmedWelfare.get(key);
      if(!previous||Date.parse(check.response_at)>Date.parse(previous.response_at))lastConfirmedWelfare.set(key,check);
    }
    const board:any[] = [];
    for (const a of assignments || []) {
      const call:any = callById.get(String(a.call_id));
      const officer:any = userById.get(String(a.unit_id));
      if (!call || !officer) continue;
      // Historical or off-duty assignments remain in CAD but are not current welfare escalations.
      const assignedAtMs = new Date(a.assigned_at || 0).getTime();
      const currentShift = openDutyByEmail.get(lower(officer.email));
      const started = currentShift?.clock_in ? Date.parse(currentShift.clock_in)-2*60*60*1000 : now-12*60*60*1000;
      if (!onDutyEmails.has(lower(officer.email)) || !Number.isFinite(assignedAtMs) || assignedAtMs < started || assignedAtMs > now+60000) continue;
      const action=latestActions.get(`${call.id}|${officer.id}`);
      const trustedAction=action&&Date.parse(action.created_date||'')>=Date.parse(a.assigned_at||'');
      const currentStatus=trustedAction&&action.event_type==='unit_on_scene'?'on_scene'
        :trustedAction&&action.event_type==='unit_enroute'?'enroute':a.status;
      const lastWelfare=lastConfirmedWelfare.get(`${call.id}|${officer.id}`);
      const anchor = lower(currentStatus)==='on_scene' ? (
        [a.assigned_at, trustedAction&&action.event_type==='unit_on_scene'?action.created_date:null,lastWelfare?.response_at]
          .filter(Boolean).sort((a:any,b:any)=>Date.parse(a)-Date.parse(b)).at(-1) || a.assigned_at
      ) : lower(currentStatus)==='accepted' && a.accepted_at ? a.accepted_at : a.assigned_at;
      const elapsedSeconds = Math.max(0, Math.floor((now - new Date(anchor || 0).getTime()) / 1000));
      const pendingAckSeconds = Math.max(30, Number(call.welfare_acknowledgement_seconds || 120));
      const sceneWelfareSeconds = Math.max(60, Number(call.welfare_check_seconds || 900));
      const overdue = lower(a.status) === 'pending'
        ? elapsedSeconds >= pendingAckSeconds
        : lower(currentStatus) === 'on_scene' ? elapsedSeconds >= sceneWelfareSeconds : false;
      board.push({
        assignment_id:a.id, call_id:call.id, cad_number:call.agency_cad_number || call.bps_reference || call.call_id || call.id,
        incident:call.incident || 'Call for service', location:call.location || '', priority:call.priority || 'medium',
        unit_id:officer.id, unit_number:officer.unit_number || '', officer_email:lower(officer.email),
        officer_name:[String(officer.rank || '').trim(), String(officer.last_name || '').trim() || String(officer.full_name || '').trim().split(/\s+/).pop()].filter(Boolean).join(' ') || 'Officer',
        assignment_status:currentStatus || 'pending', assigned_at:a.assigned_at || '', accepted_at:a.accepted_at || '', elapsed_seconds:elapsedSeconds, overdue,
      });
    }
    board.sort((a,b)=>Number(b.overdue)-Number(a.overdue) || b.elapsed_seconds-a.elapsed_seconds);

    const displayByEmail: Record<string,string> = {};
    for (const officer of (users || []).filter((person:any) => visibleOfficerIds.has(String(person.id)))) {
      const email = lower(officer.email);
      if (!email) continue;
      const last = String(officer.last_name || '').trim() || String(officer.full_name || '').trim().split(/\s+/).pop() || '';
      displayByEmail[email] = [String(officer.rank || '').trim(), last].filter(Boolean).join(' ') || 'Officer';
    }

    const activeWelfareChecks = (welfareChecks || []).filter((check:any) => activeCallIds.has(String(check.call_id)) && visibleOfficerIds.has(String(check.unit_id)) && lower(check.status) === 'pending')
      .map((check:any) => ({ ...check, elapsed_seconds: Math.max(0, Math.floor((now - new Date(check.requested_at || 0).getTime()) / 1000)) }));

    const supervisorUserIds = new Set((users || []).filter((u:any) => {
      const itemRoles = new Set((u.additional_roles || []).map(lower));
      const itemRank = lower(u.rank);
      return u.role === 'admin' || lower(u.role) === 'supervisor' || u.is_supervisor === true || itemRoles.has('supervisor') || itemRoles.has('full_access') || ['corporal','first sergeant','sergeant','lieutenant','lt colonel','lieutenant colonel','captain','major','colonel'].includes(itemRank);
    }).map((u:any) => String(u.id)));
    const activeSupervisorCallIds = new Set((assignments || []).filter((a:any) => supervisorUserIds.has(String(a.unit_id))).map((a:any) => String(a.call_id)));
    const pendingSupervisorRequests = (statusLogs || [])
      .filter((log:any) => log.triggering_action === 'requestSupervisorAssist.pending' && activeCallIds.has(String(log.call_id)) && visibleOfficerIds.has(String(log.unit_id || '')) && !activeSupervisorCallIds.has(String(log.call_id)))
      .map((log:any) => {
        const call:any = callById.get(String(log.call_id));
        return {
          id:log.id,
          call_id:log.call_id,
          cad_number:log.cad_number || call?.agency_cad_number || call?.bps_reference || call?.call_id || log.call_id,
          incident:call?.incident || log.incident_type || 'Call for service',
          location:call?.location || log.location || '',
          requested_by:log.unit_name || 'Officer',
          requested_at:log.created_date || '',
          elapsed_seconds:Math.max(0, Math.floor((now - new Date(log.created_date || 0).getTime()) / 1000)),
          status:'pending',
        };
      });

    return Response.json({
      success:true,
      board,
      welfare_checks:activeWelfareChecks,
      supervisor_requests:pendingSupervisorRequests,
      display_by_email:displayByEmail,
      visible_officer_emails:[...visibleOfficerEmails],
      active_calls: canSeeAllOfficers ? activeCalls : activeCalls.filter((call:any) => assignments.some((row:any) => String(row.call_id) === String(call.id))),
      overdue_count:board.filter(x=>x.overdue).length,
      generated_at:new Date().toISOString(),
    });
  } catch (error:any) {
    console.error('getSupervisorWelfareBoard failed', error);
    return Response.json({ error:error?.message || 'Unable to load supervisor operations snapshot' }, { status:500 });
  }
});