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

const CLIENT_ID = '5cf1a58f-17d1-46d4-a7fd-ff5fcd7624eb';
const TENANT_ID = '07f32330-fc73-4d73-a835-e9c47ba798c7';
const TOKEN_URL = `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/token`;
const GRAPH_ME = 'https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName';
const DEFAULT_SCOPE = [
  'openid','profile','offline_access','User.Read','Mail.ReadWrite','Mail.Send',
  'Mail.ReadWrite.Shared','Mail.Send.Shared','Chat.ReadWrite','Chat.Create',
  'User.ReadBasic.All','ChatMessage.Read','ChatMessage.Send','ChannelMessage.Read.All','ChannelMessage.Send'
].join(' ');

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

async function graphProfile(accessToken: string) {
  const response = await fetch(GRAPH_ME, { headers: { Authorization: `Bearer ${accessToken}` } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.id) throw new Error(payload?.error?.message || 'Microsoft profile verification failed.');
  return payload;
}

async function refresh(refreshToken: string, scope = DEFAULT_SCOPE) {
  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    scope: scope || DEFAULT_SCOPE,
  });
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.access_token) throw new Error(payload?.error_description || payload?.error || 'Microsoft authorization could not be refreshed.');
  return payload;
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

    const caller = await base44.auth.me().then(__portalAppIdentity);
    if (!caller?.id) return json({ error: 'Authentication required.' }, 401);

    const input = await req.json().catch(() => ({}));
    const action = String(input?.action || 'restore');
    const rows = await base44.asServiceRole.entities.MicrosoftOAuthCredential.filter({ user_id: caller.id }, '-updated_date', 5).catch(() => []);
    const current = (rows || []).find((row: any) => row.active !== false)
      || (rows || []).find((row: any) => String(row.last_error || '').includes('AADSTS9002327'))
      || rows?.[0]
      || null;

    if (action === 'disconnect') {
      for (const row of rows || []) {
        if (row.active !== false) await base44.asServiceRole.entities.MicrosoftOAuthCredential.update(row.id, { active: false, last_error: '', last_refreshed_at: new Date().toISOString() });
      }
      return json({ ok: true });
    }

    if (action === 'store') {
      const refreshToken = String(input?.refresh_token || '');
      const accessToken = String(input?.access_token || '');
      if (!refreshToken || !accessToken) return json({ error: 'Microsoft returned an incomplete authorization response.' }, 400);
      const profile = await graphProfile(accessToken);
      const microsoftEmail = String(profile.mail || profile.userPrincipalName || '').trim().toLowerCase();
      if (!microsoftEmail) return json({ error: 'Microsoft account email could not be verified.' }, 400);

      const now = new Date().toISOString();
      const payload = {
        user_id: caller.id,
        pathfinder_email: String(caller.email || '').trim().toLowerCase(),
        microsoft_email: microsoftEmail,
        microsoft_user_id: String(profile.id || ''),
        display_name: String(profile.displayName || ''),
        refresh_token: refreshToken,
        scope: String(input?.scope || DEFAULT_SCOPE),
        active: true,
        connected_at: current?.connected_at || now,
        last_refreshed_at: now,
        last_error: '',
      };
      if (current?.id) await base44.asServiceRole.entities.MicrosoftOAuthCredential.update(current.id, payload);
      else await base44.asServiceRole.entities.MicrosoftOAuthCredential.create(payload);
      for (const duplicate of (rows || []).filter((row: any) => row.id !== current?.id)) {
        if (duplicate.active !== false) await base44.asServiceRole.entities.MicrosoftOAuthCredential.update(duplicate.id, { active: false });
      }
      return json({ ok: true, profile, microsoft_email: microsoftEmail });
    }

    const recoverableSpaRecord = current?.active === false && String(current?.last_error || '').includes('AADSTS9002327');
    if (!current?.refresh_token || (current.active === false && !recoverableSpaRecord)) return json({ connected: false }, 200);

    // Tokens issued to a Microsoft SPA must be redeemed from a browser-origin
    // request. The vault therefore returns the saved refresh credential only to
    // the already-authenticated Pathfinder user who owns this record. The browser
    // immediately redeems it with Microsoft, then sends the rotated credential
    // back through the `store` action. It is never persisted in browser storage.
    return json({
      connected: true,
      refresh_token: String(current.refresh_token),
      scope: String(current.scope || DEFAULT_SCOPE),
      microsoft_email: String(current.microsoft_email || ''),
      microsoft_user_id: String(current.microsoft_user_id || ''),
      display_name: String(current.display_name || ''),
      needs_browser_refresh: true,
    });
  } catch (error) {
    console.error('microsoftOAuthVault error', error);
    return json({ error: error?.message || 'Microsoft credential service failed.' }, 500);
  }
});