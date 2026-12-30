const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import {pathfinderStatusVoice} from '../../shared/cadVoiceWording.ts';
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

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !['dispatch','dispatcher'].includes(__portalCaller.role) && __portalCaller.dispatch_role!==true && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const user = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const roles = new Set((user.additional_roles || []).map((role: string) => String(role).toLowerCase()));
    const allowed = ['dispatch','dispatcher'].includes(user.role) || roles.has('dispatch') || roles.has('dispatcher') || user.role === 'admin' || roles.has('full_access') || roles.has('supervisor') || (user.is_supervisor === true || ['corporal','first sergeant','sergeant','sgt','lieutenant','lt','lt colonel','lt col','lieutenant colonel','captain','major','colonel'].includes(String(user.rank || '').toLowerCase().replace(/[.]/g, '').trim())) || user.dispatch_role===true || ['dispatch','dispatcher'].includes(user.role);
    if (!allowed) return Response.json({ error: 'Dispatch or supervisor access required' }, { status: 403 });

    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const callId = String(body.call_id || '');
    const newStatus = String(body.status || '');
    const allowedStatuses = new Set(['New','Dispatched','Enroute','On Scene','Cleared','Cancelled']);
    if (!callId || !allowedStatuses.has(newStatus)) return Response.json({ error: 'Valid call and status are required' }, { status: 400 });

    const call = await base44.asServiceRole.entities.DispatchCall.get(callId);
    if (!call) return Response.json({ error: 'Call not found' }, { status: 404 });
    if (call.status === newStatus) {
      if (['Cleared','Cancelled'].includes(newStatus)) await releaseClosedCall(base44.asServiceRole.entities, call);
      return Response.json({ success: true, status: newStatus, duplicate_transition: true });
    }

    const now = new Date().toISOString();
    const [existingAssignments,propertyAlerts]=await Promise.all([base44.asServiceRole.entities.CallAssignment.filter({call_id:callId}),base44.asServiceRole.entities.PropertyAlert.filter({callId},'-created_date',10).catch(()=>[])]);
    const linkedAlert=propertyAlerts.find(a=>!a.is_test&&!['false_alarm','test'].includes(String(a.lifecycle_status||'')));
    const recipientIds=[...new Set([...(call.assigned_units||[]),...existingAssignments.filter(a=>!a.cleared_at&&!['cleared','cancelled','canceled','closed','completed','resolved'].includes(String(a.status||'').toLowerCase())).map(a=>a.unit_id)].filter(Boolean).map(String))];
    const timeField: Record<string,string> = {
      Dispatched: 'time_dispatched',
      Enroute: 'time_enroute',
      'On Scene': 'time_on_scene',
      Cleared: 'time_cleared',
      Cancelled: 'time_closed',
    };
    const update: Record<string,unknown> = { status: newStatus };
    if (timeField[newStatus]) update[timeField[newStatus]] = now;
    if (newStatus === 'Cleared') {
      update.manual_dismissed = true;
      update.manual_dismissed_at = now;
    }
    await base44.asServiceRole.entities.DispatchCall.update(callId, update);

    if (newStatus === 'Cleared' || newStatus === 'Cancelled') {
      await releaseClosedCall(base44.asServiceRole.entities, { ...call, ...update });
    }

    const cadNumber = call.agency_cad_number || call.bps_reference || call.call_id || call.id;
    const eventByStatus: Record<string,string> = {
      Dispatched: 'unit_dispatched',
      Enroute: 'unit_enroute',
      'On Scene': 'unit_on_scene',
      Cleared: 'call_cleared',
      Cancelled: 'call_cancelled',
    };
    const audioSettings = await base44.asServiceRole.entities.CadAudioSettings.filter({ settings_key: 'global' }, '-updated_date', 1).catch(() => []);
    const cancellationTerminology = String(audioSettings?.[0]?.cancelled_terminology || 'Return 10-8').trim();
    const enabledTypes = Array.isArray(audioSettings?.[0]?.enabled_event_types) ? audioSettings[0].enabled_event_types : [];
    const globalAudioEnabled = audioSettings?.[0]?.enabled !== false;
    const wordingByStatus=Object.fromEntries([...allowedStatuses].map(status=>[status,pathfinderStatusVoice(call,status,cancellationTerminology)]));
    await base44.asServiceRole.entities.CallStatusLog.create({
      call_id: callId,
      incident_type: call.incident || '',
      location: call.location || '',
      old_status: call.status || '',
      new_status: newStatus,
      unit_name: user.unit_number || user.full_name || [user.rank, user.last_name].filter(Boolean).join(' ') || user.email || 'Dispatch',
      notes: `Status changed by ${user.email || 'authorized dispatcher'}`,
      latitude: call.latitude,
      longitude: call.longitude,
      event_key: `call:${callId}:status:${newStatus}:${now}`,
      event_type: eventByStatus[newStatus] || 'call_updated',
      recipient_unit_ids:recipientIds,
      ...(linkedAlert?{property_alert_id:linkedAlert.id}:{}),
      announcement_text: wordingByStatus[newStatus] || '',
      announcement_priority: call.priority === 'critical' ? 'critical' : call.priority === 'high' ? 'high' : 'normal',
      cad_number: String(cadNumber),
      triggering_action: 'updateCadCallStatus',
      audio_enabled: Boolean(wordingByStatus[newStatus]) && globalAudioEnabled && (!enabledTypes.length || enabledTypes.includes(eventByStatus[newStatus])),
      sensitive: false,
    }).catch((error:any)=>console.warn('Call status log delayed',error?.message));

    return Response.json({ success: true, status: newStatus, updated_at: now });
  } catch (error: any) {
    console.error('updateCadCallStatus failed', error);
    return Response.json({ error: error?.message || 'Unable to update call status' }, { status: 500 });
  }
});
