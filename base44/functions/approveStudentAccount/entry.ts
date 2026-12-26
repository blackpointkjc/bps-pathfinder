import { hasAccountAdministration } from '../../shared/businessRolePolicy.ts';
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
Deno.serve(async req => {
 try {
  const api = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await api.auth.me().then(__portalAppIdentity).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,api,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await api.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    api.auth.me = async () => __portalCaller;

  const actor = await api.auth.me().then(__portalAppIdentity);
  const permissions = (actor?.additional_roles || []).map((r:unknown) => String(r).toLowerCase());
  if (!actor || (actor.role !== 'admin' && !permissions.includes('trainer') && !permissions.includes('full_access')))
   return Response.json({error:'Trainer access required'},{status:403});
  if(!hasAccountAdministration(actor))return Response.json({error:'Account administration permission is required.'},{status:403});
  const {userId} = await req.json();
  if (!userId) return Response.json({error:'User ID required'},{status:400});
  const target = await api.asServiceRole.entities.User.get(String(userId));
  if (!target || String(target.rank || '').toLowerCase() !== 'student registration pending')
   return Response.json({error:'This user is not a pending student'},{status:409});
  if ((target.additional_roles || []).length) return Response.json({error:'This account has existing assigned roles'},{status:409});
  const records = await api.asServiceRole.entities.StudentEnrollment.filter({ email: String(target.email || '').toLowerCase() }, '-created_date', 3);
  const enrollment = (records || []).find((row:any) => row.status === 'profile_submitted');
  if (!enrollment || (enrollment.user_id && enrollment.user_id !== target.id)) {
    return Response.json({error:'The student must accept the invitation and submit the registration form before trainer approval'},{status:409});
  }
  const required = ['first_name','last_name','date_of_birth','email','ssn','mobile_phone','address','city','state','zip','dcjs_number'];
  const missing = required.filter(field => !String(target[field] || '').trim());
  if (missing.length) return Response.json({error:'Student intake is incomplete',missing},{status:400});
  await api.asServiceRole.entities.User.update(target.id,{additional_roles:['student'],rank:'Student',portal_approved:true,pathfinder_staff_access:false,pathfinder_command_access:false});
  await api.asServiceRole.entities.StudentEnrollment.update(enrollment.id, {status:'approved',approved_by:actor.email || '',approved_at:new Date().toISOString(),user_id:target.id});
  return Response.json({success:true,student_id:target.id});
 } catch(error) {
  console.error('Student approval failed',error?.message || error);
  return Response.json({error:'Unable to approve student enrollment'},{status:500});
 }
});