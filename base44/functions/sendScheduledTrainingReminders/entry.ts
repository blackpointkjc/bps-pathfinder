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
// Runs daily — finds training_renewal_reminder notifications whose scheduled_send_date is today or past
// and marks them as unread/visible (they're already created; this just ensures they surface on the right day)
// This job is credit-free: it only identifies in-app reminders that are due.

Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;


  const user = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(() => null);
  if (!user) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const roles = new Set((user.additional_roles || []).map((role: string) => String(role).toLowerCase()));
  if (user.role !== 'admin' && !roles.has('full_access')) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStr = today.toISOString().split('T')[0];

  // Create missing reminders directly from saved officer credential profiles.
  // This does not require a CertificationTodo row or duplicate the credential.
  const officers = await base44.asServiceRole.entities.User.list('-updated_date', 1500);
  const previous = await base44.asServiceRole.entities.Notification.filter({ type:'training_renewal_reminder' }, '-created_date', 3000);
  const knownKeys = new Set((previous || []).map((row:any) => String(row.event_key || row.related_id || '')));
  let created = 0;
  const cutoff = new Date(today.getTime() + 90*86400000).toISOString().slice(0,10);
  for (const officer of officers || []) {
    if (!officer?.email || officer.termination_date) continue;
    const credentials = Array.isArray(officer.officer_certifications) ? officer.officer_certifications : [];
    for (const credential of credentials) {
      const expiration = String(credential.expiration_date || '').slice(0,10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(expiration) || expiration > cutoff) continue;
      const label = String(credential.training_name || credential.name || credential.course_id || 'Certification');
      const normalized = String(credential.course_id || label).toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const key = `renewal:${officer.id}:${normalized}:${expiration}`;
      if (knownKeys.has(key)) continue;
      await base44.asServiceRole.entities.Notification.create({
        recipient_email: officer.email, type:'training_renewal_reminder',
        title: expiration < todayStr ? 'Certification expired — action required' : 'Certification renewal approaching',
        message:`${label} expires on ${expiration}. Contact Training/HR to arrange renewal.`,
        is_read:false, priority:expiration < todayStr ? 'critical':'high',
        related_id:key, event_key:key, source_name:'Training Compliance',
        requires_acknowledgment:true,
      });
      knownKeys.add(key);
      created++;
    }
  }

  // Get all training_renewal_reminder notifications that are scheduled for today or earlier and not yet read
  const notifications = await base44.asServiceRole.entities.Notification.filter({
    type: 'training_renewal_reminder',
    is_read: false,
  });

  const due = notifications.filter(n => n.scheduled_send_date && n.scheduled_send_date <= todayStr);

  // The Notification records already exist and remain unread until the recipient
  // acknowledges them. No paid email integration is called here.
  return Response.json({
    checked: notifications.length,
    reminders_created: created,
    reminders_due: due.length,
    delivery: 'in_app_only',
    integration_credits_used: 0,
    date: todayStr,
  });
});