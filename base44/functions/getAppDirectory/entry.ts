import { hasAccountingAccess } from '../../shared/businessRolePolicy.ts';
const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { createClientFromRequest } from 'npm:@base44/sdk';
import { portalSessionState } from '../../shared/portalLoginGuard.ts';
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

function lowerRoles(user: any) {
  return new Set((user?.additional_roles || []).map((r: string) => String(r).toLowerCase()));
}

const cleanEmail = (value: any) => String(value || '').trim().toLowerCase();
const delay = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

async function readSource(label: string, loader: () => Promise<any[]>, errors: Record<string,string>) {
  let lastError: any = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const rows = await loader();
      return Array.isArray(rows) ? rows : [];
    } catch (error) {
      lastError = error;
      if (attempt === 0) await delay(300);
    }
  }
  errors[label] = String(lastError?.message || lastError || 'Unavailable');
  console.warn(`getAppDirectory ${label} unavailable`, lastError);
  return [];
}

function addEmailAliases(entry: any, teamsByUser: Map<string, any>, outlookByUser: Map<string, any>) {
  const teams = teamsByUser.get(String(entry?.id || ''));
  const outlook = outlookByUser.get(String(entry?.id || ''));
  const workEmail = cleanEmail(entry?.work_email || entry?.email);
  const pathfinderEmail = cleanEmail(teams?.pathfinder_email || outlook?.pathfinder_email || entry?.pathfinder_email || workEmail);
  const microsoftEmail = cleanEmail(teams?.microsoft_email || outlook?.outlook_email || entry?.microsoft_email || entry?.outlook_email);
  const aliases = [...new Set([entry?.email, workEmail, pathfinderEmail, microsoftEmail, entry?.outlook_email, ...(Array.isArray(entry?.email_aliases) ? entry.email_aliases : [])].map(cleanEmail).filter(Boolean))];
  return {
    ...entry,
    email: workEmail || pathfinderEmail,
    work_email: workEmail || pathfinderEmail,
    pathfinder_email: pathfinderEmail || workEmail,
    microsoft_email: microsoftEmail,
    outlook_email: cleanEmail(outlook?.outlook_email || teams?.microsoft_email || entry?.outlook_email || entry?.microsoft_email),
    email_aliases: aliases,
  };
}

