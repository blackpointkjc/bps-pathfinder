const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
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

const VERSION = '2026-10-31-pathfinder-v2';
const TITLE = 'Pathfinder Application User Agreement';
const unpack = (x: any) => Array.isArray(x) ? x : (Array.isArray(x?.items) ? x.items : []);
const nameOf = (u: any) => [u.first_name,u.last_name].filter(Boolean).join(' ').trim() || u.full_name || u.email || 'Employee';

export default async function(req: Request): Promise<Response> {
  try {
    const api = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await api.auth.me().then(__portalAppIdentity).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,api,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await api.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    api.auth.me = async () => __portalCaller;

    const caller = await api.auth.me().then(__portalAppIdentity).catch(() => null);
    if (!caller?.id || !caller?.email) return Response.json({error:'Authentication required'},{status:401});
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'status');
    if (action === 'report') {
      const current = await api.asServiceRole.entities.User.get(caller.id);
      if (!current || String(current.role).toLowerCase() !== 'admin') return Response.json({error:'Admin role required'},{status:403});
      const rows = unpack(await api.asServiceRole.entities.AcceptableUseAcknowledgment.list('-accepted_at', 1500));
      return Response.json({policy_version: VERSION, accepted_count: rows.filter(row=>row.policy_version===VERSION).length, records: rows.map(row=>({
        user_id:row.user_id,user_email:row.user_email,user_name:row.user_name,
        signed_name:row.signed_name, accepted_at:row.accepted_at,policy_version:row.policy_version,status:row.status
      }))},{headers:{'Cache-Control':'no-store'}});
    }
    const profile = await api.asServiceRole.entities.User.get(caller.id);
    if (!profile || String(profile.email || '').toLowerCase() !== String(caller.email).toLowerCase()) return Response.json({error:'Unable to confirm current account'},{status:403});
    const profileRoles=new Set([profile.role,...(Array.isArray(profile.additional_roles)?profile.additional_roles:[])].map((v:any)=>String(v||'').trim().toLowerCase()));
    const clientAccount=profileRoles.has('client')||['client'].includes(String(profile.rank||'').toLowerCase())||String(profile.user_type||profile.account_type||profile.portal_type||'').toLowerCase()==='client';
    if(clientAccount){
      if(action==='status'||action==='accept')return Response.json({policy_version:VERSION,policy_title:TITLE,accepted:true,exempt:true,exemption:'client_portal',user_name:nameOf(profile)},{headers:{'Cache-Control':'no-store'}});
      return Response.json({error:'Client Portal is exempt from this employee agreement.'},{status:400});
    }
    // Read the CURRENT agreement version only. Prior internet-browser
    // acknowledgments remain in history but do not authorize current access.
    const receipts=unpack(await api.asServiceRole.entities.AcceptableUseAcknowledgment.filter(
      {user_id:profile.id,policy_version:VERSION},'-accepted_at',5
    ));
    const existing=receipts.find(x=>x.status==='approved' && x.policy_version===VERSION);
    if (action === 'status') {
      return Response.json({policy_version:VERSION,policy_title:TITLE,accepted:Boolean(existing), accepted_at:existing?.accepted_at || null, user_name:nameOf(profile)},{headers:{'Cache-Control':'no-store'}});
    }
    if (action !== 'accept') return Response.json({error:'Unsupported action'},{status:400});
    if (existing) return Response.json({accepted:true,accepted_at:existing.accepted_at,policy_version:VERSION},{headers:{'Cache-Control':'no-store'}});
    if (body.confirmed !== true || body.policy_version !== VERSION) return Response.json({error:'Review and explicitly accept the current policy version.'},{status:400});
    const signature=String(body.signature || '').trim().replace(/\s+/g,' ').slice(0,100);
    if (signature.length < 3 || !/[a-z]/i.test(signature)) return Response.json({error:'Enter your full name to sign the acknowledgment.'},{status:400});
    const receipt=await api.asServiceRole.entities.AcceptableUseAcknowledgment.create({
      user_id:profile.id,user_email:profile.email,user_name:nameOf(profile),
      policy_version:VERSION,policy_title:TITLE,signed_name:signature,
      accepted_at:new Date().toISOString(),status:'approved',
      source:'pathfinder-app-wide-user-agreement',
      user_agent:String(req.headers.get('user-agent') || '').slice(0,180)
    });
    return Response.json({accepted:true,accepted_at:receipt.accepted_at,policy_version:VERSION},{headers:{'Cache-Control':'no-store'}});
  } catch(error: any) {
    return Response.json({error:'Unable to verify or record acceptable-use approval.',detail:String(error?.message||'').slice(0,130)},{status:500});
  }
}