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

        const reportData = await req.json().catch(()=>({}));
        if(!reportData||typeof reportData!=='object'||typeof reportData.incident_type!=='string'||!reportData.incident_type.trim()||typeof reportData.location!=='string'||!reportData.location.trim())return Response.json({error:'Incident type and location required'},{status:400});
        if(JSON.stringify(reportData).length>100000)return Response.json({error:'Report is too large'},{status:400});
        for(const field of ['victims','witnesses','suspects','suspect_vehicles'])if(reportData[field]!==undefined&&(!Array.isArray(reportData[field])||reportData[field].length>30||reportData[field].some(p=>!p||typeof p!=='object')))return Response.json({error:'Invalid report participants'},{status:400});
        const permitted=['report_number','call_number','incident_date','incident_time','location','incident_type','description','severity','action_taken','police_notified','ems_notified','fire_notified','subject_trespassed','linked_call'];
        const details=Object.fromEntries(permitted.filter(key=>Object.hasOwn(reportData,key)).map(key=>[key,reportData[key]]));

        // Format array data as strings for linked app
        const formatPersonArray = (people) => {
            return people.map(p => {
                const parts = [p.name];
                if (p.dob) parts.push(`DOB: ${p.dob}`);
                if (p.dl_number) parts.push(`DL: ${p.dl_number}`);
                if (p.dl_state) parts.push(p.dl_state);
                if (p.ssn) parts.push(`SSN: ${p.ssn}`);
                return parts.filter(Boolean).join(' | ');
            }).join('\n');
        };

        const formatVehicleArray = (vehicles) => {
            return vehicles.map(v => {
                const parts = [];
                if (v.year || v.make || v.model) {
                    parts.push([v.year, v.make, v.model].filter(Boolean).join(' '));
                }
                if (v.color) parts.push(v.color);
                if (v.plate) parts.push(`Plate: ${v.plate}`);
                if (v.state) parts.push(v.state);
                return parts.filter(Boolean).join(' | ');
            }).join('\n');
        };

        const formattedData = {
            ...details,
            reporting_officer: [user.rank,user.first_name,user.last_name].filter(Boolean).join(" ")||user.email,
            badge_number: String(user.badge_number||""),
            submitted_by: user.email, status:"Pending Review",report_type:"IncidentReport",
            victims: formatPersonArray(reportData.victims || []),
            witnesses: formatPersonArray(reportData.witnesses || []),
            suspects: formatPersonArray(reportData.suspects || []),
            suspect_vehicles: formatVehicleArray(reportData.suspect_vehicles || [])
        };

        // Send complete report to linked app
        const res = await fetch(BRIDGE_URL, {
            method: 'POST',signal:AbortSignal.timeout(10000),redirect:'error',
            headers: { 
                'Content-Type': 'application/json',
                'x-api-key': apiKey
            },
            body: JSON.stringify({ 
                action: 'create',
                entity: 'IncidentReport',
                data: formattedData
            })
        });

        const result = await res.json();
        if (!res.ok) throw new Error(result.error || 'Failed to send report to linked app');

        return Response.json({ success: true, result });
    } catch (error) {
        console.error('Error sending report:', error);
        return Response.json({ error: error.message }, { status: 500 });
    }
});