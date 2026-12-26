const lower=value=>String(value||'').trim().toLowerCase();
const BATCH=200;
const PAGE=BATCH+1;
// Automatic Property Dispatch notices are receipts of a message, not actions
// on the dispatch call. An explicit deletion may acknowledge that receipt.
const autoReceipt=row=>row?.source_name==='Automatic Property Dispatch'&&['system_issue','call_assignment','call_unassignment'].includes(row.type)&&row.requires_acknowledgment===true&&!row.acknowledged_at;
const eligible=(row,email,now,cutoff)=>row?.id&&lower(row.recipient_email)===email&&row.is_dismissed!==true&&!row.dismissed_at&&Number.isFinite(Date.parse(row.created_date))&&Date.parse(row.created_date)<=cutoff&&(!row.scheduled_send_date||(Number.isFinite(Date.parse(row.scheduled_send_date))&&Date.parse(row.scheduled_send_date)<=now))&&(!(row.requires_acknowledgment===true&&!row.acknowledged_at)||autoReceipt(row));
const isSaved=(row,email)=>lower(row.recipient_email)===email&&row.is_dismissed===true&&!!row.dismissed_at&&row.is_read===true;
const statusOf=e=>Number(e?.response?.status||e?.status||0);
const fatal=e=>[401,403,429,500,502,503,504].includes(statusOf(e))||/network|offline|failed to fetch/i.test(String(e?.message||''));
const idScope=(email,ids)=>({recipient_email:email,id:ids.length===1?ids[0]:{$in:ids}});
// The live entity filter returns no rows for the previous nested $and/$or
// selection, even for recipients who have hundreds of eligible notices.
// Use simple indexed recipient/date filters; check the actual records in JS.
export function inboxEligibleQuery(email,cutoff){
 return {recipient_email:email,is_dismissed:{$ne:true},created_date:{$lte:new Date(cutoff).toISOString()}};
}
async function readExact(entity,email,ids){
 const rows=await entity.filter(idScope(email,ids),'-created_date',ids.length);
 if(!Array.isArray(rows))throw Error('Notification records could not be verified.');
 return rows.filter(row=>ids.includes(String(row.id))&&lower(row.recipient_email)===email);
}
async function savedIds(entity,email,ids){
 return (await readExact(entity,email,ids)).filter(row=>isSaved(row,email)).map(row=>String(row.id));
}
export async function dismissInboxBatch(entity,email,input,now=Date.now()){
 email=lower(email);
 if(!email)throw Error('No signed-in notification recipient.');
 const single=input.action==='dismiss_one',id=single?String(input.notification_id||'').trim():null;
 if(single&&(!id||id.length>100))return {success:false,error:'Invalid notification ID.',status:400};
 const timestamp=input.snapshot?Date.parse(input.snapshot):now;
 const cutoff=Number.isFinite(timestamp)?Math.min(timestamp,now):now;
 const snapshot=new Date(cutoff).toISOString();
 const patch={is_dismissed:true,dismissed_at:new Date(now).toISOString(),is_read:true};
 if(single){
  const [row]=await readExact(entity,email,[id]);
  if(row&&isSaved(row,email))return {success:true,confirmed:[id],hasMore:false,snapshot};
  if(!eligible(row,email,now,cutoff))return {success:false,error:'This notice is unavailable or requires acknowledgment.',status:409};
  await entity.update(id,autoReceipt(row)?{...patch,acknowledged_at:patch.dismissed_at,requires_acknowledgment:false}:patch);
  const confirmed=await savedIds(entity,email,[id]);
  if(!confirmed.length)return {success:false,error:'Notification deletion was not saved.',status:409};
  return {success:true,confirmed,hasMore:false,snapshot};
 }
 const scope=inboxEligibleQuery(email,cutoff);
 const candidates=[];let exhausted=false,skip=0;
 // Skip protected rows rather than allowing a full page of required receipts
 // or future reminders to make Delete all prematurely report success.
 while(candidates.length<BATCH+1){
  const rows=await entity.filter(scope,'-created_date',PAGE,skip);
  if(!Array.isArray(rows))throw Error('Could not load the next notification batch.');
  candidates.push(...rows.filter(row=>eligible(row,email,now,cutoff)));
  if(rows.length<PAGE){exhausted=true;break;}
  skip+=rows.length;
  if(skip>=10000)break;
 }
 const selected=candidates.slice(0,BATCH);
 if(!selected.length){
  return {success:true,confirmed:[],hasMore:!exhausted,failed:!exhausted,snapshot};
 }
 const ids=selected.map(row=>String(row.id));
 let stop=false;
 // Do not nest boolean operators in the platform query. IDs come only from
 // owned, eligible records above; retain a direct receipt guard at write.
 const ordinary=selected.filter(row=>!autoReceipt(row)).map(row=>String(row.id));
 const automatic=selected.filter(autoReceipt).map(row=>String(row.id));
 for(const [group,receipt] of [[ordinary,false],[automatic,true]]){
  if(!group.length||stop)continue;
  const selection={...idScope(email,group),is_dismissed:{$ne:true},created_date:scope.created_date,...(receipt?{source_name:'Automatic Property Dispatch',type:{$in:['system_issue','call_assignment','call_unassignment']}}:{$or:[{requires_acknowledgment:{$ne:true}},{acknowledged_at:{$exists:true,$nin:[null,'']}}]})};
  try{const result=await entity.updateMany(selection,{$set:receipt?{...patch,acknowledged_at:patch.dismissed_at,requires_acknowledgment:false}:patch});if(result?.success!==true)throw Error('Bulk update not confirmed');}
  catch(e){if(fatal(e))stop=true;}
 }
 const saved=new Set(await savedIds(entity,email,ids));
 const remaining=ids.filter(id=>!saved.has(id));
 if(!stop&&remaining.length){
  const fresh=await readExact(entity,email,remaining.slice(0,20));
  for(let i=0;i<fresh.length;i+=5){
   const valid=fresh.slice(i,i+5).filter(row=>eligible(row,email,now,cutoff));
   const writes=await Promise.allSettled(valid.map(row=>entity.update(row.id,autoReceipt(row)?{...patch,acknowledged_at:patch.dismissed_at,requires_acknowledgment:false}:patch)));
   if(writes.some(r=>r.status==='rejected')){stop=true;break;}
  }
  for(const id of await savedIds(entity,email,ids))saved.add(id);
 }
 const failed=stop||saved.size===0;
 return {success:true,confirmed:[...saved],snapshot,failed,hasMore:!exhausted||candidates.length>BATCH||saved.size<ids.length};
}
