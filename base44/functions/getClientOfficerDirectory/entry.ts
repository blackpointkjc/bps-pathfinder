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

    const currentUser = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    if (!currentUser) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const roles = new Set((currentUser.additional_roles || []).map((r: string) => String(r).toLowerCase()));
    const client = [currentUser.role, currentUser.rank, currentUser.user_type, currentUser.account_type, currentUser.portal_type].some(value => String(value || '').trim().toLowerCase() === 'client') || roles.has('client');
    const allowed = currentUser.role === 'admin' || roles.has('full_access') || client;
    if (!allowed) return Response.json({ error: 'Forbidden' }, { status: 403 });

    const input=await req.json().catch(()=>({}));
    const db=base44.asServiceRole.entities;
    const profile=(currentUser.role==='admin'&&input.client_id)?await db.User.get(String(input.client_id)).catch(()=>null):await db.User.get(currentUser.id);
    if(!profile||profile.disabled||profile.termination_date||profile.portal_approved===false||!([profile.role,profile.rank,profile.user_type,profile.account_type,profile.portal_type,...(profile.additional_roles||[])].some(v=>String(v||'').toLowerCase()==='client')))return Response.json({error:'Approved client account required'},{status:403});
    const siteKey=v=>String(v||'').split(' - ')[0].split(':')[0].trim().toLowerCase();
    const locations=await db.Location.list('-updated_date',1000);
    const sites=new Set([...(profile.assigned_locations||[]),...(profile.assigned_sites||[]),profile.assigned_location,...locations.filter(l=>[l.assigned_client_email,l.billing_contact_email].some(v=>v&&String(v).toLowerCase()===String(profile.email).toLowerCase())).map(l=>l.site_name)].filter(Boolean).map(siteKey));
    if(input.action==='post_orders'){
      const orders=await db.PostOrder.list('-updated_date',1000);
      return Response.json({orders:orders.filter(o=>sites.has(siteKey(o.site_name)))});
    }
    if(input.action==='qr_scans'){
      const date=String(input.date||'');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return Response.json({error:'Valid scan date required'},{status:400});
      const scans=[];for(let skip=0;skip<20000;skip+=500){const page=await db.QRScanEvent.filter({scanned_date:date},'-scanned_at',500,skip);scans.push(...page);if(page.length<500)break;}
      return Response.json({scans:scans.filter(s=>sites.has(siteKey(s.property_site))).map(({attached_officer_emails,...s})=>s)});
    }
    if(input.action==='reports'||input.action==='dashboard'){
      const start=String(input.start_date||''),end=String(input.end_date||'');
      if(input.action!=='dashboard'&&(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||start>end))return Response.json({error:'Valid report dates required'},{status:400});
      const types={shift:['ShiftReport','shift_date'],daily_activity:['DailyActivityReport','report_date'],incident:['IncidentReport','incident_date'],trespass:['TrespassingNotice','notice_date'],parking:['ParkingViolation','violation_date'],criminal:['CriminalComplaint','offense_date'],summons:['Summons','offense_date']};
      if(input.action==='dashboard'){delete types.daily_activity;delete types.summons;types.maintenance=['MaintenanceReport','created_date'];types.opendoor=['OpenDoorReport','created_date'];}
      const result={};
      for(const [key,[entity,dateField]] of Object.entries(types)){
        const rows=['maintenance','opendoor'].includes(key)?await db[entity].list('-created_date',1000):await db[entity].filter({status:'approved'},'-created_date',1000);
        result[key]=rows.filter(r=>sites.has(siteKey(r.location))&&(input.action==='dashboard'||(String(r[dateField]||'').slice(0,10)>=start&&String(r[dateField]||'').slice(0,10)<=end))).map(({officer_ip_address,attached_officer_emails,defendant_dob,defendant_address,defendant_zip,mailing_address_po_box,mailing_zip,route_street,...r})=>r);
      }
      return Response.json({reports:result});
    }
    const week=String(input.week_start_date||'');
    const weekEnd=/^\d{4}-\d{2}-\d{2}$/.test(week)?new Date(Date.parse(week+'T00:00:00Z')+6*86400000).toISOString().slice(0,10):'';
    const allSchedules=input.action==='schedule'&&weekEnd?await db.Schedule.filter({shift_date:{$gte:week,$lte:weekEnd}},'shift_date',1000):await db.Schedule.list('-shift_date',1000);
    const schedules=allSchedules.filter(s=>s.archived!==true&&sites.has(siteKey(s.location)));
    const permittedEmails=new Set(schedules.map(s=>String(s.officer_email||'').toLowerCase()).filter(Boolean));
    if(input.action==='schedule'){
      const statuses=/^\d{4}-\d{2}-\d{2}$/.test(week)?await db.ScheduleWeekStatus.filter({week_start_date:week},'-updated_date',1):[];
      const status=statuses[0];
      const end=weekEnd;
      const rows=week?schedules.filter(s=>s.shift_date>=week&&s.shift_date<=end):[];
      const held=new Set((status?.unpublished_officer_emails||[]).map(e=>String(e).toLowerCase()));
      return Response.json({schedules:status?.is_ready?rows.filter(s=>!held.has(String(s.officer_email||'').toLowerCase())):[],weekStatus:status?{week_start_date:week,is_ready:status.is_ready,unpublished_officer_emails:[]}:null});
    }
    const requested = new Set((Array.isArray(input.officerEmails)&&input.officerEmails.length?input.officerEmails:[...permittedEmails]).filter(Boolean).map(v=>String(v).trim().toLowerCase()).filter(v=>permittedEmails.has(v)));
    if(!requested.size)return Response.json({officers:[]});
    const users = await base44.asServiceRole.entities.User.list(undefined, 1000);
    const officers = (users || [])
      .filter((u: any) => {
        const roles = new Set((u.additional_roles || []).map((r: string) => String(r).toLowerCase()));
        const isOfficer = roles.has('officer') || ['colonel','lt colonel','lieutenant colonel','major','captain','lieutenant','first sergeant','sergeant','corporal','senior officer','officer','unarmed officer'].includes(String(u.rank || '').trim().toLowerCase());
        const active = !u.termination_date && u.employment_status !== 'terminated';
        return isOfficer && active && ([u.email,u.work_email,u.pathfinder_email,u.microsoft_email,u.outlook_email,...(Array.isArray(u.email_aliases) ? u.email_aliases : [])].some(value => requested.has(String(value || '').trim().toLowerCase())));
      })
      .map((u: any) => ({ email: u.email, email_aliases: [u.email,u.work_email,u.pathfinder_email,u.microsoft_email,u.outlook_email,...(Array.isArray(u.email_aliases) ? u.email_aliases : [])].filter(Boolean), rank: u.rank || 'Officer', last_name: u.last_name || '', unit_number: u.unit_number || '' }));

    return Response.json({ officers });
  } catch (error) {
    return Response.json({ error: error.message || 'Unable to load officer directory', officers: [] }, { status: 500 });
  }
});