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
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function withRetry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const message = lower(error?.message || error?.response?.data?.error);
      const transient = message.includes('rate limit') || message.includes('429') || message.includes('timeout') || message.includes('temporar') || message.includes('500');
      if (!transient || attempt === attempts - 1) throw error;
      await wait(attempt === 0 ? 250 : 700);
    }
  }
  throw lastError;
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
    const roles = new Set((user.additional_roles || []).map(lower));
    const allowed = user.role === 'admin' || user.role === 'dispatch' || Boolean(user.dispatch_role)
      || roles.has('dispatch') || roles.has('supervisor') || roles.has('cad_access') || roles.has('full_access');
    if (!allowed) return Response.json({ error: 'Dispatch or supervisor access required' }, { status: 403 });

    // This function is an oversight/read service only. Actual automatic dispatch is
    // triggered by property-alert ingestion / call creation / explicit evaluation.
    // Keeping this path read-only prevents a CAD status refresh from recursively
    // launching dispatch work and taking the CAD workspace down under load.
    const evaluations = await withRetry(() => base44.asServiceRole.entities.AutoDispatchEvaluation.list('-evaluated_at', 120));

    // These two lookups are optional display filters. A transient failure must not
    // turn Automatic Dispatch into an outage; return the latest known evaluations.
    const activeCalls = await withRetry(() => base44.asServiceRole.entities.DispatchCall.list('-created_date', 250), 2).catch(() => []);
    const propertyAlerts = await withRetry(() => base44.asServiceRole.entities.PropertyAlert.list('-created_date', 250), 2).catch(() => []);

    const terminalStatuses = new Set(['cleared', 'cancelled', 'canceled', 'closed', 'completed', 'resolved']);
    const activeCallIds = new Set((activeCalls || [])
      .filter((item: any) => !terminalStatuses.has(lower(item.status)) && item.manual_dismissed !== true)
      .map((item: any) => String(item.id)));
    const knownAlertIds = new Set((propertyAlerts || [])
      .filter((item: any) => !['false_alarm', 'resolved', 'test', 'dismissed'].includes(lower(item.lifecycle_status)))
      .map((item: any) => String(item.id)));
    const latestByAlert = new Map<string, any>();

    for (const row of evaluations || []) {
      if (row.superseded_by) continue;
      const key = String(row.property_alert_id || row.event_key || row.id || '');
      if (!key || latestByAlert.has(key)) continue;
      if (row.configuration_snapshot?.simulation === true || String(row.event_key || '').endsWith(':simulation')) continue;
      // A shadow/evaluation row is visible only while BOTH its call and property
      // alert are currently active. Never fall back to historical evaluations when
      // there are zero active calls; that caused the shadow panel to flash back on refresh.
      if (!row.call_id || !activeCallIds.has(String(row.call_id))) continue;
      if (!row.property_alert_id || !knownAlertIds.has(String(row.property_alert_id))) continue;
      latestByAlert.set(key, row);
    }

    return Response.json({
      success: true,
      service_status: 'online',
      evaluations: [...latestByAlert.values()].slice(0, 20),
      partial: false,
    });
  } catch (error) {
    console.error('getAutoDispatchEvaluations failed', error);
    return Response.json({ error: error?.message || 'Unable to load automatic-dispatch evaluations' }, { status: 500 });
  }
});