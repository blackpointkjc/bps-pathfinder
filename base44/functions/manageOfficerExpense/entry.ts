import {createClientFromRequest} from 'npm:@base44/sdk';
import {activeApprovedStaff} from '../../shared/businessRolePolicy.ts';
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


Deno.serve(async req=>{
 try{
 const sdk=createClientFromRequest(req),user=await sdk.auth.me().catch(()=>null);
 if(!activeApprovedStaff(user)||!user.email||!await __portalLoginIsCurrent(req,sdk,user))return Response.json({error:'Active staff session required'},{status:401});
 const {id,data}=await req.json();
 if(!data||typeof data!=='object'||Array.isArray(data)||JSON.stringify(data).length>30000)return Response.json({error:'Invalid expense'},{status:400});
 const allowed=['expense_date','category','amount','description','receipt_url','start_mileage','end_mileage','start_mileage_photo_url','end_mileage_photo_url','linked_call_id','linked_call_number','linked_call_type','linked_call_location'];
 const payload=Object.fromEntries(allowed.filter(key=>Object.hasOwn(data,key)).map(key=>[key,data[key]]));
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(payload.expense_date||''))||!['fuel','equipment','supplies','training','travel','meals','parking','other'].includes(String(payload.category))||!Number.isFinite(Number(payload.amount))||Number(payload.amount)<0||Number(payload.amount)>100000||!String(payload.description||'').trim())return Response.json({error:'Enter a valid date, category, amount and description'},{status:400});
 const table=sdk.asServiceRole.entities.ExpenseReport;
 const safe={...payload,amount:Number(payload.amount),officer_email:user.email,officer_name:[user.first_name,user.last_name].filter(Boolean).join(' '),status:'pending',reviewed_by:'',reviewed_date:null,reviewer_notes:''};
 if(id){
 const existing=await table.get(String(id)).catch(()=>null);
 if(!existing||String(existing.officer_email).toLowerCase()!==String(user.email).toLowerCase()||existing.status!=='rejected')return Response.json({error:'Only your own rejected expenses can be resubmitted'},{status:403});
 return Response.json({record:await table.update(existing.id,safe)});
 }
 return Response.json({record:await table.create(safe)});
 }catch{return Response.json({error:'Could not save expense'},{status:500});}
});
