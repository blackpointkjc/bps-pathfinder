import {derivePrivateRecordGrants} from '../../shared/businessRolePolicy.ts';
const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import {createClientFromRequest} from 'npm:@base44/sdk';
const __portalReauthAfter = '2026-11-01T22:38:04.000Z';
async function __portalLoginIsCurrent(request,sdk,user){
 try{
  if(!user||user.disabled||user.termination_date||['suspended','denied','terminated'].includes(String(user.account_status||'').toLowerCase())||['suspended','terminated'].includes(String(user.employment_status||'').toLowerCase()))return false;
  const token=String(request.headers.get('authorization')||request.headers.get('on-behalf-of')||'').replace(/^Bearer\s+/i,'');
  if(!token)return false;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(v=>v.toString(16).padStart(2,'0')).join('');
  const rows=await sdk.asServiceRole.entities.PortalAuthSession.filter({token_hash:hash},'-created_date',1),session=rows[0];
  return !!session&&session.user_id===user.id&&!session.revoked&&Date.parse(session.started_at)>=Date.parse(__portalReauthAfter)&&Date.now()-Date.parse(session.last_activity_at)<13*60*60*1000;
 }catch(error){throw error;}
}
const __limitFullAccess = (user:any) => user && String(user.id)!=='6ae7d733d4b1a647cd3e6f38' ? {...user,additional_roles:(user.additional_roles||[]).filter((role:any)=>String(role).toLowerCase()!=='full_access')} : user;
const clean=(v,n=250)=>String(v??'').trim().slice(0,n);
const requestedTypes=['employee','student','visitor','client'];
export default async function(req){
 try{
 const base44=createClientFromRequest(req),db=base44.asServiceRole.entities;
 const me=await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(error=>{if([401,403].includes(Number(error?.status||error?.response?.status)))return null;throw error;});
 if(!me?.id||me.disabled||me.termination_date)return Response.json({error:'Sign in required'},{status:401});
 if(!await __portalLoginIsCurrent(req,base44,me))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
 const body=await req.json();
 const savedIdentity=await db.User.get(me.id);
 const canonicalRoles=(savedIdentity.additional_roles||[]).filter(r=>r!=='full_access'||me.id==='6ae7d733d4b1a647cd3e6f38');
 // A stale IA label is not an authorization grant; only the authorized role editor can grant IA access.
 if(JSON.stringify(canonicalRoles)!==JSON.stringify(savedIdentity.additional_roles||[])){await db.User.update(me.id,{additional_roles:canonicalRoles});me.additional_roles=canonicalRoles;}
 if(body.action!=='profile'&&(me.role==='admin'||me.id==='6ae7d733d4b1a647cd3e6f38')){
  const stale=await db.User.filter({additional_roles:{$in:['full_access']}},'-created_date',1000);
  for(const person of stale){if(person.id!=='6ae7d733d4b1a647cd3e6f38'&&(person.additional_roles||[]).includes('full_access')){await db.User.update(person.id,{additional_roles:person.additional_roles.filter(r=>r!=='full_access')});await db.PSAudit.create({actor_id:me.id,actor_name:me.email,action:'reserved_full_access_removed',details:person.id});}}
 }
 const manager=me.role==='admin'||(me.additional_roles||[]).includes('full_access');
 if(body.action==='review_account'){
  if(!manager)return Response.json({error:'Account administrator access required'},{status:403});
  if(!['deny','restore_pending'].includes(body.decision))return Response.json({error:'Choose a valid review decision'},{status:400});
  const target=await db.User.get(clean(body.user_id,100));
  if(!target||target.role==='admin'||(target.additional_roles||[]).length||['reviewer','investigator'].includes(target.ps_role))return Response.json({error:'This action is limited to pending account requests.'},{status:409});
  const denied=body.decision==='deny';
  await db.PSAudit.create({actor_id:me.id,actor_name:me.email,action:denied?'account_request_denied':'account_request_restored',details:target.id});
  await db.User.update(target.id,{pathfinder_staff_access:false,pathfinder_command_access:false,account_status:denied?'denied':'pending',portal_approved:false,rank:denied?'Account Request Declined':target.requested_account_type==='student'?'Student Registration Pending':target.requested_account_type==='visitor'?'Visitor Pending':'Pending Assignment'});
  return Response.json({success:true});
 }
 if(body.action==='profile'&&me.account_status==='denied')return Response.json({success:true,pending:true,profile:{...me,portal_approved:false},access_denied:true});
 if(body.action==='invitations'){
  if(!manager)return Response.json({error:'Account administrator access required'},{status:403});
  const rows=await db.PortalInvitation.list('-created_date',200);
  return Response.json({invitations:rows.map(v=>({id:v.id,email:v.email,account_type:v.account_type,status:v.status,email_sent:v.email_sent,first_name:v.profile?.first_name||'',last_name:v.profile?.last_name||'',date_of_birth:v.profile?.date_of_birth||'',created_date:v.created_date}))});
 }
 if(body.action==='cancel_invitation'){
  if(!manager)return Response.json({error:'Account administrator access required'},{status:403});
  await db.PortalInvitation.update(clean(body.invitation_id,100),{status:'cancelled'});
  return Response.json({success:true});
 }
 const assigned=me.role==='admin'||(me.additional_roles||[]).length>0||['investigator','reviewer'].includes(me.ps_role);
 if (me.portal_approved !== assigned) await db.User.update(me.id,{portal_approved:assigned,...derivePrivateRecordGrants({...me,portal_approved:assigned})});
 if(body.action==='profile'){
  const existing=await db.PortalRegistration.filter({user_id:me.id},'-created_date',1);
  const invites=await db.PortalInvitation.filter({email:String(me.email).toLowerCase()},'-created_date',1);
  const invitation=invites[0];
  if(!assigned){
   const p=invitation?.profile||{};
   const first=clean(p.first_name||body.first_name||me.first_name),last=clean(p.last_name||body.last_name||me.last_name);
   if(!first||!last)return Response.json({needs_profile:true,profile:{portal_approved:false}});
   const type=existing[0]?.requested_type||invitation?.account_type||body.requested_type||'employee';
   if(!requestedTypes.includes(type))return Response.json({error:'Choose a valid account type'},{status:400});
   const patch={first_name:first,last_name:last,full_name:first+' '+last,requested_account_type:type};
   if(!me.rank||['Pending Assignment','Visitor Pending'].includes(me.rank))patch.rank=type==='student'?'Student Registration Pending':type==='visitor'?'Visitor Pending':'Pending Assignment';
   for(const key of ['mobile_phone'])if(p[key])patch[key]=clean(p[key]);
   const birth=clean(p.date_of_birth||body.date_of_birth||me.date_of_birth,10);
   if(birth){if(!/^\d{4}-\d{2}-\d{2}$/.test(birth)||!Number.isFinite(Date.parse(birth))||Date.parse(birth)>Date.now())return Response.json({error:'Enter a valid date of birth.'},{status:400});patch.date_of_birth=birth;}
   if(Object.keys(patch).some(k=>String(patch[k])!==String(me[k]||'')))await db.User.update(me.id,patch);
   if(!existing.length)await db.PortalRegistration.create({user_id:me.id,email:me.email,requested_type:type,submitted_at:new Date().toISOString()});
   if(type==='student'&&birth){
    const enrollments=await db.StudentEnrollment.filter({email:me.email},'-created_date',1);
    if(!enrollments.length)await db.StudentEnrollment.create({email:me.email,user_id:me.id,first_name:first,last_name:last,date_of_birth:birth,status:'invited',invited_by:invitation?.invited_by||'self-registration'});
   }
   if(invitation)await db.PortalInvitation.update(invitation.id,{status:'registered'});
  }
  return Response.json({success:true,profile:await db.User.get(me.id),pending:!assigned,requested_type:existing[0]?.requested_type||invitation?.account_type||body.requested_type||'employee'});
 }
 return Response.json({error:'Unknown action'},{status:400});
 }catch(error){const status=Number(error?.status||error?.response?.status);return Response.json({error:'Account profile temporarily unavailable. Please retry.'},{status:status===429?429:503,headers:{'Retry-After':'2'}});}
}
