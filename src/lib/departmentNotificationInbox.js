// "New" refers to the active recent inbox shown by the notification bell.
// Older records remain accessible in the history pages; opening the bell does
// not mark an older or a mandatory notification as read.
export const DEPARTMENT_NOTICE_PAGE_SIZE=50;
export const DEPARTMENT_NOTICE_RECENT_MS=7*24*60*60*1000;
export const DEPARTMENT_NOTICE_TIMEZONE='America/New_York';
const easternClock=new Intl.DateTimeFormat('en-US',{timeZone:DEPARTMENT_NOTICE_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const easternParts=ms=>Object.fromEntries(easternClock.formatToParts(ms).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
// Today and the previous six Eastern calendar days constitute Recent.
// Convert the first day's local midnight to UTC, including DST transitions.
export function departmentNoticeCutoff(now=Date.now()){
 const p=easternParts(now),midnight=Date.UTC(p.year,p.month-1,p.day-6);
 let instant=midnight;
 for(let i=0;i<3;i++){
  const local=easternParts(instant),represented=Date.UTC(local.year,local.month-1,local.day,local.hour,local.minute,local.second);
  instant+=midnight-represented;
 }
 return new Date(instant).toISOString();
}
export const recentDepartmentNoticeQuery=(email,now=Date.now())=>({recipient_email:notificationEmail(email),is_dismissed:{$ne:true},created_date:{$gte:departmentNoticeCutoff(now),$lte:new Date(now).toISOString()}});
export const historyDepartmentNoticeQuery=(email,now=Date.now())=>({recipient_email:notificationEmail(email),is_dismissed:{$ne:true},created_date:{$lt:departmentNoticeCutoff(now)}});

export const notificationEmail=value=>String(value||'').trim().toLowerCase();
export const departmentNotificationKey=(userId,email)=>['department-notifications',String(userId||''),notificationEmail(email)];
export function visibleDepartmentNotices(rows,email,now=Date.now()){
 const recipient=notificationEmail(email);
 if(!recipient||!Array.isArray(rows))return [];
 const ids=new Set();
 return rows.filter(row=>{
  if(!row?.id||row.is_dismissed===true||row.dismissed_at||ids.has(String(row.id))||notificationEmail(row.recipient_email)!==recipient)return false;
  if(row.scheduled_send_date){const due=Date.parse(row.scheduled_send_date);if(!Number.isFinite(due)||due>now)return false;}
  ids.add(String(row.id));return true;
 });
}
export function recentDepartmentNotices(rows,email,now=Date.now()){
 const cutoff=Date.parse(departmentNoticeCutoff(now));
 return visibleDepartmentNotices(rows,email,now).filter(row=>{
  const created=Date.parse(row.created_date);
  return Number.isFinite(created)&&created>=cutoff&&created<=now;
 });
}
export function historicalDepartmentNotices(rows,email,now=Date.now()){
 const cutoff=Date.parse(departmentNoticeCutoff(now));
 return visibleDepartmentNotices(rows,email,now).filter(row=>Number.isFinite(Date.parse(row.created_date))&&Date.parse(row.created_date)<cutoff);
}
// Query all recent pages for the shared bell/list count. The UI displays
// them in chunks, but no notice inside the seven-day window is lost at row 51.
export async function loadRecentDepartmentNotices(entity,email,now=Date.now()){
 const filter=recentDepartmentNoticeQuery(email,now),rows=[];
 const seenCursors=new Set();let cursor;
 for(;;){
  const page=await entity.filter(filter,{sort:'-created_date',limit:200,...(cursor?{cursor}:{})});
  if(!Array.isArray(page?.items))throw Error('Recent notification list could not be verified.');
  rows.push(...page.items);
  if(!page.has_more)break;
  const next=page.next_cursor;
  if(!next||seenCursors.has(next))throw Error('Recent notification list could not be fully loaded.');
  seenCursors.add(next);cursor=next;
 }
 // Keep future scheduled notices in the cache so they can become visible
 // on the clock tick when due, without depending on a new network request.
 return rows;
}
export const countDepartmentUnread=notices=>(notices||[]).filter(n=>n.is_read!==true&&n.is_dismissed!==true&&!n.dismissed_at).length;
export function applyDepartmentNoticeChange(rows,ids,{deleted=false,acknowledgedAt}={}){
 const changed=new Set((ids||[]).map(String));
 return (rows||[]).flatMap(row=>!changed.has(String(row.id))?[row]:deleted?[]:[{...row,is_read:true,...(acknowledgedAt?{acknowledged_at:acknowledgedAt,requires_acknowledgment:false}:{})}]);
}

// Deleting an inbox item must not bypass an active acknowledgment workflow.
export const requiresNoticeAcknowledgment=notice=>notice?.requires_acknowledgment===true&&!notice.acknowledged_at;
// Deleting a routine automatic dispatch message explicitly acknowledges its
// receipt, but never changes the underlying assignment or incident status.
export const automaticDispatchReceipt=notice=>requiresNoticeAcknowledgment(notice)&&notice?.source_name==='Automatic Property Dispatch'&&['system_issue','call_assignment','call_unassignment'].includes(notice.type);
export function deletableDepartmentNotice(notice,email,now=Date.now()){
 if(!notice?.id||(requiresNoticeAcknowledgment(notice)&&!automaticDispatchReceipt(notice)))return false;
 if(notice.created_date&&Date.parse(notice.created_date)>now)return false;
 return visibleDepartmentNotices([notice],email,now).length===1;
}

// The user-facing delete is a persistent dismissal, not a physical erasure.
// Preserve event keys and related records so recurring workflows do not
// recreate the same notification after it is removed from the inbox.
export const excludeConfirmedDismissals=(rows,confirmed)=>Array.isArray(rows)?rows.filter(row=>!confirmed?.has(String(row.id))):rows;
const dismissalPatch=(now,receipt=false)=>({is_dismissed:true,dismissed_at:new Date(now).toISOString(),is_read:true,...(receipt?{acknowledged_at:new Date(now).toISOString(),requires_acknowledgment:false}:{})});
const scopedIds=(email,ids)=>({recipient_email:email,id:ids.length===1?ids[0]:{$in:ids}});
const savedDismissals=async(entity,email,ids)=>{
 const rows=await entity.filter(scopedIds(email,ids),'-created_date',ids.length);
 if(!Array.isArray(rows))throw Error('Could not verify saved notification dismissal.');
 return rows.filter(row=>notificationEmail(row.recipient_email)===email&&ids.includes(String(row.id))&&row.is_dismissed===true&&!!row.dismissed_at&&row.is_read===true).map(row=>String(row.id));
};
export async function deleteDepartmentNotice(entity,email,notice,{now=Date.now(),invalidateReads=()=>{}}={}){
 email=notificationEmail(email);
 if(!email||!deletableDepartmentNotice(notice,email,now))throw Error('This notification cannot be deleted.');
 const id=String(notice.id);
 // Re-read the exact owned row before writing so a stale UI cannot clear
 // a different recipient or a notice that now requires acknowledgment.
 invalidateReads();
 const rows=await entity.filter(scopedIds(email,[id]),'-created_date',1);
 const current=Array.isArray(rows)?rows.find(row=>String(row.id)===id&&notificationEmail(row.recipient_email)===email):null;
 if(!current)throw Error('This notification could not be verified.');
 if(current.is_dismissed===true&&current.dismissed_at&&current.is_read===true)return [id];
 if(!deletableDepartmentNotice(current,email,now))throw Error('Acknowledge this notification before deleting it.');
 await entity.update(id,dismissalPatch(now,automaticDispatchReceipt(current)));
 invalidateReads();
 const confirmed=await savedDismissals(entity,email,[id]);
 if(!confirmed.includes(id))throw Error('Notification deletion was not saved. Please retry.');
 return confirmed;
}

// Snapshot all recipient-scoped pages before updating, so the active list
// cannot shift under pagination and new arrivals are not part of this action.
export async function deleteAllDepartmentNotices(entity,email,{now=Date.now(),onProgress=()=>{},onBatch=()=>{},invalidateReads=()=>{}}={}){
 email=notificationEmail(email);
 if(!email)throw Error('No signed-in notification recipient.');
 const cutoff=new Date(now).toISOString(),query={recipient_email:email,is_dismissed:{$ne:true},created_date:{$lte:cutoff}};
 invalidateReads();
 const all=new Map();let cursor;const seenCursors=new Set();
 do{
  const page=await entity.filter(query,{sort:'-created_date',limit:100,...(cursor?{cursor}:{})});
  if(!Array.isArray(page?.items))throw Error('Notification history could not be verified. No notifications were deleted.');
  for(const row of page.items)if(row?.id&&notificationEmail(row.recipient_email)===email)all.set(String(row.id),row);
  if(!page.has_more)break;
  const next=page.next_cursor;
  if(!next||seenCursors.has(next))throw Error('Notification history could not be fully loaded. No notifications were deleted.');
  seenCursors.add(next);cursor=next;
 }while(true);
 const due=visibleDepartmentNotices([...all.values()],email,now);
 const candidates=due.filter(row=>deletableDepartmentNotice(row,email,now));
 const protectedCount=due.filter(row=>requiresNoticeAcknowledgment(row)&&!automaticDispatchReceipt(row)).length;
 const confirmed=[];
 const batches=[];
 for(const [group,receipt] of [[candidates.filter(row=>!automaticDispatchReceipt(row)),false],[candidates.filter(automaticDispatchReceipt),true]]){
  for(let offset=0;offset<group.length;offset+=100)batches.push({batch:group.slice(offset,offset+100),receipt});
 }
 for(const {batch,receipt} of batches){
  const ids=batch.map(row=>String(row.id));
  onProgress({completed:confirmed.length,total:candidates.length});
  // Existing RLS remains in force; explicitly constrain every bulk write to
  // the signed-in recipient and the finite set of verified candidate IDs.
  const conditions={...scopedIds(email,ids),is_dismissed:{$ne:true},created_date:{$lte:cutoff},...(receipt?{source_name:'Automatic Property Dispatch',type:{$in:['system_issue','call_assignment','call_unassignment']}}:{$or:[{requires_acknowledgment:{$ne:true}},{acknowledged_at:{$exists:true,$nin:[null,'']}}]})};
  let remaining=batch;
  try{
   const result=await entity.updateMany(conditions,{$set:dismissalPatch(now,receipt)});
   if(result?.success!==true)throw Error('Notification dismissal was not confirmed.');
   invalidateReads();
   const saved=await savedDismissals(entity,email,ids);
   confirmed.push(...saved);if(saved.length)onBatch(saved,confirmed.length);
   const savedSet=new Set(saved);
   remaining=batch.filter(row=>!savedSet.has(String(row.id)));
  }catch(error){
   // Stop on connection or permission failures, particularly rate limiting.
   // An unsupported endpoint or a silent non-confirmation can use the
   // known working per-record update path instead.
   const status=Number(error?.response?.status||error?.status||0);
   if(status===429||status===401||status===403||[500,502,503,504].includes(status)||/network|offline|failed to fetch/i.test(String(error?.message||'')))break;
  }
  // A zero count or partial bulk response is not success. Recheck each
  // remaining record and persist it using the individual verified path.
  let failed=false;
  for(let start=0;start<remaining.length;start+=5){
   const results=await Promise.allSettled(remaining.slice(start,start+5).map(row=>deleteDepartmentNotice(entity,email,row,{now,invalidateReads})));
   for(const result of results)if(result.status==='fulfilled'){confirmed.push(...result.value);onBatch(result.value,confirmed.length);}else failed=true;
   onProgress({completed:confirmed.length,total:candidates.length});
   if(failed)break;
  }
  if(failed)break;
 }
 const unique=[...new Set(confirmed)];
 onProgress({completed:unique.length,total:candidates.length});
 return {deleted:unique.length,failed:candidates.length-unique.length,confirmed:unique,protectedCount,total:candidates.length};
}

// A batch endpoint avoids scanning a potentially enormous history through
// the foreground browser read queue. Only verified IDs leave the list.
export async function dismissDepartmentInbox(invoke,{noticeId,onBatch=()=>{},maxBatches=20,timeout=90000,clock=Date.now}={}){
 const confirmed=new Set();const start=clock();
 let snapshot,remaining=false,protectedCount=0;
 for(let i=0;i<maxBatches;i++){
  if(i>0&&clock()-start>=timeout){remaining=true;break;}
  const response=await invoke({action:noticeId?'dismiss_one':'dismiss_batch',...(noticeId?{notification_id:String(noticeId)}:{}),...(snapshot?{snapshot}: {})});
  const data=response?.data||response;
  if(data?.success!==true||!Array.isArray(data.confirmed))throw Error(data?.error||'Notification deletion could not be confirmed.');
  snapshot=data.snapshot||snapshot;
  const fresh=data.confirmed.map(String).filter(id=>!confirmed.has(id));
  fresh.forEach(id=>confirmed.add(id));
  if(fresh.length)onBatch(fresh,confirmed.size);
  protectedCount=Number(data.protectedCount)||0;
  remaining=data.hasMore===true||data.failed===true;
  if(noticeId||!remaining||data.failed===true||!fresh.length)break;
 }
 return {confirmed:[...confirmed],deleted:confirmed.size,remaining,protectedCount};
}

// Store confirmed IDs only, per recipient, to prevent delayed/replayed cache
// entries (including popups) from resurrecting a successfully saved dismissal.
export const dismissalStorageKey=email=>'pf:notice-dismissals:v1:'+notificationEmail(email);
export function readSavedDismissals(email,storage=globalThis.localStorage){
 try{
  if(!notificationEmail(email))return new Set();
  const items=JSON.parse(storage?.getItem(dismissalStorageKey(email))||'[]');
  return new Set(Array.isArray(items)?items.filter(id=>typeof id==='string'&&id):[]);
 }catch{return new Set();}
}
export function rememberSavedDismissals(email,ids,storage=globalThis.localStorage){
 const merged=new Set([...readSavedDismissals(email,storage),...(ids||[]).filter(Boolean).map(String)]);
 if(notificationEmail(email))try{storage?.setItem(dismissalStorageKey(email),JSON.stringify([...merged].slice(-10000)));}catch{}
 return merged;
}
export function canRetryDismissal(error){
 const status=Number(error?.response?.status||error?.status||0);
 return ![401,403,429].includes(status)&&!/session ended|sign in|rate limit|throttl|offline/i.test(String(error?.response?.data?.error||error?.message||''));
}
export async function dismissOneWithFallback(invoke,entity,email,notice,options={}){
 try{
  const result=await dismissDepartmentInbox(invoke,{noticeId:notice.id});
  if(result.confirmed.includes(String(notice.id)))return result.confirmed;
  throw Error('Notification deletion was not confirmed.');
 }catch(error){
  if(!canRetryDismissal(error))throw error;
  return deleteDepartmentNotice(entity,email,notice,options);
 }
}
