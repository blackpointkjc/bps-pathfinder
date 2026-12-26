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

const FIREARM_PREFIXES = ['07','08','09','10'];

function computeDcjsExpiration(certs: any[]) {
  const core = certs.find((c: any) => String(c?.course_id || '').startsWith('01') && c?.expiration_date);
  if (core?.expiration_date) return core.expiration_date;
  const dated = certs
    .filter((c: any) => c?.category === 'dcjs' && c?.expiration_date)
    .sort((a: any, b: any) => new Date(a.expiration_date).getTime() - new Date(b.expiration_date).getTime());
  return dated[0]?.expiration_date || '';
}

function computeFirearmExpiration(certs: any[]) {
  const explicit = certs.map((c:any)=>c?.firearm_expiration_date).filter(Boolean).sort();
  if (explicit.length) return explicit[explicit.length - 1];
  const dated = certs
    .filter((c: any) => FIREARM_PREFIXES.some(prefix => String(c?.course_id || '').startsWith(prefix)) && c?.expiration_date)
    .sort((a: any, b: any) => new Date(b.expiration_date).getTime() - new Date(a.expiration_date).getTime());
  return dated[0]?.expiration_date || '';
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
    if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const roles = new Set((me.additional_roles || []).map((r: string) => String(r).toLowerCase()));
    const authorized = me.role === 'admin' || roles.has('trainer') || roles.has('full_access');
    if (!authorized) return Response.json({ error: 'Trainer access required' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const users = await base44.asServiceRole.entities.User.list(undefined, 1000);
    const target = body.user_id
      ? (users || []).find((u: any) => u.id === body.user_id)
      : (users || []).find((u: any) => String(u.email || '').toLowerCase() === String(body.officer_email || '').toLowerCase());
    if (!target) return Response.json({ error: 'Officer not found' }, { status: 404 });

    const targetRoles = new Set((target.additional_roles || []).map((r: string) => String(r).toLowerCase()));
    if (!targetRoles.has('officer')) {
      return Response.json({ error: 'Certification management is limited to users with the Officer role' }, { status: 403 });
    }

    let certs: any[];
    if (body.action === 'upsert') {
      if (!body.cert || typeof body.cert !== 'object') return Response.json({ error: 'cert is required for upsert' }, { status: 400 });
      const current = Array.isArray(target.officer_certifications) ? [...target.officer_certifications] : [];
      const normalize = (value: any) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      const idx = current.findIndex((entry: any) => {
        const courseMatch = body.cert.course_id && normalize(entry.course_id) === normalize(body.cert.course_id);
        const nameMatch = normalize(entry.training_name || entry.name) === normalize(body.cert.training_name || body.cert.name);
        return courseMatch || nameMatch;
      });
      const next = { ...(idx >= 0 ? current[idx] : {}), ...body.cert };
      if (idx >= 0) current[idx] = next; else current.push(next);
      certs = current;
    } else {
      if (!Array.isArray(body.officer_certifications)) return Response.json({ error: 'officer_certifications are required' }, { status: 400 });
      certs = body.officer_certifications;
    }
    const updates = {
      officer_certifications: certs,
      dcjs_expiration: computeDcjsExpiration(certs),
      firearm_expiration: computeFirearmExpiration(certs),
    };
    await base44.asServiceRole.entities.User.update(target.id, updates);
    const verified = await base44.asServiceRole.entities.User.get(target.id);
    if (JSON.stringify(verified?.officer_certifications || []) !== JSON.stringify(certs)) {
      return Response.json({error:'Certification save could not be verified. Review the officer record before closing tasks.'}, {status:500});
    }
    // Review tasks are complete only after the certified officer record is persisted.
    const reviewTasks = await base44.asServiceRole.entities.Task.filter({related_id:target.id,related_type:'general'},'-created_date',100).catch(()=>[]);
    for (const task of reviewTasks || []) {
      if (task.status !== 'completed' && /^Review new officer certifications$/i.test(String(task.title || ''))) {
        await base44.asServiceRole.entities.Task.update(task.id,{status:'completed'});
      }
    }
    const pendingAlerts = await base44.asServiceRole.entities.CertificationTodo.filter({officer_email:target.email},'-created_date',100).catch(()=>[]);
    for (const alert of pendingAlerts || []) {
      if (alert.completed) continue;
      const family = alert.certification_type === 'firearm' ? FIREARM_PREFIXES : ['01'];
      const currentExpiry = alert.certification_type === 'firearm' ? updates.firearm_expiration : updates.dcjs_expiration;
      if (currentExpiry && currentExpiry > String(alert.expiration_date || '') && certs.some((cert:any) => family.some((code:string) => String(cert.course_id || '').startsWith(code)) && cert.expiration_date === currentExpiry)) {
        await base44.asServiceRole.entities.CertificationTodo.update(alert.id,{completed:true,notes:'Renewal recorded and verified in officer certification file'});
      }
    }

    return Response.json({
      success: true,
      user: {
        id: target.id,
        email: target.email || '',
        first_name: target.first_name || '',
        last_name: target.last_name || '',
        rank: target.rank || '',
        unit_number: target.unit_number || '',
        division: target.division || '',
        profile_photo_url: target.profile_photo_url || '',
        additional_roles: target.additional_roles || [],
        officer_certifications: certs,
        dcjs_number: target.dcjs_number || '',
        dcjs_expiration: updates.dcjs_expiration,
        firearm_expiration: updates.firearm_expiration,
      }
    });
  } catch (error) {
    console.error('manageOfficerCertifications failed', error);
    return Response.json({ error: error?.message || 'Unable to update certifications' }, { status: 500 });
  }
});
