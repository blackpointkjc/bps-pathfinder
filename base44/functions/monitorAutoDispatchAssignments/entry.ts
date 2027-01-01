import {commandDispatchNoticeRecipient} from '../../shared/operationalNoticePolicy.ts';
import {isScheduledPlatformJob} from './scheduledPlatformJob.ts';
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
const activeAssignment = (status: unknown) => !['cleared','cancelled','canceled','closed','completed','resolved','unassigned'].includes(lower(status));
const terminalCall = (call: any) => ['cleared', 'cancelled', 'canceled', 'closed', 'completed', 'resolved'].includes(lower(call?.status)) || call?.manual_dismissed === true || Boolean(call?.time_closed||call?.time_cleared);
const officerName = (officer: any) => {
  const rank = String(officer?.rank || '').trim();
  const last = String(officer?.last_name || '').trim() || String(officer?.full_name || '').trim().split(/\s+/).pop() || '';
  return [rank, last].filter(Boolean).join(' ') || officer?.unit_number || 'Officer';
};

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const job=await req.clone().json().catch(()=>({}));
    const rawJobUser=await base44.auth.me().catch(()=>null);
    const scheduledJob=isScheduledPlatformJob(rawJobUser,job)&&(Object.keys(job).every(k=>['scheduled','dry_run'].includes(k)));
    if(job.scheduled===true&&!scheduledJob)return Response.json({error:'Unauthorized scheduled operation'},{status:403});
    if(scheduledJob&&job.dry_run===true)return Response.json({success:true,dry_run:true,job:'monitorAutoDispatchAssignments'});
    const __portalCaller=scheduledJob?rawJobUser:__limitFullAccess(__portalAppIdentity(rawJobUser));
    if(!scheduledJob&&__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const user = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const roles = new Set((user.additional_roles || []).map(lower));
    const allowed = scheduledJob || user.role === 'admin' || user.role === 'dispatch' || Boolean(user.dispatch_role)
      || roles.has('full_access') || roles.has('supervisor') || roles.has('cad_access');
    if (!allowed) return Response.json({ error: 'Dispatch or supervisor access required' }, { status: 403 });

    const now = Date.now();
    // Query only live evaluations that can still have operational timers. This
    // keeps the recurring monitor from competing with CAD, audio, and GPS calls.
    const assignedEvaluations = await base44.asServiceRole.entities.AutoDispatchEvaluation.filter(
      { mode: 'live', decision: 'assigned' },
      '-evaluated_at',
      250,
    );
    const partialEvaluations = await base44.asServiceRole.entities.AutoDispatchEvaluation.filter(
      { mode: 'live', decision: 'partially_assigned' },
      '-evaluated_at',
      250,
    );
    const operationalEvaluations = [...(assignedEvaluations || []), ...(partialEvaluations || [])].filter(item => !item.superseded_by);

    // Remaining reads are sequential and bounded to prevent rate-limit bursts.
    const alerts = await base44.asServiceRole.entities.PropertyAlert.list('-created_date', 500);
    const assignments = await base44.asServiceRole.entities.CallAssignment.list('-assigned_at', 1000);
    const calls = await base44.asServiceRole.entities.DispatchCall.list('-created_date', 1000);
    for(const call of calls.filter((c:any)=>c.source==='public_helpme'&&['new','pending'].includes(String(c.status||'').toLowerCase())&&Date.parse(c.time_received||c.created_date)>Date.now()-15*60*1000).slice(0,10)){await base44.asServiceRole.functions.invoke('geofenceDispatchAssignment',{call_id:call.id,public_fallback:true}).catch(()=>null);}
    const locations = await base44.asServiceRole.entities.Location.list('-updated_date', 500);
    const users = await base44.asServiceRole.entities.User.list('-updated_date', 500);
    const welfareChecks = await base44.asServiceRole.entities.OfficerWelfareCheck.list('-requested_at', 1000).catch(() => []);
    const alertById = new Map((alerts || []).map((item: any) => [String(item.id), item]));
    const callById = new Map((calls || []).map((item: any) => [String(item.id), item]));
    const locationById = new Map((locations || []).map((item: any) => [String(item.id), item]));
    const userById = new Map((users || []).map((item: any) => [String(item.id), item]));
    const activeCallIds = new Set((calls || []).filter((item: any) => !terminalCall(item)).map((item: any) => String(item.id)));
    const supervisors=(users||[]).filter(commandDispatchNoticeRecipient);

    let acknowledgementEscalations = 0;
    let responseEscalations = 0;
    let welfareRequests = 0;

    // Every active assignment receives a welfare prompt after ten minutes and
    // then ten minutes after each resolved check while the call remains active.
    // A still-pending check remains the single durable alert and is never duplicated.
    for (const assignment of assignments || []) {
      const callId = String(assignment.call_id || '');
      if (!callId || !activeCallIds.has(callId) || !activeAssignment(assignment.status)||assignment.cleared_at) continue;
      const officer: any = userById.get(String(assignment.unit_id));
      if (!officer?.email) continue;
      if(officer.current_call_id&&String(officer.current_call_id)!==callId)continue;
      const latest = (welfareChecks || []).find((check: any) =>
        String(check.call_id) === callId && String(check.unit_id) === String(assignment.unit_id)
      );
      if (lower(latest?.status) === 'pending') continue;
      const anchorValue = latest?.response_at || latest?.requested_at || assignment.accepted_at || assignment.assigned_at;
      const anchor = new Date(anchorValue || 0).getTime();
      if (!Number.isFinite(anchor) || now - anchor < 10 * 60 * 1000) continue;

      const call: any = callById.get(callId);
      if (!call) continue;
      const eventKey = `welfare:auto:${callId}:${assignment.unit_id}:${Math.floor(now / (10 * 60 * 1000))}`;
      const existingEvent = await base44.asServiceRole.entities.CallStatusLog.filter({ event_key: eventKey }, '-created_date', 1).catch(() => []);
      if (existingEvent?.length) continue;

      const requestedAt = new Date(now).toISOString();
      const cad = String(call.agency_cad_number || call.bps_reference || call.call_id || call.id);
      const name = officerName(officer);
      const check = await base44.asServiceRole.entities.OfficerWelfareCheck.create({
        call_id: callId,
        assignment_id: String(assignment.id || ''),
        unit_id: String(assignment.unit_id),
        officer_email: lower(officer.email),
        officer_display_name: name,
        cad_number: cad,
        requested_at: requestedAt,
        requested_by: 'system',
        requested_by_name: 'CAD Automatic Welfare Timer',
        status: 'pending',
        event_key: eventKey,
      });
      await base44.asServiceRole.entities.Notification.create({
        recipient_email: lower(officer.email),
        type: 'call_assignment',
        title: `Welfare Check · CAD ${cad}`,
        message: `Ten-minute welfare check for ${name}. Respond WELFARE OK or NEED ASSISTANCE in your Dispatch Queue.`,
        is_read: false,
        related_id: check.id,
        priority: 'critical',
        requires_acknowledgment: true,
        source_name: 'CAD Welfare',
      }).catch(() => null);
      await base44.asServiceRole.entities.CallStatusLog.create({
        call_id: callId,
        incident_type: call.incident || '',
        location: call.location || '',
        old_status: call.status || '',
        new_status: call.status || 'Active',
        unit_id: String(assignment.unit_id),
        unit_name: name,
        notes: `AUTOMATIC 10-MINUTE WELFARE CHECK REQUESTED for ${name}.`,
        event_key: eventKey,
        event_type: 'welfare_requested',
        announcement_text: `Welfare check requested for ${name}. CAD ${cad}.`,
        announcement_priority: 'high',
        cad_number: cad,
        triggering_action: 'monitorAutoDispatchAssignments.welfare',
        audio_enabled: true,
        sensitive: false,
      }).catch(() => null);
      welfareRequests += 1;
    }

    for (const evaluation of operationalEvaluations) {
      const callId = String(evaluation.call_id || '');
      if (!activeCallIds.has(callId)) continue;
      const alert = alertById.get(String(evaluation.property_alert_id || ''));
      const call = callById.get(callId);
      const property = locationById.get(String(evaluation.property_id || alert?.propertyId || ''));
      if (!alert || !call || !property) continue;
      const ackSeconds = Math.max(30, Number(property.auto_dispatch_acknowledgement_seconds || 120));
      const responseSeconds = Math.max(ackSeconds, Number(property.auto_dispatch_escalation_seconds || 300));
      const linkedAssignments = (assignments || []).filter((item: any) => item.call_id === callId && activeAssignment(item.status)&&!item.cleared_at);
      const pending = linkedAssignments.filter((item: any) => {
        const officer:any=userById.get(String(item.unit_id));
        if(officer?.current_call_id&&String(officer.current_call_id)!==callId)return false;
        if (item.accepted_at || lower(item.status) !== 'pending') return false;
        const assignedAt = new Date(item.assigned_at || item.created_date || 0).getTime();
        return Number.isFinite(assignedAt) && now - assignedAt >= ackSeconds * 1000;
      });
      const acceptedNotResponding = linkedAssignments.filter((item: any) => {
        const officer:any=userById.get(String(item.unit_id));
        if(officer?.current_call_id&&String(officer.current_call_id)!==callId)return false;
        if (!item.accepted_at || !['accepted', 'pending'].includes(lower(item.status))) return false;
        const acceptedAt = new Date(item.accepted_at).getTime();
        return Number.isFinite(acceptedAt) && now - acceptedAt >= responseSeconds * 1000;
      });
      const cad = call.agency_cad_number || call.bps_reference || call.call_id || call.id;

      const emit = async (kind: string, affected: any[], message: string) => {
        const affectedUnitKey = affected.map((item: any) => String(item.unit_id)).sort().join('-') || 'unknown';
        const eventKey = `autodispatch:${alert.id}:escalation:${kind}:${affectedUnitKey}`;
        const existingLogs = await base44.asServiceRole.entities.CallStatusLog.filter({ event_key: eventKey }, '-created_date', 1).catch(() => []);
        if (existingLogs?.length) return false;
        await base44.asServiceRole.entities.CallStatusLog.create({
          call_id: callId,
          incident_type: call.incident || 'Property alert',
          location: call.location || property.address || '',
          old_status: call.status || 'Dispatched',
          new_status: call.status || 'Dispatched',
          notes: message,
          event_key: eventKey,
          event_type: kind === 'acknowledgement' ? 'welfare_overdue' : 'backup_requested',
          announcement_text: message,
          announcement_priority: 'critical',
          cad_number: String(cad),
          triggering_action: 'monitorAutoDispatchAssignments',
          audio_enabled: true,
          sensitive: false,
        });
        for (const recipient of supervisors) {
          const title = kind === 'acknowledgement' ? `Automatic dispatch not acknowledged · ${cad}` : `Automatic dispatch response overdue · ${cad}`;
          const exists=(await base44.asServiceRole.entities.Notification.filter({recipient_email:lower(recipient.email),related_id:callId,title},'-created_date',1)).length>0;
          if (!exists) await base44.asServiceRole.entities.Notification.create({
            recipient_email: lower(recipient.email),
            type: 'system_issue',
            title,
            message,
            is_read: false,
            related_id: callId,
            priority: 'critical',
            requires_acknowledgment: false,
            event_key:eventKey+':'+lower(recipient.email),
            source_name: 'Automatic Property Dispatch',
          });
        }
        await base44.asServiceRole.entities.AuditLog.create({
          entity_type: 'CallAssignment',
          entity_id: affected.map((item: any) => item.id).join(',').slice(0, 500),
          action: 'status_change',
          actor_id: user?.id || 'system',
          actor_name: 'Automatic Property Dispatch Monitor',
          before_value: JSON.stringify(affected.map((item: any) => ({ id: item.id, status: item.status }))),
          after_value: JSON.stringify({ escalation: kind, event_key: eventKey }),
          field_changed: kind,
          timestamp: new Date().toISOString(),
          description: message,
        }).catch(() => null);
        return true;
      };

      if (pending.length) {
        const unitLabels = pending.map((item: any) => userById.get(String(item.unit_id))?.unit_number || item.unit_id).join(', ');
        if (await emit('acknowledgement', pending, `Automatic dispatch acknowledgement overdue. Unit ${unitLabels}. CAD number ${cad}.`)) acknowledgementEscalations += 1;
      }
      if (acceptedNotResponding.length) {
        const unitLabels = acceptedNotResponding.map((item: any) => userById.get(String(item.unit_id))?.unit_number || item.unit_id).join(', ');
        if (await emit('response', acceptedNotResponding, `Automatic dispatch response overdue. Unit ${unitLabels}. CAD number ${cad}.`)) responseEscalations += 1;
      }
    }
    // Retire concluded automatic-dispatch notices without fabricating an
    // acknowledgment or deleting assignment/audit records. Only the scheduled
    // monitor performs this bounded housekeeping, never every browser refresh.
    let retiredNotices=0;
    if(scheduledJob){
      try{
        const recentNotices=await base44.asServiceRole.entities.Notification.filter({source_name:'Automatic Property Dispatch',type:{$in:['system_issue','call_assignment','call_unassignment']},is_dismissed:{$ne:true}},'-created_date',100);
        const commandEmails=new Set(supervisors.map((u:any)=>lower(u.email)));
        const retired=(recentNotices||[]).filter((n:any)=>{
          const linked=callById.get(String(n.related_id||''));
          return (linked&&terminalCall(linked))||(n.type==='system_issue'&&!commandEmails.has(lower(n.recipient_email)));
        }).map((n:any)=>n.id);
        if(retired.length){
          const result=await base44.asServiceRole.entities.Notification.updateMany({id:{$in:retired},source_name:'Automatic Property Dispatch',is_dismissed:{$ne:true}},{$set:{is_dismissed:true,is_read:true,dismissed_at:new Date().toISOString()}});
          retiredNotices=Number(result?.updated||0);
        }
      }catch(error:any){console.warn('Concluded dispatch notice cleanup deferred',error?.message||error);}
    }
    return Response.json({
      success: true,
      retired_notices:retiredNotices,
      checked: operationalEvaluations.length,
      acknowledgement_escalations: acknowledgementEscalations,
      response_escalations: responseEscalations,
      welfare_requests: welfareRequests,
    });
  } catch (error: any) {
    console.error('monitorAutoDispatchAssignments failed', error);
    return Response.json({ error: error?.message || 'Unable to monitor automatic dispatch assignments' }, { status: 500 });
  }
});
