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

const normalized = (value: unknown) => String(value || '').trim().toLowerCase();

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

    const user = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    if (!user?.id || !user?.email) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const notificationId = String(body.notification_id || '').trim();
    if (!notificationId) {
      return Response.json({ error: 'Notification ID is required.' }, { status: 400 });
    }

    const notification = await base44.asServiceRole.entities.Notification.get(notificationId);
    if (!notification?.id) {
      return Response.json({ success: true, notification_id: notificationId, already_removed: true });
    }

    const roles = new Set([
      normalized(user.role),
      ...(Array.isArray(user.additional_roles) ? user.additional_roles.map(normalized) : []),
    ]);
    const isAdmin = roles.has('admin') || roles.has('full_access');
    if (!isAdmin && normalized(notification.recipient_email) !== normalized(user.email)) {
      return Response.json({ error: 'You cannot acknowledge another user\'s notification.' }, { status: 403 });
    }

    const acknowledgedAt = new Date().toISOString();
    const unreadForRecipient = await base44.asServiceRole.entities.Notification.filter({
      recipient_email: notification.recipient_email,
      is_read: false,
    }, '-created_date', 500);
    const duplicateIds = (unreadForRecipient || []).filter((record: any) =>
      String(record.id) === notificationId
      || (notification.event_key && String(record.event_key || '') === String(notification.event_key))
      || (
        notification.related_id
        && String(record.related_id || '') === String(notification.related_id)
        && String(record.type || '') === String(notification.type || '')
      )
    ).map((record: any) => String(record.id));

    const clearedIds = [...new Set([notificationId, ...duplicateIds])];
    // Persist each acknowledgement and surface failures rather than claiming success.
    for (const id of clearedIds) {
      await base44.asServiceRole.entities.Notification.update(id, {
        is_read: true,
        acknowledged_at: acknowledgedAt,
        requires_acknowledgment: false,
      });
    }

    return Response.json({
      success: true,
      notification_id: notificationId,
      acknowledged_at: acknowledgedAt,
      cleared_count: clearedIds.length,
      cleared_ids: clearedIds,
    });
  } catch (error) {
    console.error('acknowledgeScheduleNotification failed', error);
    return Response.json({
      error: error?.message || 'Unable to acknowledge the schedule notification.',
    }, { status: 500 });
  }
});