function safeUser(entry: any, full = false, includePrivateSelf = false) {
  if (full) return entry;
  return {
    id: entry.id,
    ps_role: entry.ps_role || 'none',
    approved_leave_windows: entry.approved_leave_windows || [],
    out_of_office_source: entry.out_of_office_source || '',
    command_seniority_order: entry.command_seniority_order,
    out_of_office: entry.out_of_office === true,
    out_of_office_start: entry.out_of_office_start || '',
    out_of_office_return: entry.out_of_office_return || '',
    email: entry.email || '',
    work_email: entry.work_email || entry.email || '',
    pathfinder_email: entry.pathfinder_email || entry.email || '',
    microsoft_email: entry.microsoft_email || '',
    outlook_email: entry.outlook_email || entry.microsoft_email || '',
    email_aliases: entry.email_aliases || [entry.email].filter(Boolean),
    first_name: entry.first_name || '',
    last_name: entry.last_name || '',
    full_name: entry.full_name || '',
    rank: entry.rank || '',
    platoon: entry.platoon || '',
    oversight_platoon: entry.oversight_platoon || '',
    supervisor_id: entry.supervisor_id || '',
    supervisor_name: entry.supervisor_name || '',
    next_level_supervisor_id: entry.next_level_supervisor_id || '',
    next_level_supervisor_name: entry.next_level_supervisor_name || '',
    mobile_phone: entry.mobile_phone || '',
    unit_number: entry.unit_number || '',
    badge_number: entry.badge_number || '',
    division: entry.division || '',
    subdivision: entry.subdivision || '',
    substation: entry.substation || '',
    profile_photo_url: entry.profile_photo_url || entry.profile_photo_original_url || '',
    profile_photo_original_url: entry.profile_photo_original_url || '',
    additional_roles: entry.additional_roles || [],
    role: entry.role || 'user',
    is_supervisor: entry.is_supervisor === true,
    dispatch_role: entry.dispatch_role === true,
    dispatch_duty_active: entry.dispatch_duty_active===true,
    dispatch_duty_locked: entry.dispatch_duty_locked===true,
    user_type: entry.user_type || '',
    account_type: entry.account_type || '',
    portal_type: entry.portal_type || '',
    account_status: entry.account_status || '',
    employment_status: entry.employment_status || '',
    termination_date: entry.termination_date || '',
    assigned_sites: entry.assigned_sites || [],
    assigned_locations: entry.assigned_locations || [],
    assigned_location: entry.assigned_location || '',
    status: entry.status,
    status_since: entry.status_since || entry.last_updated || '',
    last_updated: entry.last_updated || entry.updated_date || '',
    ...(includePrivateSelf ? {
      address: entry.address || '',
      city: entry.city || '',
      state: entry.state || '',
      zip: entry.zip || '',
      current_call_id: entry.current_call_id || '',
      current_call_info: entry.current_call_info || '',
    } : {}),
  };
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&(await portalSessionState(req,base44,__portalCaller)).state==='invalid')return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const me = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const roles = lowerRoles(me);
    const rank = String(me.rank || '').toLowerCase();
    const fullAccess = me.role === 'admin' || roles.has('full_access');
    const hrAccess = fullAccess || roles.has('hr') || rank === 'human resources';
    const trainerAccess = fullAccess || roles.has('trainer');
    const accountingAccess = hasAccountingAccess(me);
    const supervisorAccess = fullAccess || roles.has('supervisor');
    // Trainers do not receive full employee records from the general app directory.
    // Training-specific pages must use getTrainingUsers, which returns only the
    // identity/certification fields necessary for training work.
    const internalPrivileged = hrAccess || accountingAccess || supervisorAccess;
    const clientOnly = !fullAccess && (roles.has('client') || [me.role, me.user_type, me.account_type, me.portal_type, rank].some(value => String(value || '').trim().toLowerCase() === 'client'));
    const studentOnly = !fullAccess && roles.has('student');

    // Keep the operational directory responsive even when an optional identity
    // source is slow. Two small read groups avoid the old 5-call serial chain that
    // could exceed the browser's 15-second request timeout and falsely appear down.
    // Individual source failures are returned as metadata instead of blanking the
    // entire directory with a 500 response.
    const sourceErrors: Record<string,string> = {};
    const [rawUsersRead, rawLocations] = await Promise.all([
      readSource('company employees', () => base44.asServiceRole.entities.User.list(undefined, 1000), sourceErrors),
      readSource('locations', () => base44.asServiceRole.entities.Location.list('site_name', 1000), sourceErrors),
    ]);
    const rawDivisions = await readSource(
      'divisions',
      () => base44.asServiceRole.entities.Division.list('division_name', 1000),
      sourceErrors,
    );
    const rawUsers = rawUsersRead.length ? rawUsersRead : [me];

    // Linked work/Microsoft aliases are now stored on the canonical User record.
    // Do not scan MicrosoftTeamsIdentity/OutlookMailboxLink for every directory
    // request; those reads were duplicated again during auth and performance loads.
    const directoryUsers = (rawUsers || []).map((entry: any) => addEmailAliases(entry, new Map(), new Map()));

    const internalRoles = new Set(['cad_access','officer','supervisor','hr','accounting','trainer','full_access','support_staff']);
    const isInternal = (entry: any) => {
      const rs = new Set((entry.additional_roles || []).map((r: string) => String(r).toLowerCase()));
      const r = String(entry.rank || '').toLowerCase();
      const t = String(entry.user_type || entry.account_type || entry.portal_type || '').toLowerCase();
      if (entry.termination_date) return false;
      if (rs.has('client') || rs.has('student') || ['client','student','pending'].includes(t) || ['client','student'].includes(r)) return false;
      return entry.role === 'admin' || [...rs].some((x: unknown) => internalRoles.has(String(x))) || Boolean(r && !['client','student'].includes(r)) || String(entry.employment_status || '').toLowerCase() === 'active';
    };

    const hireDates=[...new Set(directoryUsers.map((entry:any)=>Date.parse(entry.hire_date)).filter(Number.isFinite))].sort((a:any,b:any)=>a-b);
    directoryUsers.forEach((entry:any)=>entry.command_seniority_order=Number.isFinite(Date.parse(entry.hire_date))?hireDates.indexOf(Date.parse(entry.hire_date)):Number.MAX_SAFE_INTEGER);
    let users: any[] = [];
    if (fullAccess) {
      users = directoryUsers.map((u: any) => safeUser(u, true));
    } else if (hrAccess) {
      users = directoryUsers.filter(isInternal).map((u: any) => safeUser(u, true));
    } else if (clientOnly) {
      users = directoryUsers.filter(isInternal).map((u: any) => safeUser(u, false));
    } else if (studentOnly) {
      users = directoryUsers.filter((u: any) => u.email === cleanEmail(me.email) || lowerRoles(u).has('trainer') || u.role === 'admin').map((u: any) => safeUser(u, false));
    } else {
      users = directoryUsers.filter(isInternal).map((u: any) => safeUser(
        u,
        internalPrivileged,
        cleanEmail(u.email) === cleanEmail(me.email),
      ));
    }

    let locations = rawLocations || [];
    if (clientOnly) {
      locations = locations.filter((l: any) => l.active !== false);
      const allowed = new Set([...(me.assigned_sites || []), ...(me.assigned_locations || []), me.assigned_location].filter(Boolean).map(String));
      locations = locations.filter((l: any) => allowed.has(String(l.site_name)) || String(l.assigned_client_email || '').toLowerCase() === String(me.email || '').toLowerCase());
    }

    const divisions = clientOnly
      ? (rawDivisions || []).filter((d: any) => d.active !== false)
      : (rawDivisions || []);

    users.sort((a: any, b: any) => `${a.last_name || ''} ${a.first_name || ''}`.localeCompare(`${b.last_name || ''} ${b.first_name || ''}`));

    return Response.json({
      success: true,
      users,
      locations,
      divisions,
      meta: {
        user_count: users.length,
        location_count: locations.length,
        division_count: divisions.length,
        degraded_sources: Object.keys(sourceErrors),
        source_errors: sourceErrors,
        data_health: Object.keys(sourceErrors).length ? 'partial' : 'verified',
      },
    });
  } catch (error: any) {
    console.error('getAppDirectory failed', error);
    return Response.json({ error: error?.message || 'Unable to load app directory', users: [], locations: [], divisions: [] }, { status: 500 });
  }
});