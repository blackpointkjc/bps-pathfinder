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

const lower = (value: unknown) => String(value || '').trim().toLowerCase();
const ALLOWED_FIELDS = [
  'location','day_of_week','specific_date','shift_type','start_time','end_time',
  'preferred_officers','num_officers','priority','is_required','notes','active'
];

function cleanData(input: any) {
  const output: Record<string, unknown> = {};
  for (const field of ALLOWED_FIELDS) if (input?.[field] !== undefined) output[field] = input[field];
  if (Array.isArray(output.preferred_officers)) {
    output.preferred_officers = [...new Set((output.preferred_officers as any[]).map(value => lower(value)).filter(Boolean))].slice(0, 3);
  }
  if (output.num_officers !== undefined) output.num_officers = Math.max(1, Math.min(10, Number(output.num_officers) || 1));
  return output;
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

    const user = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const roles = new Set((user.additional_roles || []).map((role: unknown) => lower(role)));
    const allowed = user.role === 'admin' || roles.has('full_access');
    if (!allowed) return Response.json({ error: 'Administrator or full-access permission is required' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const action = lower(body.action || 'list');

    if (action === 'list') {
      const rows = await base44.asServiceRole.entities.PlannedShift.list('location', 1000).catch(() => []);
      return Response.json({ success: true, rows: rows || [] });
    }

    if (action === 'create') {
      const data = cleanData(body.data || {});
      if (!data.location || !data.start_time || !data.end_time) {
        return Response.json({ error: 'Location, start time, and end time are required' }, { status: 400 });
      }
      const row = await base44.asServiceRole.entities.PlannedShift.create(data);
      return Response.json({ success: true, row });
    }

    const id = String(body.id || '').trim();
    if (!id) return Response.json({ error: 'Planned shift ID is required' }, { status: 400 });

    if (action === 'update') {
      const row = await base44.asServiceRole.entities.PlannedShift.update(id, cleanData(body.data || {}));
      return Response.json({ success: true, row });
    }

    if (action === 'delete') {
      await base44.asServiceRole.entities.PlannedShift.delete(id);
      return Response.json({ success: true });
    }

    if (action === 'post') {
      const targetDate = String(body.target_date || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        return Response.json({ error: 'A valid target date is required' }, { status: 400 });
      }
      const shift = await base44.asServiceRole.entities.PlannedShift.get(id);
      if (!shift) return Response.json({ error: 'Planned shift was not found' }, { status: 404 });

      const locations = await base44.asServiceRole.entities.Location.list('site_name', 1000).catch(() => []);
      const location = (locations || []).find((item: any) => String(item.site_name || '') === String(shift.location || ''));
      const locationLabel = location?.address ? `${location.site_name}: ${location.address}` : String(shift.location || '');

      const startMinutes = Number(String(shift.start_time || '').replace(':', ''));
      const endMinutes = Number(String(shift.end_time || '').replace(':', ''));
      const overnight = Number.isFinite(startMinutes) && Number.isFinite(endMinutes) && endMinutes < startMinutes;
      const preferred = Array.isArray(shift.preferred_officers) ? shift.preferred_officers.map(lower).filter(Boolean).slice(0, 3) : [];
      const count = Math.max(1, Math.min(10, Number(shift.num_officers) || 1));

      const rows = Array.from({ length: count }, (_, index) => {
        const officerEmail = preferred[index] || 'OPEN';
        return {
          officer_email: officerEmail,
          shift_date: targetDate,
          start_time: shift.start_time,
          end_time: shift.end_time,
          location: locationLabel,
          is_open: officerEmail === 'OPEN',
          is_split_shift: overnight,
        };
      });

      const created = await base44.asServiceRole.entities.Schedule.bulkCreate(rows);
      await base44.asServiceRole.entities.PlannedShift.update(id, { active: false });
      return Response.json({ success: true, created: created || rows, posted_count: rows.length });
    }

    return Response.json({ error: 'Unsupported action' }, { status: 400 });
  } catch (error) {
    console.error('managePlannedShifts failed', error);
    return Response.json({ error: error?.message || 'Unable to manage planned shifts' }, { status: 500 });
  }
});
