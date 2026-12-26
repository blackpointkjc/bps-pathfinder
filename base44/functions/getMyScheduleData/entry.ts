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

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function readWithRetry(label: string, loader: () => Promise<any[]>, optional = false, optionalErrors: string[] = []) {
  const maxAttempts = optional ? 1 : 3;
  let lastError: any = null;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const rows = await loader();
      return Array.isArray(rows) ? rows : [];
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts - 1) await delay(450 * (attempt + 1));
    }
  }
  console.error(`getMyScheduleData could not load ${label}`, lastError);
  if (optional) { optionalErrors.push(label); return []; }
  throw lastError || new Error(`Unable to load ${label}`);
}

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

    const me = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    if (!me?.email) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const roles = new Set((me.additional_roles || []).map((role: unknown) => String(role).toLowerCase()));
    let officer = me;
    if (body.preview_user_id) {
      if (me.role !== 'admin' && !roles.has('full_access')) return Response.json({ error: 'Preview access denied' }, { status: 403 });
      officer = await base44.asServiceRole.entities.User.get(String(body.preview_user_id)).catch(() => null);
      if (!officer?.id) return Response.json({ error: 'Officer not found' }, { status: 404 });
    }
    const optionalErrors: string[] = [];
    const storedUser = await base44.asServiceRole.entities.User.get(String(officer.id)).catch(() => null);
    const identities = [officer, storedUser].filter(Boolean);
    const aliases = [...new Set(identities.flatMap(person => [person.email, person.work_email, person.pathfinder_email,
      person.microsoft_email, person.outlook_email, ...(person.email_aliases || [])]).map(value => String(value || '').trim().toLowerCase()).filter(Boolean))];
    const identityQuery = { officer_email: { $in: aliases } };

    // Load the officer's core schedule first, then supporting datasets in a
    // controlled sequence. The previous seven-read Promise.all burst could be
    // throttled by Base44 and make the entire Schedule page fail even when only an
    // optional vehicle/PTO lookup was temporarily unavailable.
    const schedules = await readWithRetry(
      'officer schedule',
      async () => {
        const direct = await base44.asServiceRole.entities.Schedule.filter(identityQuery, '-shift_date', 1000);
        if (direct.length) return direct;
        // Recover schedules stored before an officer's login alias was changed.
        // Match only canonical verified aliases, never other officers' shifts.
        const recent = await base44.asServiceRole.entities.Schedule.list('-shift_date', 1500);
        return recent.filter((row: any) => aliases.includes(String(row.officer_email || '').trim().toLowerCase()));
      },
    );
    const callOuts = await readWithRetry('call-outs', () => base44.asServiceRole.entities.CallOut.filter(identityQuery, '-call_out_date', 1000));
    const weekStatuses = await readWithRetry(
      'schedule week status',
      () => base44.asServiceRole.entities.ScheduleWeekStatus.list('-week_start_date', 500),
    );
    const vehicleAssignments = await readWithRetry(
      'vehicle assignments',
      () => base44.asServiceRole.entities.VehicleAssignment.list('-assignment_date', 1000),
      true, optionalErrors,
    );
    const dutySupervisorAssignments = await readWithRetry(
      'duty supervisor assignments',
      () => base44.asServiceRole.entities.DutySupervisorAssignment.list('-assignment_date', 1000),
      true, optionalErrors,
    );
    const locations = await readWithRetry(
      'locations',
      () => base44.asServiceRole.entities.Location.list('site_name', 1000),
      true, optionalErrors,
    );
    const payrollPeriods = await readWithRetry(
      'payroll periods',
      () => base44.asServiceRole.entities.PayrollPeriod.list('-start_date', 200),
      true, optionalErrors,
    );
    const pto = await readWithRetry(
      'approved PTO',
      () => base44.asServiceRole.entities.TimeOffRequest.filter({ created_by_id: officer.id, status: 'approved' }, '-created_date', 500),
      true, optionalErrors,
    );

    return Response.json({
      schedules: schedules || [],
      callOuts: callOuts.filter((row: any) => row.voided !== true && row.active !== false),
      sourceErrors: [...optionalErrors],
      weekStatuses: weekStatuses || [],
      vehicleAssignments: (vehicleAssignments || []).filter((a: any) => aliases.includes(String(a.primary_officer_email || '').toLowerCase()) || aliases.includes(String(a.partner_officer_email || '').toLowerCase())),
      dutySupervisorAssignments: dutySupervisorAssignments || [],
      locations: (locations || []).filter((location: any) => location.active !== false),
      payrollPeriods: payrollPeriods || [],
      approvedPTO: pto || [],
    });
  } catch (error) {
    console.error('getMyScheduleData failed', error);
    return Response.json({ error: error?.message || 'Unable to load schedule' }, { status: 500 });
  }
});
