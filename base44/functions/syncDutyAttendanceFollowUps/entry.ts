const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { clean, lower, isAdminAccount, isSupervisorRole, isAvailable, supervisorDisplayName as displayName } from './supervisorIdentity.ts';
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

const isAdminUser = isAdminAccount;

export default async function(req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const me = await base44.auth.me().then(__portalAppIdentity).catch((error:any) => (error?.status === 401 ? null : Promise.reject(error)));
    if (!me) return Response.json({ error:'Unauthorized' }, { status:401 });
    if (!isAdminUser(me)) return Response.json({ error:'Administrator access required' }, { status:403 });

    const request = await req.json().catch(() => ({}));
    const periodStart = clean(request?.period_start).slice(0, 10);
    const periodEnd = clean(request?.period_end).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart) || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd)) {
      return Response.json({ error:'A valid review period is required' }, { status:400 });
    }
    const monthKey = periodStart.slice(0, 7);
    const nowIso = new Date().toISOString();

    const findings:any[] = [];
    for (const row of Array.isArray(request?.findings) ? request.findings.slice(0, 400) : []) {
      const email = lower(row?.officer_email);
      if (!email) continue;
      const items = (Array.isArray(row?.items) ? row.items : []).slice(0, 400)
        .map((item:any) => ({
          type:clean(item?.type) || 'duty',
          label:clean(item?.label).slice(0, 200),
          date:clean(item?.date).slice(0, 20),
          property:clean(item?.property).slice(0, 200),
        }))
        .filter((item:any) => item.label);
      if (!items.length) continue;
      findings.push({
        officer_email: email,
        officer_name: clean(row?.officer_name).slice(0, 120) || email,
        officer_id: clean(row?.officer_id),
        items,
      });
    }

    const users = await base44.asServiceRole.entities.User.list('-updated_date', 2000).catch(() => []);
    const supervisorPool = (users || []).filter((user:any) => isSupervisorRole(user) && !isAdminUser(user) && isAvailable(user));
    const candidates = supervisorPool.length
      ? supervisorPool
      : (users || []).filter((user:any) => isAdminUser(user) && isAvailable(user));

    const order = ['colonel','lt colonel','major','captain','lieutenant','first sergeant','sergeant','corporal','senior officer','officer','unarmed officer'];
    const rankIndex = (person:any) => order.indexOf(lower(person?.rank).replace('lieutenant colonel','lt colonel'));
    const outranks = (lead:any, person:any) => rankIndex(lead) >= 0 && rankIndex(person) >= 0 && rankIndex(lead) < rankIndex(person);
    const sameCommand = (lead:any, person:any) => {
      if (isAdminUser(lead)) return true;
      const leadRegion = lower(lead.division), officerRegion = lower(person.division);
      const leadPlatoon = lower(lead.oversight_platoon || lead.platoon), officerPlatoon = lower(person.platoon);
      return !!leadRegion && leadRegion === officerRegion && !!leadPlatoon && leadPlatoon === officerPlatoon;
    };
    const officerForFinding = (finding:any) => (users || []).find((person:any) =>
      (finding.officer_id && String(person.id) === String(finding.officer_id)) ||
      lower(person.email) === finding.officer_email
    );
    const openRows = await base44.asServiceRole.entities.SupervisorFollowUp.filter({ status:'open' }, '-created_date', 500).catch(() => []);
    const periodRows = await base44.asServiceRole.entities.SupervisorFollowUp.filter({ period_start: periodStart }, '-created_date', 500).catch(() => []);
    const workload = new Map<string, number>();
    const lastAssigned = new Map<string, number>();
    for (const row of openRows || []) {
      const owner = clean(row?.assigned_to_id);
      if (!owner) continue;
      workload.set(owner, (workload.get(owner) || 0) + 1);
      const at = new Date(row?.assigned_at || row?.created_date || 0).getTime();
      if (Number.isFinite(at) && at > (lastAssigned.get(owner) || 0)) lastAssigned.set(owner, at);
    }
    // Completed follow-ups are permanent for the review month: a supervisor who
    // already reached out must never be handed the same officer again. Rows that
    // were auto-closed (findings cleared) can be reopened if the gap returns.
    const stateByKey = new Map<string, any>();
    const reopenByKey = new Map<string, any>();
    const completedKeys = new Set<string>();
    for (const row of periodRows || []) {
      const key = clean(row?.task_key);
      if (!key) continue;
      const status = lower(row?.status);
      if (status === 'completed') completedKeys.add(key);
      else if (status === 'auto_closed') { if (!reopenByKey.has(key)) reopenByKey.set(key, row); }
      else if (!stateByKey.has(key)) stateByKey.set(key, row);
    }

    // Rotation: the least-loaded supervisor is chosen, and load plus the most
    // recent assignment time both count — so consecutive follow-ups spread across
    // the roster instead of landing on one supervisor.
    const pickSupervisor = (officer:any) => {
      const pool = candidates.filter((user:any) => lower(user.email) !== lower(officer?.email) && outranks(user, officer) && sameCommand(user, officer));
      if (!pool.length) return null;
      return [...pool].sort((left:any, right:any) => {
        const loadDiff = (workload.get(String(left.id)) || 0) - (workload.get(String(right.id)) || 0);
        if (loadDiff) return loadDiff;
        const timeDiff = (lastAssigned.get(String(left.id)) || 0) - (lastAssigned.get(String(right.id)) || 0);
        if (timeDiff) return timeDiff;
        return displayName(left).localeCompare(displayName(right));
      })[0];
    };

    let created = 0;
    let reassigned = 0;
    let retained = 0;
    let alreadyHandled = 0;
    let unassigned = 0;
    const assignments:any[] = [];
    const activeKeys = new Set<string>();

    for (const finding of findings.sort((a:any, b:any) => b.items.length - a.items.length)) {
      const taskKey = `duty-followup-${monthKey}-${finding.officer_email}`.slice(0, 200);
      activeKeys.add(taskKey);
      if (completedKeys.has(taskKey)) { alreadyHandled += 1; continue; }
      const existing = stateByKey.get(taskKey) || reopenByKey.get(taskKey) || null;
      const officer = officerForFinding(finding);
      const keep = existing?.assigned_to_id && officer
        ? candidates.find((user:any) => String(user.id) === String(existing.assigned_to_id) && outranks(user, officer) && sameCommand(user, officer))
        : null;
      const chosen = officer ? (keep || pickSupervisor(officer)) : null;
      if (!chosen?.id) {
        if (existing?.id && lower(existing.status) === 'open') {
          await base44.asServiceRole.entities.SupervisorFollowUp.update(existing.id, {status:'auto_closed',completed_at:nowIso,completion_note:'No authorized higher-ranking supervisor available; reassignment pending.'}).catch(()=>null);
        }
        unassigned += 1; continue;
      }

      const dutyCount = finding.items.filter((item:any) => item.type !== 'call_out').length;
      const summary = [
        dutyCount ? `${dutyCount} report or patrol obligation${dutyCount === 1 ? '' : 's'} requiring review` : '',
        finding.items.length - dutyCount ? `${finding.items.length - dutyCount} call-out${finding.items.length - dutyCount === 1 ? '' : 's'}` : '',
      ].filter(Boolean).join(' · ') || `${finding.items.length} finding${finding.items.length === 1 ? '' : 's'}`;
      const payload = {
        task_key: taskKey,
        title: `Reach out to ${finding.officer_name}`,
        officer_email: finding.officer_email,
        officer_name: finding.officer_name,
        officer_id: finding.officer_id || '',
        period_start: periodStart,
        period_end: periodEnd,
        month_key: monthKey,
        summary,
        items: finding.items,
        finding_count: finding.items.length,
        severity: finding.items.some((item:any) => item.type === 'call_out') ? 'high' : 'normal',
        assigned_to_id: String(chosen.id),
        assigned_to_email: lower(chosen.email),
        assigned_to_name: displayName(chosen),
        assigned_at: existing && String(existing.assigned_to_id) === String(chosen.id) ? (existing.assigned_at || nowIso) : nowIso,
        assignment_basis: keep ? 'retained' : 'rotation',
        status: 'open',
        last_seen_at: nowIso,
      };

      let saved:any = null;
      if (!existing) {
        saved = await base44.asServiceRole.entities.SupervisorFollowUp.create(payload);
        created += 1;
      } else {
        const changed = String(existing.assigned_to_id || '') !== String(chosen.id);
        if (changed) reassigned += 1; else retained += 1;
        saved = await base44.asServiceRole.entities.SupervisorFollowUp.update(existing.id, payload);
      }
      workload.set(String(chosen.id), (workload.get(String(chosen.id)) || 0) + 1);
      lastAssigned.set(String(chosen.id), Date.now());
      assignments.push({ officer_name: finding.officer_name, assigned_to_name: payload.assigned_to_name, finding_count: finding.items.length });

      if (!existing || String(existing.assigned_to_id || '') !== String(chosen.id)) {
        await base44.asServiceRole.entities.Notification.create({
          recipient_email: payload.assigned_to_email,
          type: 'supervisor_task',
          title: payload.title,
          message: `${summary} · ${periodStart} to ${periodEnd}`,
          is_read: false,
          related_id: saved?.id || '',
          priority: payload.severity,
          requires_acknowledgment: false,
          source_name: 'Duty & Attendance',
          task_key: taskKey,
        }).catch(() => null);
      }
    }

    // Follow-ups whose findings were exempted, corrected or withdrawn are retired
    // so a supervisor never chases an officer about an obligation that no longer exists.
    let closed = 0;
    for (const row of stateByKey.values()) {
      const key = clean(row?.task_key);
      if (!key || activeKeys.has(key)) continue;
      await base44.asServiceRole.entities.SupervisorFollowUp.update(row.id, {
        status: 'auto_closed',
        completed_at: nowIso,
        completed_by: 'Pathfinder Duty & Attendance Review',
        completion_note: 'No outstanding duty or attendance findings remain for this period.',
        last_seen_at: nowIso,
      }).catch(() => null);
      await base44.asServiceRole.entities.Notification.updateMany(
        { task_key: key, is_read: false },
        { $set: { is_read: true, acknowledged_at: nowIso } },
      ).catch(() => null);
      closed += 1;
    }

    return Response.json({
      success: true,
      period_start: periodStart,
      period_end: periodEnd,
      open_count: assignments.length,
      created,
      reassigned,
      retained,
      already_handled: alreadyHandled,
      closed,
      unassigned,
      supervisor_count: candidates.length,
      assignments,
    });
  } catch (error:any) {
    console.error('syncDutyAttendanceFollowUps failed', error);
    return Response.json({ error: error?.message || 'Unable to assign supervisor follow-ups' }, { status: 500 });
  }
}