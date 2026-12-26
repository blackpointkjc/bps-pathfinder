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

const ENTITY_MAP:any = {
  trespass: 'TrespassingNotice',
  complaint: 'CriminalComplaint',
  summons: 'Summons',
  subpoena: 'WitnessSubpoenaRequest',
};

const refsForUser = (user:any) => new Set(
  [user?.id, user?.email, user?.work_email, user?.pathfinder_email, user?.microsoft_email]
    .filter(Boolean)
    .map((value:any) => String(value).trim().toLowerCase())
);

const belongsTo = (record:any, refs:Set<string>) => [
  record?.created_by_id,
  record?.created_by,
  record?.created_by_email,
  record?.officer_email,
  record?.submitted_by,
  record?.submitted_by_email,
  record?.reporting_officer_email,
  record?.requested_by_email,
  record?.requested_by_id,
].filter(Boolean).some(value => refs.has(String(value).trim().toLowerCase()));

const retry = async <T>(fn:() => Promise<T>):Promise<T> => {
  let last:any;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try { return await fn(); }
    catch (error) {
      last = error;
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
    }
  }
  throw last;
};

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

    const body = await req.json().catch(() => ({}));
    const type = String(body?.type || '').toLowerCase();
    const entityName = ENTITY_MAP[type];
    if (!entityName) return Response.json({ error: 'Unknown legal record type' }, { status: 400 });

    const roles = new Set((user.additional_roles || []).map((role:string) => String(role).toLowerCase()));
    const isAdmin = user.role === 'admin' || roles.has('full_access');
    const refs = refsForUser(user);
    const action = String(body?.action || 'list').toLowerCase();

    if (action === 'update') {
      const id = String(body?.id || '');
      if (!id) return Response.json({ error: 'Record id is required' }, { status: 400 });
      const existing = await retry(() => base44.asServiceRole.entities[entityName].get(id));
      if (!existing) return Response.json({ error: 'Record not found' }, { status: 404 });
      if (!isAdmin && !belongsTo(existing, refs)) return Response.json({ error: 'You can only edit your own legal record' }, { status: 403 });
      const data = body?.data && typeof body.data === 'object' ? body.data : {};
      const updated = await retry(() => base44.asServiceRole.entities[entityName].update(id, data));
      return Response.json({ success: true, record: updated || { ...existing, ...data, id } });
    }

    const rows:any[] = await retry(() => base44.asServiceRole.entities[entityName].list('-updated_date', 500));
    const visible = isAdmin ? (rows || []) : (rows || []).filter(record => belongsTo(record, refs));

    return Response.json({
      success: true,
      rows: visible,
      total: visible.length,
      is_admin: isAdmin,
    });
  } catch (error) {
    console.error('getLegalRecordHistory failed', error);
    return Response.json({ error: error?.message || 'Unable to load legal record history' }, { status: 500 });
  }
});
