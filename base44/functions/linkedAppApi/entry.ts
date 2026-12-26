import {hasLinkedRecordsAccess,hasLinkedRecordsManagement} from '../../shared/businessRolePolicy.ts';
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



const BRIDGE_URL = 'https://bpsc.base44.app/api/functions/linkedAppBridge';

Deno.serve(async (req) => {
    try {
        const base44 = createClientFromRequest(req);
        const user = await base44.auth.me().then(__portalAppIdentity).catch(()=>null);
        if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
        if (!await __portalLoginIsCurrent(req,base44,user)) return Response.json({error:'Session expired. Sign in again.'},{status:401});
        if (!hasLinkedRecordsAccess(user)) return Response.json({error:'CAD records authorization required'},{status:403});

        const apiKey = Deno.env.has('LINKED_APP_API_KEY') ? Deno.env.get('LINKED_APP_API_KEY') : null;
        if (!apiKey) return Response.json({ error: 'LINKED_APP_API_KEY is not configured' }, { status: 503 });

        const body = await req.json().catch(() => ({}));
        const { action, entity, entityId, data, query } = body;
        if(action==='search'&&(typeof query!=='string'||query.trim().length<2||query.length>150))return Response.json({error:'Enter a valid record search.'},{status:400});
        if(['create','update'].includes(action)&&!['IncidentReport','Vehicle','Person'].includes(entity))return Response.json({error:'Unsupported linked record type'},{status:400});

        if (action === 'search') {
            const res = await fetch(BRIDGE_URL, {
                method: 'POST',signal:AbortSignal.timeout(10000),redirect:'error',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey
                },
                body: JSON.stringify({ action: 'search', query: query || '' })
            });
            const result = await res.json();
            if (!res.ok) throw new Error(result.error || 'Bridge search failed');
            return Response.json(result);
        }

        if (action === 'update') {
            if (!hasLinkedRecordsManagement(user)) return Response.json({ error: 'Forbidden' }, { status: 403 });
            if (!entity || !entityId || !data) return Response.json({ error: 'Missing entity, entityId, or data' }, { status: 400 });
            const res = await fetch(BRIDGE_URL, {
                method: 'POST',signal:AbortSignal.timeout(10000),redirect:'error',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey
                },
                body: JSON.stringify({ action: 'update', entity, entityId, data })
            });
            const result = await res.json();
            if (!res.ok) throw new Error(result.error || 'Bridge update failed');
            return Response.json({ success: true, result });
        }

        if (action === 'create') {
            if (!hasLinkedRecordsManagement(user)) return Response.json({ error: 'Forbidden' }, { status: 403 });
            if (!entity || !data) return Response.json({ error: 'Missing entity or data' }, { status: 400 });
            const res = await fetch(BRIDGE_URL, {
                method: 'POST',signal:AbortSignal.timeout(10000),redirect:'error',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey
                },
                body: JSON.stringify({ action: 'create', entity, data })
            });
            const resultText = await res.text();
            
            let result;
            try { result = JSON.parse(resultText); } catch { result = { raw: resultText }; }
            if (!res.ok) throw new Error(result.error || resultText || 'Bridge create failed');
            return Response.json({ success: true, result });
        }

        return Response.json({ error: 'Unknown action. Use: search, update, create' }, { status: 400 });
    } catch (error) {
        return Response.json({ error: error.message }, { status: 500 });
    }
});