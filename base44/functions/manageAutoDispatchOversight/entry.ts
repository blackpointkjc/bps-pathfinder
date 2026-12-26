const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { releaseClosedCall } from './releaseClosedCall.ts';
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

    const user = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const roles = new Set((user.additional_roles || []).map(lower));
    const allowed = user.role === 'admin' || user.role === 'dispatch' || Boolean(user.dispatch_role)
      || roles.has('full_access') || roles.has('supervisor') || roles.has('cad_access');
    if (!allowed) return Response.json({ error: 'Dispatch or supervisor access required' }, { status: 403 });

    const input = await req.json().catch(() => ({}));
    const action = lower(input.action);
    const alertId = String(input.property_alert_id || '');
    const reason = String(input.reason || '').trim();
    if (!alertId || !['document_override', 'resolve_false_alarm', 'mark_test'].includes(action)) {
      return Response.json({ error: 'property_alert_id and a valid action are required' }, { status: 400 });
    }
    if (!reason || reason.length < 5) return Response.json({ error: 'A documented reason of at least 5 characters is required' }, { status: 400 });

    const alert = await base44.asServiceRole.entities.PropertyAlert.get(alertId).catch(() => null);
    if (!alert) return Response.json({ error: 'Property alert not found' }, { status: 404 });
    const call = alert.callId ? await base44.asServiceRole.entities.DispatchCall.get(alert.callId).catch(() => null) : null;
    const evaluations = await base44.asServiceRole.entities.AutoDispatchEvaluation.filter({ property_alert_id: alertId, $or:[{superseded_by:{$exists:false}},{superseded_by:null},{superseded_by:''}] }, '-evaluated_at', 20).catch(() => []);
    const latest = evaluations?.[0] || null;
    const now = new Date().toISOString();

    if (action === 'document_override') {
      if (!latest) return Response.json({ error: 'No automatic-dispatch evaluation exists for this alert' }, { status: 409 });
      await base44.asServiceRole.entities.AutoDispatchEvaluation.update(latest.id, {
        override_reason: reason,
        description: `${latest.description || ''} Dispatcher override: ${reason}`.trim().slice(0, 2000),
      });
    } else if (action === 'mark_test') {
      const assignments = call ? await base44.asServiceRole.entities.CallAssignment.filter({ call_id: call.id }, '-assigned_at', 100).catch(() => []) : [];
      if ((assignments || []).some((item: any) => !['cleared', 'cancelled'].includes(lower(item.status)))) {
        return Response.json({ error: 'An alert with an active production assignment cannot be converted to a test. Resolve or cancel the assignment first.' }, { status: 409 });
      }
      await base44.asServiceRole.entities.PropertyAlert.update(alertId, {
        acknowledged: true,
        lifecycle_status: 'test',
        is_test: true,
        resolved_at: now,
        resolved_by: user.id,
        resolution_reason: reason,
      });
    } else {
      await base44.asServiceRole.entities.PropertyAlert.update(alertId, {
        acknowledged: true,
        lifecycle_status: 'false_alarm',
        is_test: false,
        resolved_at: now,
        resolved_by: user.id,
        resolution_reason: reason,
      });
      if (call) {
        await base44.asServiceRole.entities.DispatchCall.update(call.id, {
          status: 'Cancelled',
          manual_dismissed: true,
          manual_dismissed_at: now,
          time_closed: now,
          time_cleared: now,
          disposition: `False alarm — ${reason}`.slice(0, 1000),
        });
        await releaseClosedCall(base44.asServiceRole.entities, { ...call, status: 'Cancelled' });
        const cad = call.agency_cad_number || call.bps_reference || call.call_id || call.id;
        const eventKey = `autodispatch:${alertId}:false-alarm-resolved`;
        const logs = await base44.asServiceRole.entities.CallStatusLog.filter({ event_key: eventKey }, '-created_date', 1).catch(() => []);
        if (!logs?.length) await base44.asServiceRole.entities.CallStatusLog.create({
          call_id: call.id,
          incident_type: call.incident || 'Property alert',
          location: call.location || alert.callLocation || '',
          old_status: call.status || '',
          new_status: 'Cancelled',
          notes: `False alarm resolved: ${reason}`,
          event_key: eventKey,
          event_type: 'call_cancelled',
          announcement_text: `Call cancelled. Return 10-8. CAD number ${cad}.`,
          announcement_priority: 'high',
          cad_number: String(cad),
          triggering_action: 'manageAutoDispatchOversight.resolve_false_alarm',
          audio_enabled: true,
          sensitive: false,
        });
      }
    }

    await base44.asServiceRole.entities.AuditLog.create({
      entity_type: 'PropertyAlert',
      entity_id: alertId,
      action: 'update',
      actor_id: user.id,
      actor_name: user.full_name || user.email || 'Authorized dispatcher',
      before_value: JSON.stringify({ acknowledged: alert.acknowledged, lifecycle_status: alert.lifecycle_status, is_test: alert.is_test }),
      after_value: JSON.stringify({ action, reason }),
      field_changed: action,
      timestamp: now,
      description: `Automatic-dispatch oversight action: ${action}. ${reason}`.slice(0, 1000),
    });
    return Response.json({ success: true, action, property_alert_id: alertId });
  } catch (error) {
    console.error('manageAutoDispatchOversight failed', error);
    return Response.json({ error: error?.message || 'Unable to update automatic-dispatch oversight' }, { status: 500 });
  }
});
