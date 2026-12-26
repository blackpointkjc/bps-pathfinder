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
    if (!user?.email) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const roles = new Set((user.additional_roles || []).map((role: string) => String(role).toLowerCase()));
    if (!roles.has('officer') && user.role !== 'admin' && !roles.has('full_access')) {
      return Response.json({ error: 'Officer access required' }, { status: 403 });
    }

    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const shiftId = String(body.shift_id || '');
    if (!shiftId) return Response.json({ error: 'Shift is required' }, { status: 400 });

    const shift = await base44.asServiceRole.entities.Schedule.get(shiftId);
    if (!shift) return Response.json({ error: 'Shift not found' }, { status: 404 });
    if (!shift.is_open || String(shift.officer_email || '').toUpperCase() !== 'OPEN') {
      return Response.json({ error: 'This shift is no longer available' }, { status: 409 });
    }

    const pto = await base44.asServiceRole.entities.TimeOffRequest.list('-created_date', 5000);
    const onApprovedLeave = (pto || []).some((request: any) => {
      const email = String(request.requested_by_email || request.created_by || '').toLowerCase();
      const status = String(request.status || '').toLowerCase();
      return email === String(user.email).toLowerCase() && status === 'approved' && shift.shift_date >= String(request.start_date || '').slice(0, 10) && shift.shift_date <= String(request.end_date || '').slice(0, 10);
    });
    if (onApprovedLeave) return Response.json({ error: 'You cannot claim a shift during approved time off' }, { status: 409 });

    await base44.asServiceRole.entities.Schedule.update(shiftId, { officer_email: user.email, is_open: false });
    return Response.json({ success: true, shift_id: shiftId });
  } catch (error) {
    console.error('claimOpenShift failed', error);
    return Response.json({ error: error?.message || 'Unable to claim shift' }, { status: 500 });
  }
});
