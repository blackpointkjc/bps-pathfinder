import {createClientFromRequest} from 'npm:@base44/sdk@0.8.71';
import {dismissInboxBatch} from './inboxActions.ts';
const lower=value=>String(value||'').trim().toLowerCase();
async function sessionCurrent(req,base44,user){
 const token=String(req.headers.get('authorization')||req.headers.get('on-behalf-of')||'').replace(/^Bearer\s+/i,'');
 if(!token)return false;
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(v=>v.toString(16).padStart(2,'0')).join('');
 const sessions=await base44.asServiceRole.entities.PortalAuthSession.filter({token_hash:hash},'-created_date',1);
 const session=sessions[0];
 return !!session&&session.user_id===user.id&&!session.revoked&&Date.parse(session.started_at)>=Date.parse('2026-11-01T22:38:04.000Z')&&Date.now()-Date.parse(session.last_activity_at)<13*60*60*1000;
}
Deno.serve(async req=>{
 try{
  const base44=createClientFromRequest(req);
  const user=await base44.auth.me().catch(()=>null);
  if(!user?.id||!user?.email)return Response.json({error:'Sign in to manage notifications.'},{status:401});
  if(user.disabled||user.termination_date||['suspended','denied','terminated'].includes(lower(user.account_status))||['suspended','terminated'].includes(lower(user.employment_status))||(user.additional_roles||[]).map(lower).includes('visitor')||(user.role!=='admin'&&user.portal_approved!==true))return Response.json({error:'Approved account required.'},{status:403});
  if(!await sessionCurrent(req,base44,user))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
  const input=await req.json().catch(()=>({}));
  if(input.action==='view_cad_calls'){
   const ids=[...new Set((Array.isArray(input.call_ids)?input.call_ids:[]).filter(v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{8,100}$/.test(v)))].slice(0,50);
   if(!ids.length)return Response.json({success:true,ids:[]});
   const rows=await base44.asServiceRole.entities.Notification.filter({recipient_email:lower(user.email),related_id:{$in:ids},is_read:{$ne:true}},'-created_date',200);
   const own=rows.filter(n=>(['call_assignment','call_unassignment'].includes(n.type)||(n.type==='system_issue'&&n.source_name==='Automatic Property Dispatch'))&&n.source_name!=='CAD Welfare'&&(!n.requires_acknowledgment||n.source_name==='Automatic Property Dispatch'));
   const updated=[];
   for(const n of own){await base44.asServiceRole.entities.Notification.update(n.id,{is_read:true});updated.push(n.id);}
   return Response.json({success:true,ids:updated});
  }
  if(!['dismiss_one','dismiss_batch'].includes(input.action))return Response.json({error:'Invalid notification action.'},{status:400});
  // User-scoped SDK enforces existing RLS, and ownership is derived from auth,
  // never from the request body (including when the caller is an administrator).
  const result=await dismissInboxBatch(base44.entities.Notification,lower(user.email),input);
  return Response.json(result,{status:result.status||200});
 }catch(error){
  const status=Number(error?.response?.status||error?.status||0);
  console.warn('Notification inbox dismissal failed',status||'unknown');
  return Response.json({error:status===429?'Notification service is busy. Retry shortly.':'Could not save notification deletion. Please retry.'},{status:status===429?429:500});
 }
});
