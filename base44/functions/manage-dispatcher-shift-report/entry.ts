const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { createClientFromRequest } from "npm:@base44/sdk";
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
const rolesOf = (user: any) => new Set((user?.additional_roles || []).map((role: unknown) => lower(role)));

function canDispatch(user: any) {
  const roles = rolesOf(user);
  return !!user&&!user.disabled&&user.portal_approved!==false&&!['client','student','visitor','pending'].some(r=>roles.has(r)||lower(user.role)===r||lower(user.user_type)===r)&&(['dispatch','dispatcher'].includes(lower(user.role))||user.dispatch_role===true||roles.has('dispatch')||roles.has('dispatcher'));
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !canDispatch(__portalCaller) && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const me = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    if (!me) return Response.json({ error: 'Authentication required' }, { status: 401 });
    if (!canDispatch(me)) return Response.json({ error: 'Dispatch role required' }, { status: 403 });

    const { reportId, data, isDraft = false } = await req.json();
    if (!data?.shift_date) return Response.json({ error: 'Shift date is required' }, { status: 400 });
    const payload = {
      dispatcher_email: me.email || '',
      dispatcher_name: me.full_name || [me.rank, me.first_name, me.last_name].filter(Boolean).join(' ') || me.email || 'Dispatcher',
      shift_date: data.shift_date,
      shift_start: data.shift_start || '',
      shift_end: data.shift_end || '',
      summary: data.summary || '',
      dispatch_log: Array.isArray(data.dispatch_log) ? data.dispatch_log : [],
      status: isDraft ? 'draft' : 'submitted',
      was_rejected: false,
      admin_notes: '',
    };

    let report;
    if (reportId) {
      const current = await base44.asServiceRole.entities.DispatcherShiftReport.get(reportId);
      if (!current) return Response.json({ error: 'Dispatcher shift log not found' }, { status: 404 });
      const owns = lower(current.dispatcher_email) === lower(me.email);
      if (!owns && me.role !== 'admin' && !rolesOf(me).has('full_access')) return Response.json({ error: 'You can only edit your own dispatcher shift log' }, { status: 403 });
      if (current.status === 'approved') return Response.json({ error: 'Approved dispatcher logs cannot be edited' }, { status: 409 });
      report = await base44.asServiceRole.entities.DispatcherShiftReport.update(reportId, payload);
    } else {
      report = await base44.asServiceRole.entities.DispatcherShiftReport.create(payload);
    }
    return Response.json({ success: true, report });
  } catch (error) {
    console.error('manage-dispatcher-shift-report failed', error);
    return Response.json({ error: error?.message || 'Unable to save dispatcher shift log' }, { status: 500 });
  }
});