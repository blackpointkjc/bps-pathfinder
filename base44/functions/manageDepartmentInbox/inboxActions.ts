const lower=value=>String(value||'').trim().toLowerCase();
const BATCH=200;
const eligible=(row,email,now,cutoff)=>row?.id&&lower(row.recipient_email)===email&&row.is_dismissed!==true&&!row.dismissed_at&&Number.isFinite(Date.parse(row.created_date))&&Date.parse(row.created_date)<=cutoff&&(!row.scheduled_send_date||(Number.isFinite(Date.parse(row.scheduled_send_date))&&Date.parse(row.scheduled_send_date)<=now))&&!(row.requires_acknowledgment===true&&!row.acknowledged_at);
const isSaved=(row,email)=>lower(row.recipient_email)===email&&row.is_dismissed===true&&!!row.dismissed_at&&row.is_read===true;
const statusOf=e=>Number(e?.response?.status||e?.status||0);
export function inboxEligibleQuery(email,cutoff,now,id){
 const due=new Date(now).toISOString().slice(0,10);
 return {$and:[
  {recipient_email:email},{is_dismissed:{$ne:true}},{created_date:{$lte:new Date(cutoff).toISOString()}},
  {$or:[{scheduled_send_date:{$exists:false}},{scheduled_send_date:{$in:[null,'']}},{scheduled_send_date:{$lte:due}}]},
  {$or:[{requires_acknowledgment:{$ne:true}},{$and:[{acknowledged_at:{$exists:true}},{acknowledged_at:{$nin:[null,'']}}]}]},
  ...(id?[{id}]:[])
 ]};
}
export async function dismissInboxBatch(entity,email,input,now=Date.now()){
 email=lower(email);
 if(!email)throw Error('No signed-in notification recipient.');
 const single=input.action==='dismiss_one',id=single?String(input.notification_id||'').trim():null;
 if(single&&(!id||id.length>100))return {success:false,error:'Invalid notification ID.',status:400};
 const timestamp=input.snapshot?Date.parse(input.snapshot):now;
 const cutoff=Number.isFinite(timestamp)?Math.min(timestamp,now):now;
 const snapshot=new Date(cutoff).toISOString();
 const scope=inboxEligibleQuery(email,cutoff,now,id);
 // No full-history snapshot, no pagination before first write. Select the
 // next bounded group and verify its ownership and due/receipt rules again.
 const rows=await entity.filter(scope,'-created_date',single?1:BATCH+1);
 if(!Array.isArray(rows))throw Error('Could not load the next notification batch.');
 const candidates=rows.filter(row=>eligible(row,email,now,cutoff)).slice(0,single?1:BATCH);
 if(single&&!candidates.length){
  const same=await entity.filter({recipient_email:email,id},'-created_date',1);
  if(Array.isArray(same)&&same.some(row=>String(row.id)===id&&isSaved(row,email)))return {success:true,confirmed:[id],hasMore:false,snapshot};
  return {success:false,error:'This notice is unavailable or requires acknowledgment.',status:409};
 }
 if(!candidates.length)return {success:true,confirmed:[],hasMore:false,snapshot};
 const ids=candidates.map(row=>String(row.id)),patch={is_dismissed:true,dismissed_at:new Date(now).toISOString(),is_read:true};
 const idScope={recipient_email:email,id:ids.length===1?ids[0]:{$in:ids}};
 let stop=false;
 try{const result=await entity.updateMany({$and:[scope,idScope]},{$set:patch});if(result?.success!==true)throw Error('Bulk update not confirmed');}
 catch(e){if([401,403,429,500,502,503,504].includes(statusOf(e))||/network|offline|failed to fetch/i.test(String(e?.message||'')))stop=true;}
 let verified=await entity.filter({...idScope,is_dismissed:true},'-created_date',ids.length);
 if(!Array.isArray(verified))throw Error('Notification update could not be verified.');
 const saved=new Set(verified.filter(row=>ids.includes(String(row.id))&&isSaved(row,email)).map(row=>String(row.id)));
 // Fallback for older SDKs that return success with zero changed rows.
 // Limit individual writes per invocation and never claim unverified ones.
 const remaining=candidates.filter(row=>!saved.has(String(row.id)));
 if(!stop&&remaining.length){
  const fallback=remaining.slice(0,20).map(row=>String(row.id));
  const fresh=await entity.filter({$and:[scope,{recipient_email:email,id:{$in:fallback}}]},'-created_date',fallback.length);
  if(!Array.isArray(fresh))throw Error('Notification candidates could not be verified.');
  for(let i=0;i<fresh.length;i+=5){
   const valid=fresh.slice(i,i+5).filter(row=>fallback.includes(String(row.id))&&eligible(row,email,now,cutoff));
   const writes=await Promise.allSettled(valid.map(row=>entity.update(row.id,patch)));
   if(writes.some(r=>r.status==='rejected')){stop=true;break;}
  }
  verified=await entity.filter({...idScope,is_dismissed:true},'-created_date',ids.length);
  if(!Array.isArray(verified))throw Error('Notification update could not be verified.');
  for(const row of verified)if(ids.includes(String(row.id))&&isSaved(row,email))saved.add(String(row.id));
 }
 const failed=stop||saved.size===0;
 return {success:true,confirmed:[...saved],snapshot,failed,hasMore:!single&&(rows.length>BATCH||saved.size<ids.length)};
}
