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
