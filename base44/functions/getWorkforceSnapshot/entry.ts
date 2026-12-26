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

const lower = (value: unknown) => String(value || '').trim().toLowerCase();

function easternDateKey(value: Date | string = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const me = await base44.auth.me().then(__portalAppIdentity).catch(() => null);
    if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const roles = new Set((me.additional_roles || []).map((role: unknown) => lower(role)));
    const blocked = roles.has('client') || roles.has('student') || roles.has('pending')
      || ['client','student','pending'].includes(lower(me.user_type))
      || ['client','student'].includes(lower(me.rank));
    if (blocked) return Response.json({ error: 'Operational access required' }, { status: 403 });

    const recentCutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const [usersResult, entriesResult, activeResult] = await Promise.allSettled([
      base44.asServiceRole.entities.User.list('-updated_date', 1200),
      base44.asServiceRole.entities.TimeEntry.filter({ clock_in: { $gte: recentCutoff } }, '-clock_in', 600),
      base44.asServiceRole.entities.ActiveOfficer.filter({ session_active: true }, '-last_update', 400),
    ]);

    const users = usersResult.status === 'fulfilled' && Array.isArray(usersResult.value) ? usersResult.value : [];
    const entries = entriesResult.status === 'fulfilled' && Array.isArray(entriesResult.value) ? entriesResult.value : [];
    const activeRows = activeResult.status === 'fulfilled' && Array.isArray(activeResult.value) ? activeResult.value : [];
    const errors: string[] = [];
    if (usersResult.status === 'rejected') errors.push('employee directory');
    if (entriesResult.status === 'rejected') errors.push('time entries');
    if (activeResult.status === 'rejected') errors.push('live officer sessions');

    const today = easternDateKey();
    const employees = users.filter((row: any) =>
      !row?.termination_date && lower(row?.employment_status) !== 'terminated'
    );
    const todayEntries = entries.filter((entry: any) =>
      entry?.clock_in && entry?.archived !== true && easternDateKey(entry.clock_in) === today
    );
    const activeEntries = entries.filter((entry: any) =>
      entry?.clock_in && !entry?.clock_out && entry?.archived !== true
    );

    const newestSessionByEmail = new Map<string, any>();
    for (const row of activeRows) {
      const email = lower(row?.officer_email);
      if (!email || newestSessionByEmail.has(email)) continue;
      newestSessionByEmail.set(email, row);
    }
    const signedIn = [...newestSessionByEmail.values()].filter((row: any) => row?.session_active === true);
    const online = signedIn.filter((row: any) => {
      const at = new Date(row?.last_update || 0).getTime();
      return Number.isFinite(at) && Date.now() - at <= 15 * 60 * 1000;
    });

    return Response.json({
      success: true,
      generated_at: new Date().toISOString(),
      today,
      users: employees,
      today_entries: todayEntries,
      active_entries: activeEntries,
      signed_in_units: signedIn,
      counts: {
        active_employees: employees.length,
        admins: employees.filter((row: any) => lower(row?.role) === 'admin').length,
        clocked_in: activeEntries.length,
        today_entries: todayEntries.length,
        signed_in: signedIn.length,
        online: online.length,
      },
      load_errors: errors,
    });
  } catch (error) {
    console.error('getWorkforceSnapshot failed', error);
    return Response.json({ error: error?.message || 'Unable to load workforce snapshot' }, { status: 500 });
  }
});