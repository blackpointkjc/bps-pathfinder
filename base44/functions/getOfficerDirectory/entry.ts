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

async function listUsers(base44: any) {
  const rows = await base44.asServiceRole.entities.User.list('last_name', 1000);
  return Array.isArray(rows) ? rows : [];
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

    const user = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    if (!user) return Response.json({ error: 'Authentication required', officers: [] }, { status: 401 });

    const users = await listUsers(base44);
    const email = (value: any) => String(value || '').trim().toLowerCase();

    const roleSet = new Set([user.role, ...(user.additional_roles || [])].map((role:any) => String(role || '').toLowerCase()));
    const rankText=(value:any)=>String(value||'').toLowerCase().trim().replace(/[.]/g,'').replace(/\s*\(.*\)\s*$/,'').replace(/\s+/g,' ');
    const supervisor = roleSet.has('supervisor') || user.is_supervisor === true || ['colonel','lt colonel','lieutenant colonel','major','captain','lieutenant','lt','lt col','first sergeant','sergeant','corporal'].includes(rankText(user.rank));
    const allAccess = roleSet.has('admin') || roleSet.has('full_access');
    const senior = ['colonel','lt colonel','lieutenant colonel','major','captain','lieutenant','lt','lt col'].includes(rankText(user.rank));
    const rankChain=['colonel','lt colonel','major','captain','lieutenant','first sergeant','sergeant','corporal','senior officer','officer','unarmed officer'];
    const level=(value:any)=>{const raw=rankText(value);return rankChain.indexOf(raw==='lieutenant colonel'||raw==='lt col'?'lt colonel':raw);};
    const inScope = (person:any) => {
      if (allAccess || !supervisor) return true;
      if(level(user.rank)<0||level(person.rank)<=level(user.rank))return false;
      const text = (value:any) => String(value || '').trim().toLowerCase();
      const assignedPlatoon = text(user.oversight_platoon || user.platoon);
      if ((!assignedPlatoon || assignedPlatoon==='command') || text(person.platoon) !== assignedPlatoon) return false;
      if (!text(user.division) || !text(user.subdivision)) return false;
      if (text(user.division) !== text(person.division) || text(user.subdivision) !== text(person.subdivision)) return false;
      return senior || Boolean(text(user.substation) && text(user.substation) === text(person.substation));
    };

    const officers = (users || [])
      .filter((entry: any) => {
        if (!inScope(entry)) return false;
        if (!entry?.email || entry.termination_date || entry.disabled === true) return false;
        if (['terminated','suspended'].includes(String(entry.employment_status || '').trim().toLowerCase())) return false;
        if (['terminated','suspended','disabled','pending'].includes(String(entry.account_status || '').trim().toLowerCase())) return false;
        const roles = new Set([entry.role, ...(entry.additional_roles || [])].filter(Boolean).map((role: string) => String(role).toLowerCase()));
        return roles.has('officer');
      })
      .map((entry: any) => {
        const workEmail = email(entry.work_email || entry.pathfinder_email || entry.email);
        const pathfinderEmail = email(entry.pathfinder_email || entry.work_email || entry.email);
        const microsoftEmail = email(entry.microsoft_email || entry.outlook_email);
        return ({
        id: entry.id,
        out_of_office:entry.out_of_office === true,
        out_of_office_start:entry.out_of_office_start || '',
        out_of_office_return:entry.out_of_office_return || '',
        email: workEmail || pathfinderEmail,
        work_email: workEmail || pathfinderEmail,
        pathfinder_email: pathfinderEmail || workEmail,
        microsoft_email: microsoftEmail,
        outlook_email: email(entry.outlook_email || entry.microsoft_email),
        email_aliases: [...new Set([email(entry.email), workEmail, pathfinderEmail, microsoftEmail, ...((entry.email_aliases || []).map(email))].filter(Boolean))],
        first_name: entry.first_name || '',
        last_name: entry.last_name || '',
        full_name: entry.full_name || '',
        rank: entry.rank || 'Officer',
        unit_number: entry.unit_number || '',
        badge_number: entry.badge_number || '',
        division: entry.division || '',
        subdivision: entry.subdivision || '',
        substation: entry.substation || '',
        profile_photo_url: entry.profile_photo_url || entry.profile_photo_original_url || '',
        profile_photo_original_url: entry.profile_photo_original_url || '',
        pto_balance_hours: Number(entry.pto_balance_hours || 0),
        pto_year_to_date_accrued: Number(entry.pto_year_to_date_accrued || 0),
        pto_year_to_date_used: Number(entry.pto_year_to_date_used || 0),
        sick_time_balance_hours: Number(entry.sick_time_balance_hours || 0),
        sick_time_year_to_date_used: Number(entry.sick_time_year_to_date_used || 0),
        role: entry.role || '',
        additional_roles: entry.additional_roles || [],
        employment_status: entry.employment_status || '',
        status: entry.status || '',
        assigned_location: entry.assigned_location || '',
        assigned_locations: entry.assigned_locations || [],
        assigned_sites: entry.assigned_sites || [],
      });
      })
      .sort((a: any, b: any) => {
        const rankCompare = String(a.rank).localeCompare(String(b.rank));
        return rankCompare || String(a.last_name).localeCompare(String(b.last_name)) || String(a.first_name).localeCompare(String(b.first_name));
      });

    return Response.json({ success: true, officers, count: officers.length });
  } catch (error) {
    console.error('getOfficerDirectory failed', error);
    return Response.json({ error: error?.message || 'Unable to load officer directory', officers: [] }, { status: 500 });
  }
});
