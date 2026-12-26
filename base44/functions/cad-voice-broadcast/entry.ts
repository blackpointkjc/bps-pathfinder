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

const lower = value => String(value || '').trim().toLowerCase();
const openShift = row => row.clock_in && !row.clock_out && row.archived !== true;
const activeOfficer = user => {
  const roles = new Set([user.role, ...(user.additional_roles || [])].map(lower));
  const type = lower(user.user_type || user.account_type || user.portal_type);
  const officerRoles = ['officer','supervisor','cad_access'];
  const officerRanks = ['officer','unarmed officer','senior officer','corporal','sergeant','first sergeant','lieutenant','captain','major','lt colonel','lieutenant colonel','colonel','supervisor'];
  return (officerRoles.some(role => roles.has(role)) || officerRanks.includes(lower(user.rank)))
    && !user.termination_date && !['pending','disabled','inactive','suspended'].includes(lower(user.account_status))
    && !['client','student','pending'].includes(type)
    && !['client','student','pending'].some(role => roles.has(role));
};
async function allRows(entity, query, sort = 'created_date') {
  const rows = [];
  for (let skip = 0; ; skip += 500) {
    const page = await entity.filter(query, sort, 500, skip);
    rows.push(...page);
    if (page.length < 500) return rows;
  }
}
Deno.serve(async req => {
  try {
    const api = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await api.auth.me().then(__portalAppIdentity).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,api,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await api.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    api.auth.me = async () => __portalCaller;

    const user = await api.auth.me().then(__portalAppIdentity);
    if (!user?.email) return Response.json({error:'Authentication required'}, {status:401});
    const body = await req.json().catch(() => ({}));
    const db = api.asServiceRole.entities;
    if (body.action === 'send') {
      if (user.role !== 'admin') return Response.json({error:'Administrator access required'}, {status:403});
      const message = String(body.message || '').trim();
      const requestKey = String(body.request_key || '');
      if (!message || message.length > 1200 || !/^[a-zA-Z0-9-]{16,100}$/.test(requestKey))
        return Response.json({error:'A message of 1–1200 characters and request ID are required'}, {status:400});
      const key = user.id + ':' + requestKey;
      const previous = await db.CadVoiceBroadcast.filter({request_key:key}, 'created_date', 1);
      if (previous.length) return Response.json({success:true, broadcast:previous[0], recipients:previous[0].recipient_emails.length});
      // Avoid an expensive OR query across historical payroll rows on every
      // broadcast. Limit to recent clock-ins and verify open shifts in code.
      const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
      const shifts = (await db.TimeEntry.filter({clock_in: {$gte: cutoff}}, '-clock_in', 1500)).filter(openShift);
      const emails = [...new Set(shifts.map(row => row.officer_email).filter(Boolean))];
      const eligible = new Set();
      for (let index = 0; index < emails.length; index += 100) {
        const users = await db.User.filter({email:{$in:emails.slice(index,index+100)}}, 'created_date', 500);
        users.filter(activeOfficer).forEach(person => eligible.add(lower(person.email)));
      }
      const targets = shifts.filter(row => eligible.has(lower(row.officer_email)));
      if (!targets.length) return Response.json({error:'No clocked-in eligible officers found. Confirm an officer has an open shift before sending.'}, {status:409});
      const broadcast = await db.CadVoiceBroadcast.create({
        request_key:key, message, sender_id:user.id,
        sender_name:[user.rank,user.first_name,user.last_name].filter(Boolean).join(' ') || user.full_name || 'Administrator',
        recipient_emails:[...new Set(targets.map(row => row.officer_email))],
        shift_ids:targets.map(row => row.id),
      });
      return Response.json({success:true,broadcast,recipients:broadcast.recipient_emails.length});
    }
    if (!['list','check','ack'].includes(body.action))
      return Response.json({error:'Unknown action'}, {status:400});
    if (!activeOfficer(user)) return Response.json({success:true,eligible:false, broadcasts:[]});
    const shifts = (await db.TimeEntry.filter({officer_email:user.email,
      archived:{$ne:true}, $or:[{clock_out:null},{clock_out:''},{clock_out:{$exists:false}}]
    }, '-clock_in', 100)).filter(openShift);
    if (!shifts.length) return Response.json({success:true,eligible:false,broadcasts:[]});
    const shiftIds = new Set(shifts.map(row => row.id));
    const eligibleEvent = event => (event.recipient_emails || []).some(email => lower(email) === lower(user.email))
      && (event.shift_ids || []).some(id => shiftIds.has(id));
    if (body.action === 'list') {
      const since = shifts.map(row => row.clock_in).sort()[0];
      const events = await allRows(db.CadVoiceBroadcast, {recipient_emails:{$in:[user.email]},created_date:{$gte:since}});
      const receipts = await allRows(db.CadVoiceReceipt, {user_email:user.email,created_date:{$gte:since}});
      const played = new Set(receipts.map(row => row.broadcast_id));
      return Response.json({success:true,eligible:true,broadcasts:events.filter(event => eligibleEvent(event) && !played.has(event.id))});
    }
    const event = await db.CadVoiceBroadcast.get(String(body.broadcast_id || ''));
    if (!event || !eligibleEvent(event)) return Response.json({success:true,eligible:false});
    const receipts = await db.CadVoiceReceipt.filter({broadcast_id:event.id,user_email:user.email}, 'created_date', 1);
    if (body.action === 'check') return Response.json({success:true,eligible:!receipts.length,broadcast:event});
    if (!receipts.length) await db.CadVoiceReceipt.create({broadcast_id:event.id,user_email:user.email,played_at:new Date().toISOString()});
    return Response.json({success:true});
  } catch (error) {
    const limited = Number(error?.status || error?.response?.status) === 429 || /rate limit|too many requests/i.test(String(error?.message));
    return Response.json({error:error?.message || 'CAD voice service unavailable'}, {
      status:limited ? 429 : 500, headers:limited ? {'Retry-After':'60'} : {}
    });
  }
});
