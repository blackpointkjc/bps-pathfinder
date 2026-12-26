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

    const roles = new Set((user.additional_roles || []).map((role: string) => String(role).toLowerCase()));
    const isAdminPreview = user.role === 'admin' || roles.has('full_access');
    const isClient = roles.has('client') || String(user.user_type || '').toLowerCase() === 'client';
    if (!isClient && !isAdminPreview) return Response.json({ error: 'Client access required' }, { status: 403 });

    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    let target: any = user;

    // Admin/full-access preview can request a specific client account.
    if (isAdminPreview && body.client_id) {
      const preview = await base44.asServiceRole.entities.User.get(String(body.client_id));
      if (!preview) return Response.json({ error: 'Client not found' }, { status: 404 });
      target = preview;
    }

    const assigned = new Set([
      ...(Array.isArray(target.assigned_locations) ? target.assigned_locations : []),
      ...(Array.isArray(target.assigned_sites) ? target.assigned_sites : []),
      ...(target.assigned_location ? [target.assigned_location] : []),
    ].map((value: any) => String(value || '').trim()).filter(Boolean));

    const [entries, locations, invoices, users, schedules] = await Promise.all([
      base44.asServiceRole.entities.TimeEntry.list('-clock_in', 5000),
      base44.asServiceRole.entities.Location.list('site_name', 1000),
      base44.asServiceRole.entities.Invoice.list('-created_date', 1000),
      base44.asServiceRole.entities.User.list(),
      base44.asServiceRole.entities.Schedule.list('-shift_date', 5000),
    ]);

    const siteOf = (value: any) => String(value || '').split(/\s*(?::|\s-\s)\s*/)[0].trim();
    const clientEmail = String(target.email || '').toLowerCase();
    const targetId = String(target.id || '');
    const contactSites=(locations||[]).filter((site:any)=>String(site.billing_contact_email||'').trim().toLowerCase()===clientEmail||String(site.assigned_client_email||'').trim().toLowerCase()===clientEmail).map((site:any)=>siteOf(site.site_name));
    const initialAssignedSites = new Set([...assigned,...contactSites].map(siteOf).filter(Boolean));
    const visibleInvoicesRaw = (invoices || []).filter((invoice: any) => {
      if(['void','cancelled','draft'].includes(String(invoice.status || '').toLowerCase())) return false;
      const invoiceEmail = String(invoice.client_email || '').toLowerCase();
      const invoiceClientId = String(invoice.client_id || invoice.client_user_id || '');
      const invoiceSite = siteOf(invoice.site_name || invoice.location);
      return (clientEmail && invoiceEmail === clientEmail)
        || (targetId && invoiceClientId === targetId)
        || (invoiceSite && initialAssignedSites.has(invoiceSite));
    });
    // Hide duplicates created by earlier billing jobs. Retain the original
    // records for audit; never present a second payable invoice for the same
    // property and service period in the client's portal.
    const uniqueInvoices=new Map<string,any>();
    const rank=(record:any)=>String(record.status||'').toLowerCase()==='paid'?4:['sent','pending','partial','overdue'].includes(String(record.status||'').toLowerCase())?3:1;
    for(const invoice of visibleInvoicesRaw){
      const key=`${siteOf(invoice.site_name || invoice.location)}|${invoice.period_start}|${invoice.period_end}`;
      const prior=uniqueInvoices.get(key);
      if(!prior||rank(invoice)>rank(prior)||(rank(invoice)===rank(prior)&&String(invoice.created_date||'')<String(prior.created_date||''))) uniqueInvoices.set(key,invoice);
    }
    const visibleInvoices=[...uniqueInvoices.values()];
    // Keep inactive and previously assigned locations visible when they have client ownership,
    // invoice history, or time-entry history. Inactivation stops future scheduling; it must not
    // erase historical billing or the configured rate from the client portal.
    const assignedSites = new Set([
      ...[...assigned].map(siteOf),
      ...(locations || [])
        .filter((location: any) => [location.assigned_client_email, location.billing_contact_email].some((email:any)=>String(email||'').toLowerCase()===clientEmail))
        .map((location: any) => siteOf(location.site_name)),
      ...visibleInvoices.map((invoice: any) => siteOf(invoice.site_name)),
    ].filter(Boolean));
    const visibleEntries = (entries || []).filter((entry: any) => assignedSites.has(siteOf(entry.location)));
    const entrySites = new Set(visibleEntries.map((entry: any) => siteOf(entry.location)));
    const visibleLocations = (locations || []).filter((location: any) =>
      assignedSites.has(siteOf(location.site_name)) || entrySites.has(siteOf(location.site_name))
    );
    const officerEmails = new Set(visibleEntries.map((entry: any) => String(entry.officer_email || '').toLowerCase()).filter(Boolean));
    const officers = (users || [])
      .filter((entry: any) => officerEmails.has(String(entry.email || '').toLowerCase()))
      .map((entry: any) => ({
        id: entry.id,
        email: entry.email,
        first_name: entry.first_name || '',
        last_name: entry.last_name || '',
        full_name: entry.full_name || '',
        rank: entry.rank || '',
        unit_number: entry.unit_number || '',
      }));

    return Response.json({
      success: true,
      assigned_locations: [...assignedSites],
      time_entries: visibleEntries,
      locations: visibleLocations,
      officers,
      invoices: visibleInvoices,
      schedules: (schedules || []).filter((shift: any) => assignedSites.has(siteOf(shift.location))),
    });
  } catch (error:any) {
    console.error('getClientBillingData failed', error);
    return Response.json({ error: error?.message || 'Unable to load client billing data' }, { status: 500 });
  }
});
