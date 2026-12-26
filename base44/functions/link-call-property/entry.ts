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
Deno.serve(async req=>{
 try{
 const client=createClientFromRequest(req),me=await client.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
 const __portalCaller=await client.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,client,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
 // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await client.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
 if((!__portalCaller&&!__portalService)||(__portalCaller&&((__portalCaller.additional_roles||[]).includes('visitor')||__portalCaller.disabled||__portalCaller.termination_date||String(__portalCaller.employment_status||'').toLowerCase()==='terminated'||(!__portalCaller.is_service&&__portalCaller.role!=='admin'&&!(__portalCaller.additional_roles||[]).length&&!['investigator','reviewer'].includes(__portalCaller.ps_role)))))return Response.json({error:'Approved portal access required'},{status:403});
 client.auth.me=async()=>__portalCaller;

 if(!me)return Response.json({error:'Unauthorized'},{status:401});
 const roles=new Set((me.additional_roles||[]).map((r:string)=>r.toLowerCase()));
 if(me.role!=='admin'&&me.role!=='dispatch'&&me.dispatch_role!==true&&!['full_access','dispatch','dispatcher','supervisor'].some(r=>roles.has(r)))return Response.json({error:'Dispatch or command access required'},{status:403});
 const {call_id,archive_id,property_alert_id,property_id,notes=''}=await req.json();
 if((!call_id&&!archive_id&&!property_alert_id)||!property_id)return Response.json({error:'Select a call and property'},{status:400});
 const db=client.asServiceRole.entities;
 const call=call_id?await db.DispatchCall.get(call_id).catch(()=>null):null;
 const archived=!call?(archive_id?await db.CallHistory.get(archive_id).catch(()=>null):(await db.CallHistory.filter({original_call_id:call_id},'-archived_date',1))[0]):null;
 const alert=!call&&!archived&&property_alert_id?await db.PropertyAlert.get(property_alert_id).catch(()=>null):null;
 const row=call||archived||(alert?{id:alert.callId||alert.id,original_call_id:alert.callId||'',call_id:alert.cadNumber||'',incident:alert.callIncident||'',location:alert.callLocation||'',time_received:alert.callTime||alert.created_date,status:alert.callStatus||'Closed'}:null);
 if(!row)return Response.json({error:'Call record not found'},{status:404});
 const property=await db.Location.get(property_id).catch(()=>null);
 if(!property)return Response.json({error:'Property not found'},{status:404});
 const identity=String(row.original_call_id||row.id);
 const existing=await db.PropertyCallLink.filter({call_id:identity,property_id},'-created_date',1);
 if(existing.length)return Response.json({success:true,duplicate:true,link:existing[0]});
 const valid=(value:any)=>{const text=String(value||'').trim();return !!text&&!/^[a-f0-9]{24}$/i.test(text)&&/^(?:BPS-\d{6}-\d{1,8}|CAD[- ]|[A-Z]{0,6}[- ]?\d{3,})/i.test(text);};
 let number=[row.agency_cad_number,row.bps_reference,row.call_id].find(valid);
 if(!number){
  const response=await client.asServiceRole.functions.invoke('ensure-cad-references',{records:[{entity:call?'DispatchCall':archived?'CallHistory':'PropertyAlert',id:call?.id||archived?.id||alert?.id}]});
  const data=response?.data||response||{};number=data.mappings?.[0]?.reference;
  if(!number)throw new Error(data.error||'The CAD reference could not be saved. Retry linking this call.');
 }
 const link=await db.PropertyCallLink.create({call_id:identity,archive_id:archived?.id||'',call_number:number,property_id,property_name:property.site_name||property.name||property.address||'Property',incident:row.incident||'',location:row.location||'',time_received:row.time_received||row.created_date,status:row.status||'',linked_by:me.email,linked_at:new Date().toISOString(),notes:String(notes).slice(0,1000)});
 return Response.json({success:true,link});
 }catch(error:any){return Response.json({error:error.message||'Property link failed'},{status:500});}
});
