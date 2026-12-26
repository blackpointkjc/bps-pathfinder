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
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const rank = String(user.rank || '').trim().toLowerCase().replace(/[.]/g, '').replace(/\s+/g, ' ');
    const roles = new Set([user.role, ...(user.additional_roles || [])].map(value => String(value).toLowerCase()));
    const isSupervisor = user.is_supervisor === true || roles.has('supervisor') || roles.has('full_access') || ['corporal','first sergeant','sergeant','lieutenant','lt','lt colonel','lt col','lieutenant colonel','captain','major','colonel'].includes(rank);
    const isAdmin = user.role === 'admin';

    if (!isSupervisor && !isAdmin) {
      return Response.json({ error: 'Only supervisors or admins can generate codes' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const targetEmail = body.email || user.email;
    const targetRank = body.rank || user.rank || '';
    const targetLastName = body.last_name || user.last_name || '';

    // Only admin can generate for others
    if (targetEmail !== user.email && !isAdmin) {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Determine the "shift day" — resets at 4AM ET
    const now = new Date();
    // Convert to ET (UTC-4 or UTC-5). Use UTC offset approach.
    const etOffset = -5 * 60; // EST base; DST handled approximately
    const etNow = new Date(now.getTime() + (etOffset * 60 * 1000) + (now.getTimezoneOffset() * 60 * 1000));
    // Check ET time: if before 4AM, use previous day's date
    const etHour = etNow.getUTCHours();
    if (etHour < 4) {
      etNow.setUTCDate(etNow.getUTCDate() - 1);
    }
    const today = etNow.toISOString().split('T')[0];

    // Check if code already exists for today
    const existing = await base44.asServiceRole.entities.SupervisorDailyCode.filter({
      supervisor_email: targetEmail,
      code_date: today,
      is_active: true
    });

    if (existing.length > 0) {
      return Response.json({ code: existing[0] });
    }

    // Get all today's codes to ensure uniqueness
    const todayCodes = await base44.asServiceRole.entities.SupervisorDailyCode.filter({
      code_date: today
    });
    const usedCodes = new Set(todayCodes.map(c => c.code));

    // Generate unique 4-digit code
    let code;
    let attempts = 0;
    do {
      code = String(Math.floor(1000 + Math.random() * 9000));
      attempts++;
      if (attempts > 200) {
        return Response.json({ error: 'Could not generate unique code, try again' }, { status: 500 });
      }
    } while (usedCodes.has(code));

    // Expires at next 4AM ET (the start of the next shift day)
    const expiry = new Date();
    // Find next 4AM ET
    const etOffsetMs = -5 * 60 * 60 * 1000;
    const etExpiry = new Date(expiry.getTime() + etOffsetMs + (expiry.getTimezoneOffset() * 60 * 1000));
    // Set to 4AM of today in ET
    etExpiry.setUTCHours(4, 0, 0, 0);
    // If we're already past 4AM ET today, expiry is 4AM tomorrow
    const etNowForExpiry = new Date(expiry.getTime() + etOffsetMs + (expiry.getTimezoneOffset() * 60 * 1000));
    if (etNowForExpiry.getUTCHours() >= 4) {
      etExpiry.setUTCDate(etExpiry.getUTCDate() + 1);
    }
    // Convert back to UTC
    const endOfDay = new Date(etExpiry.getTime() - etOffsetMs - (expiry.getTimezoneOffset() * 60 * 1000));

    const newCode = await base44.asServiceRole.entities.SupervisorDailyCode.create({
      supervisor_email: targetEmail,
      supervisor_rank: targetRank,
      supervisor_last_name: targetLastName,
      code,
      code_date: today,
      expires_at: endOfDay.toISOString(),
      is_active: true,
    });

    return Response.json({ code: newCode });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});