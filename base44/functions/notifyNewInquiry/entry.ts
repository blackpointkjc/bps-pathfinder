import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

const MANAGEMENT = 'management@blackpointkjc.com';
const FROM = 'noreply@blackpointkjc.com';
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char] || char));
const label = (name:string, value:unknown) => `<tr><td style="padding:12px 15px;border-bottom:1px solid #e5e7eb;background:#f6f6f6;color:#52525b;font-weight:bold;width:34%;">${esc(name)}</td><td style="padding:12px 15px;border-bottom:1px solid #e5e7eb;color:#18181b;white-space:pre-wrap;overflow-wrap:anywhere;">${esc(value || 'Not provided')}</td></tr>`;
function htmlFor(inquiry:any) {
  const rows = [
    ['Full name', inquiry.name],
    ['Email', inquiry.email],
    ['Phone', inquiry.phone],
    ['Company / property', inquiry.company],
    ['Security service', inquiry.service_interest],
    ['Event / coverage dates', Array.isArray(inquiry.event_dates) && inquiry.event_dates.length ? inquiry.event_dates.join(', ') : 'Ongoing / not specified'],
    ['SMS consent', inquiry.sms_consent === true ? 'Yes' : inquiry.sms_consent === false ? 'No' : 'No preference recorded'],
    ['Message', inquiry.message],
    ['Inquiry reference', inquiry.id],
    ['Received', inquiry.created_date || new Date().toISOString()]
  ];
  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#f3f4f6;padding:28px 10px;font-family:Arial,Helvetica,sans-serif;"><div style="max-width:680px;margin:auto;background:#fff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden"><div style="background:#0a0a0a;padding:30px;color:#f5cf78;border-bottom:5px solid #d6a441;"><div style="font-size:12px;font-weight:bold;letter-spacing:3px;text-transform:uppercase;">BLACKPOINT · KJC SECURITY SOLUTIONS</div><h1 style="margin:12px 0 0;font-size:27px;color:white;">New Security Inquiry</h1><p style="margin:9px 0 0;color:#e7d3a0;font-size:14px;">Website contact request · Management notification</p></div><table role="presentation" style="border-collapse:collapse;width:100%;font-size:14px">${rows.map(([name,value])=>label(String(name),value)).join('')}</table><div style="padding:22px 30px;background:#111;color:#f1f1f1;font-size:13px;line-height:1.7">Please review this inquiry in the BlackPoint administration panel and respond to the contact details above.<br><span style="color:#d6a441;">Automated transactional message — do not reply.</span></div></div></body></html>`;
}
async function deliver(base44:any, subject:string, html:string) {
  // Direct Microsoft Graph uses the existing company Outlook OAuth connection,
  // not the Base44 Core.SendEmail integration. Send-as permission for noreply
  // must exist in the Microsoft tenant or Graph will reject the request.
  const { accessToken } = await base44.asServiceRole.connectors.getConnection('outlook');
  if (!accessToken) throw new Error('Outlook connector has no access token');
  const post = (useRequestedSender:boolean) => fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
    method:'POST',headers:{Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json'},
    body:JSON.stringify({message:{
      subject,body:{contentType:'HTML',content:html},
      ...(useRequestedSender ? {from:{emailAddress:{address:FROM}}} : {}),
      toRecipients:[{emailAddress:{address:MANAGEMENT}}]
    },saveToSentItems:true})
  });
  let response = await post(true);
  if (response.ok) return 'microsoft_graph_noreply';
  const graphError = await response.text();
  // A delegated Mail.Send connection cannot send from an unrelated mailbox
  // without Microsoft "Send As" permissions. Try the verified connected mailbox
  // as a fallback instead of silently dropping the contact inquiry.
  if (response.status === 403 && /sendas|sender|permission|accessdenied|erroraccessdenied/i.test(graphError)) {
    response = await post(false);
    if (response.ok) return 'microsoft_graph_connected_sender';
    throw new Error(`Microsoft Graph fallback HTTP ${response.status}: ${(await response.text()).slice(0,250)}`);
  }
  throw new Error(`Microsoft Graph HTTP ${response.status}: ${graphError.slice(0,250)}`);
}
Deno.serve(async (req) => {
  if (req.method !== 'POST') return Response.json({error:'POST required'}, {status:405});
  const base44 = createClientFromRequest(req);
  const actor=await base44.auth.me().catch(()=>null);
  if(!actor||actor.role!=='admin'||actor.disabled||actor.termination_date||actor.portal_approved===false)return Response.json({error:'Active administrator required'}, {status:403});
  const token=String(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
  if(!token)return Response.json({error:'Current administrator session required'},{status:401});
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(v=>v.toString(16).padStart(2,'0')).join('');
  const [session]=await base44.asServiceRole.entities.PortalAuthSession.filter({token_hash:hash},'-created_date',1).catch(()=>[]);
  if(!session||session.user_id!==actor.id||session.revoked||Date.now()-Date.parse(session.last_activity_at)>=13*60*60*1000)return Response.json({error:'Current administrator session required'},{status:401});
  const data = await req.json().catch(()=>({}));
  if (data.test === true) {
    const admin = await base44.auth.me().catch(()=>null);
    if (admin?.role !== 'admin') return Response.json({error:'Admin required for email test'}, {status:403});
    try {
      const provider = await deliver(base44,'[TEST] BlackPoint Management Inquiry Notification',
        htmlFor({name:'BlackPoint email delivery test',email:'noreply@blackpointkjc.com',phone:'Test notification',company:'BlackPoint KJC',service_interest:'System verification',event_dates:[],sms_consent:false,message:'This branded HTML test confirms management notification delivery via '+'Microsoft Graph'+'.',id:'TEST',created_date:new Date().toISOString()}));
      return Response.json({success:true,provider,message:'Test email accepted by provider'});
    } catch(error:any) {
      return Response.json({success:false,error:String(error?.message||error)}, {status:502});
    }
  }
  const inquiryId = String(data.inquiryId || '');
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(inquiryId)) return Response.json({error:'Valid saved inquiry ID required'}, {status:400});
  const inquiry = await base44.asServiceRole.entities.ContactInquiry.get(inquiryId).catch(()=>null);
  if (!inquiry?.id) return Response.json({error:'Inquiry not found'}, {status:404});
  if (inquiry.notification_status === 'sent'||inquiry.notification_status==='sending') return Response.json({success:true,already_sent:true});
  const subject = `New BlackPoint Security Inquiry: ${String(inquiry.name||'Contact').slice(0,100)}`;
  try {
    const claim=await base44.asServiceRole.entities.ContactInquiry.updateMany({id:inquiry.id,notification_status:{$in:['pending','failed']}},{$set:{notification_status:'sending'}});
    if(!Number(claim?.updated_count||claim?.updated||claim?.modified_count||0))return Response.json({success:true,already_claimed:true});
    const provider = await deliver(base44,subject,htmlFor(inquiry));
    await base44.asServiceRole.entities.ContactInquiry.update(inquiry.id,{notification_status:'sent',notification_sent_at:new Date().toISOString(),notification_error:'',notification_provider:provider});
    return Response.json({success:true,provider,message:'Notification accepted by provider'});
  } catch(error:any) {
    const message = String(error?.message||error).slice(0,250);
    await base44.asServiceRole.entities.ContactInquiry.update(inquiry.id,{notification_status:'failed',notification_error:message}).catch(()=>{});
    console.error('Inquiry management notification failed',inquiry.id,message);
    return Response.json({success:false,error:message},{status:502});
  }
});