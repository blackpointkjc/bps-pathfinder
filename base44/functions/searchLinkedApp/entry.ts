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



const LINKED_APP_ID = '69503da793f3e1140bbd4426';
const API_KEY = Deno.env.has('LINKED_APP_API_KEY') ? Deno.env.get('LINKED_APP_API_KEY') : null;
const BASE_URL = `https://app.base44.com/api/apps/${LINKED_APP_ID}/entities`;

async function fetchEntity(entityName, query = '') {
    if (!API_KEY) throw new Error('LINKED_APP_API_KEY is not configured');
    const url = query
        ? `${BASE_URL}/${entityName}?search=${encodeURIComponent(query)}`
        : `${BASE_URL}/${entityName}`;
    const res = await fetch(url, {
        headers: { 'api_key': API_KEY, 'Content-Type': 'application/json' },signal:AbortSignal.timeout(10000),redirect:'error'
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : (data.results || data.items || []);
}

Deno.serve(async (req) => {
    try {
        const base44 = createClientFromRequest(req);
        const user = await base44.auth.me().then(__portalAppIdentity).catch(()=>null);
        if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
        if (!await __portalLoginIsCurrent(req,base44,user)) return Response.json({error:'Session expired. Sign in again.'},{status:401});
        if (!hasLinkedRecordsAccess(user)) return Response.json({error:'CAD records authorization required'},{status:403});

        const body = await req.json().catch(() => ({}));
        const { query = '', entities = ['IncidentReport', 'Vehicle', 'Person'] } = body;
        if(typeof query!=='string'||query.trim().length<2||query.length>150||!Array.isArray(entities)||entities.some(e=>!['IncidentReport','Vehicle','Person'].includes(e)))return Response.json({error:'Enter a valid record search.'},{status:400});

        const [incidentReports, vehicles, persons] = await Promise.all([
            entities.includes('IncidentReport') ? fetchEntity('IncidentReport', query) : [],
            entities.includes('Vehicle') ? fetchEntity('Vehicle', query) : [],
            entities.includes('Person') ? fetchEntity('Person', query) : [],
        ]);

        return Response.json({ incidentReports, vehicles, persons });
    } catch (error) {
        return Response.json({ error: error.message }, { status: 500 });
    }
});