const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { createClientFromRequest } from 'npm:@base44/sdk';
import { reportingRepairPlan, activeReportingMember } from './autoReporting.ts';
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
const norm=(value:any)=>String(value||'').trim().toLowerCase();
Deno.serve(async req=>{
 try{
  const sdk=createClientFromRequest(req),user=await sdk.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
 const __portalCaller=await sdk.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,sdk,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
 // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await sdk.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
 if((!__portalCaller&&!__portalService)||(__portalCaller&&((__portalCaller.additional_roles||[]).includes('visitor')||__portalCaller.disabled||__portalCaller.termination_date||String(__portalCaller.employment_status||'').toLowerCase()==='terminated'||(!__portalCaller.is_service&&__portalCaller.role!=='admin'&&!(__portalCaller.additional_roles||[]).length&&!['investigator','reviewer'].includes(__portalCaller.ps_role)))))return Response.json({error:'Approved portal access required'},{status:403});
 sdk.auth.me=async()=>__portalCaller;

  if(!user)return Response.json({error:'Authentication required'},{status:401});
  const roles=new Set([user.role,...(user.additional_roles||[])].map(norm));
  if(!roles.has('admin')&&!roles.has('full_access'))return Response.json({error:'Only administrators may reconcile reporting links'},{status:403});
  const body=await req.json().catch(()=>({}));
  const region=norm(body.region),platoon=norm(body.platoon);
  if(!region||!platoon||platoon==='command')return Response.json({error:'Choose an operating Region and Platoon'},{status:400});
  const roster=await sdk.asServiceRole.entities.User.list('-updated_date',1000);
  const inScope=person=>norm(person.division)===region&&norm(person.platoon)===platoon&&activeReportingMember(person);
  const {changes,memberCount}=reportingRepairPlan(roster||[],inScope);
  let changed=0;
  for(const change of changes.slice(0,25)){await sdk.asServiceRole.entities.User.update(change.id,change.patch);changed++;}
  const unchanged=memberCount-changes.length;
  const remaining=changes.length-changed;
  return Response.json({success:true,region:body.region,platoon:body.platoon,changed,unchanged,remaining,complete:remaining===0});
 }catch(error:any){console.error('reconcilePlatoonReporting failed',error);return Response.json({error:'Reporting reconciliation could not finish. Retry when the service limit clears.'},{status:503});}
});
