import { hasAccountingAccess } from '../../shared/businessRolePolicy.ts';
import {isScheduledPlatformJob} from './scheduledPlatformJob.ts';
import {sendCompanyEmail} from '../../shared/companyGraph.ts';
import {lateFeePlan, noticeDue, money} from '../../shared/mailDeliveryPolicy.ts';
const MANAGEMENT_MAILBOX = 'management@blackpointkjc.com';
const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import {createClientFromRequest} from 'npm:@base44/sdk';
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
const yes=(v:any)=>['sent','pending','partial','overdue'].includes(String(v||'').toLowerCase());
const emailOk=(v:any)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v||''));
Deno.serve(async req=>{
  try{
    const base44=createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const job=await req.clone().json().catch(()=>({}));
    const rawJobUser=await base44.auth.me().catch(()=>null);
    const scheduledJob=isScheduledPlatformJob(rawJobUser,job)&&(!job.action||job.action==='scheduled');
    if(job.scheduled===true&&!scheduledJob)return Response.json({error:'Unauthorized scheduled operation'},{status:403});
    if(scheduledJob&&job.dry_run===true)return Response.json({success:true,dry_run:true,job:'applyInvoiceLateFees'});
    const __portalCaller=scheduledJob?rawJobUser:__portalAppIdentity(rawJobUser);
    if(!scheduledJob&&__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const requestingUser = await base44.auth.me().then(__portalAppIdentity).catch(() => null);
    if(!scheduledJob&&!hasAccountingAccess(requestingUser)) return Response.json({error:'Accounting access required'},{status:403});
    const body=req.method==='POST'?await req.json().catch(()=>({})):{};
    const manual=['run_now','preview'].includes(String(body.action||''));
    if(manual){const user=await base44.auth.me().then(__portalAppIdentity).catch(()=>null);const roles=new Set((user?.additional_roles||[]).map((v:string)=>v.toLowerCase()));if(!user||!hasAccountingAccess(user))return Response.json({error:'Accounting access required'},{status:403});}
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
    const value=(key:string)=>parts.find(x=>x.type===key)?.value||'';
    const today=`${value('year')}-${value('month')}-${value('day')}`;
    if(!manual&&Number(value('hour'))!==8)return Response.json({success:true,skipped:true,reason:'Invoice overdue processing runs at 8 AM Eastern'});
    const invoices=await base44.asServiceRole.entities.Invoice.list('-due_date',3000);
    // Report the real reasons no 10% assessment occurs. An unsent draft has
    // not been delivered, and a future due date is not legally past due.
    const summary={total:(invoices||[]).length,drafts:0,future_due:0,not_provider_accepted:0,under_review:0,already_paid:0,eligible:0,future_dated_overdue:0};
    for(const row of invoices||[]){
      const state=String(row.status||'').toLowerCase();
      if(state==='draft'){summary.drafts++;continue;}
      if(!yes(state))continue;
      if(row.due_date>=today){summary.future_due++;if(state==='overdue')summary.future_dated_overdue++;continue;}
      if(row.billing_review_required===true){summary.under_review++;continue;}
      if(String(row.delivery_status||'').toLowerCase()!=='accepted'){summary.not_provider_accepted++;continue;}
      if(Number(row.amount_paid||0)>=Number(row.total_amount||0)){summary.already_paid++;continue;}
      summary.eligible++;
    }
    if(body.action==='preview'){
      const actor=await base44.auth.me().then(__portalAppIdentity).catch(()=>null);
      const roles=new Set((actor?.additional_roles||[]).map((v:string)=>v.toLowerCase()));
      if(!actor||!hasAccountingAccess(actor))return Response.json({error:'Accounting access required'},{status:403});
      return Response.json({success:true,as_of:today,summary});
    }
    const locations=await base44.asServiceRole.entities.Location.list('site_name',1000);
    let overdue=0,assessed=0,notified=0,failed=0,held=0;
    const results:any[]=[];
    // Persist why a notice could not be delivered. The function log API is not
    // readable, so the audit record is the only durable evidence of the cause.
    const recordNoticeFailure=async(invoice:any,error:any)=>{
      const message=String(error?.message||error).slice(0,400),code=String(error?.code||'graph_error');
      await base44.asServiceRole.entities.AuditLog.create({entity_type:'Invoice',entity_id:invoice.id,action:'update',actor_id:'system',actor_name:'Overdue invoice scheduler',field_changed:'late_notice_status',after_value:JSON.stringify({status:'failed',code,error:message,invoice_number:invoice.invoice_number}),timestamp:new Date().toISOString(),description:'Late notice not delivered: '+message}).catch(()=>null);
      return message;
    };
    for(const original of invoices||[]){
      // One 10% assessment per invoice: an invoice that already carries a late
      // fee keeps that exact fee, so a retry can never charge a second one.
      const decision=lateFeePlan(original,today);
      if(!decision.apply||!decision.plan)continue;
      const {base,fee,total,assessNewFee}=decision.plan;
      const now=new Date().toISOString();
      try{
        await base44.asServiceRole.entities.Invoice.update(original.id,{
          status:'overdue',base_amount:base,total_amount:total,late_fee_amount:fee,late_fee_rate:0.10,
          late_fee_applied_at:original.late_fee_applied_at||now,
        });
        overdue++;if(assessNewFee)assessed++;
      }catch(error:any){failed++;results.push({invoice:original.invoice_number,error:error?.message||'Unable to update'});continue;}
      // Only one notice per invoice fee. Retry a failed notification next run.
      if(!noticeDue(original))continue;
      const site=locations.find((row:any)=>String(row.site_name||'').trim()===String(original.site_name||'').trim());
      const recipient=String(site?.billing_contact_email||'').trim().toLowerCase();
      if(!emailOk(recipient)) {held++;results.push({invoice:original.invoice_number,site:original.site_name,error:'Late fee posted, but notice held: verified client billing contact required'});continue;}
      const target=recipient;
      try{
        await sendCompanyEmail({to:target,html:true,from:MANAGEMENT_MAILBOX,
          subject:`Black Point invoice ${original.invoice_number} — Overdue, 10% late fee assessed`,
          body:`<div style="font:15px Arial,sans-serif"><h2>Black Point Security — Overdue Invoice</h2><p>Invoice #${String(original.invoice_number||'').replace(/[<>]/g,'')} for ${String(original.site_name||'').replace(/[<>]/g,'')} was due ${original.due_date}.</p><p>Service charges: $${base.toFixed(2)}<br/>One-time late fee (10%): $${fee.toFixed(2)}<br/><b>Updated invoice total: $${total.toFixed(2)}</b><br/>Payments received: $${money(original.amount_paid).toFixed(2)}<br/><b>Outstanding: $${money(total-Number(original.amount_paid||0)).toFixed(2)}</b></p><p>Sign in to your Black Point client portal to view the updated invoice.</p></div>`});
        await base44.asServiceRole.entities.Invoice.update(original.id,{late_notice_status:'accepted',late_notice_sent_at:now});notified++;
      }catch(error:any){
        const message=await recordNoticeFailure(original,error);
        await base44.asServiceRole.entities.Invoice.update(original.id,{late_notice_status:'failed'}).catch(()=>null);
        failed++;results.push({invoice:original.invoice_number,error:'Late notice email failed: '+message});
      }
    }
    // Never report a run as successful when a notice or update failed: the 503
    // status is what makes the failure visible in the workflow history.
    return Response.json({success:failed===0,overdue,fees_assessed:assessed,emails_accepted:notified,failed,notices_held:held,notice_failed:failed,summary,...(!scheduledJob?{results}:{}),as_of:new Date().toISOString()},{status:failed?503:200});
  }catch(error:any){return Response.json({error:error?.message||'Overdue invoice job failed'},{status:500});}
});