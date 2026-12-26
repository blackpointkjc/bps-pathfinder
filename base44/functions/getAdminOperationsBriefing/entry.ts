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

// Warm-worker successful source cache avoids repeated company-wide scans.
const sourceCache = new Map<string, { value:any[]; freshUntil:number; staleUntil:number }>();
const sleep = (ms:number) => new Promise(resolve => setTimeout(resolve, ms));

Deno.serve(async req => {
  try {
    const api = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await api.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,api,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await api.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    api.auth.me = async () => __portalCaller;

    const me = await api.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    const roles = new Set((me?.additional_roles || []).map((role:unknown) => String(role).toLowerCase()));
    if (!me || (me.role !== 'admin' && !roles.has('full_access')))
      return Response.json({error:'Administrator access required'},{status:403});

    const sourceErrors:string[] = [];
    const staleSources:string[] = [];
    const read = async (label:string, callback:()=>Promise<any[]>) => {
      const prior = sourceCache.get(label);
      if (prior && prior.freshUntil > Date.now()) return prior.value;
      for (let attempt=0; attempt<3; attempt++) {
        try {
          const result = await callback();
          if (!Array.isArray(result)) throw new Error('Invalid source response');
          sourceCache.set(label, { value:result, freshUntil:Date.now()+300000, staleUntil:Date.now()+900000 });
          return result;
        } catch(error:any) {
          const rateLimited = Number(error?.status || error?.response?.status) === 429 || /rate limit|too many requests/i.test(String(error?.message || ''));
          // A burst limit clears on its own, so a brief backoff usually recovers
          // the live count instead of falling back to a stale figure.
          if (attempt < 2) { await sleep(rateLimited ? 900 * (attempt + 1) : 300); continue; }
          if (prior && prior.staleUntil > Date.now()) { staleSources.push(label); return prior.value; }
          sourceErrors.push(label);
          console.warn('Admin briefing source unavailable:',label,error?.message || error);
          return null;
        }
      }
      sourceErrors.push(label);
      return null;
    };
    // These operations are serialized to avoid introducing new Base44 request bursts.
    const users = await read('User directory',()=>api.asServiceRole.entities.User.list('-updated_date',1000));
    // These tables are independently optional; loading in parallel reduces the
    // chance that three sequential scans exceed the backend read budget.
    const enrollments=await read('Student enrollment',()=>api.asServiceRole.entities.StudentEnrollment.list('-created_date',100));
    const access=await read('Access requests',()=>api.asServiceRole.entities.AccessRequest.list('-created_date',150));
    const tasks=await read('Assigned work',()=>api.asServiceRole.entities.Task.list('-created_date',250));
    const pendingAccess=(access||[]).filter((row:any)=>String(row.status||'pending').toLowerCase()==='pending');
    const openTasks=(tasks||[]).filter((row:any)=>String(row.status||'open').toLowerCase()==='open');
    // Trainer assignments remain actionable, but the admin queue counts officers.
    const officerReviews = [...new Map(openTasks
      .filter((item:any)=>item.title === 'Review new officer certifications' && (users||[]).some((person:any)=>person.id===item.related_id&&!person.termination_date))
      .map((item:any)=>[String(item.related_id || item.id),item])).values()];
    const pendingEmployees = (users || []).filter((user:any)=>{
      const rank = String(user.rank || '').toLowerCase();
      const assigned = (user.additional_roles || []).length || user.role === 'admin' || user.role === 'dispatch';
      return !assigned && !user.termination_date && rank !== 'student registration pending';
    });
    const enrollmentRows = (enrollments || []).filter((item:any)=>['invited','profile_submitted'].includes(item.status));
    const namesById = new Map((users || []).map((user:any)=>[String(user.id), [user.first_name,user.last_name].filter(Boolean).join(' ').trim() || user.full_name?.trim() || user.email || `Account ${user.id}`]));
    return Response.json({
      success:true, generated_at:new Date().toISOString(), source_errors:sourceErrors, stale_sources:staleSources,
      status:{
        pending_employees: users === null ? null : pendingEmployees.length,
        pending_access_requests: access === null ? null : pendingAccess.length,
        pending_students: enrollments === null ? null : enrollmentRows.length,
        pending_trainer_reviews: tasks === null ? null : officerReviews.length,
        pending_hr: users === null || access === null ? null : pendingEmployees.length + pendingAccess.length,
      },
      items:[
        ...pendingEmployees.slice(0,30).map((item:any)=>({id:'employee-'+item.id,area:'HR',label:'Employee onboarding / access approval',person:namesById.get(String(item.id)) || 'Employee',status:'Pending admin review',page:'AdminCenter?admin_ops_section=people'})),
        ...pendingAccess.slice(0,25).map((item:any)=>({id:'access-'+item.id,area:'HR',label:'Account access request',person:item.full_name || item.email || 'Applicant',status:'Awaiting HR/admin decision',page:'AdminCenter?admin_ops_section=people'})),
        ...enrollmentRows.slice(0,35).map((item:any)=>({id:'student-'+item.id,area:'Student',label:'Student registration',person:[item.first_name,item.last_name].filter(Boolean).join(' ') || item.email,status:item.status==='profile_submitted'?'Ready for trainer review':'Waiting for student registration',page:'TrainerCenter?section=students'})),
        ...officerReviews.slice(0,35).map((item:any)=>({
          id:'training-'+(item.related_id || item.id), area:'Training',
          label:'Review officer certifications',
          person:namesById.get(String(item.related_id)) || item.related_name?.trim() || `Officer account unavailable · ${item.related_id || item.id}`,
          status:'Certification review pending',
          page:'TrainerCenter?section=compliance' + (item.related_id ? '&officer_id='+encodeURIComponent(item.related_id) : ''),
          action:'Review certifications',
        })),
      ],
    });
  } catch(error:any) {
    console.error('Admin operations briefing unavailable',error?.message || error);
    return Response.json({error:'Unable to load administrator operations briefing'},{status:500});
  }
});