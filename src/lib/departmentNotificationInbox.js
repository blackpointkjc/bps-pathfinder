// "New" refers to the active recent inbox shown by the notification bell.
// Older records remain accessible in the history pages; opening the bell does
// not mark an older or a mandatory notification as read.
export const DEPARTMENT_NOTICE_PAGE_SIZE=50;
export const notificationEmail=value=>String(value||'').trim().toLowerCase();
export const departmentNotificationKey=(userId,email)=>['department-notifications',String(userId||''),notificationEmail(email)];
export function visibleDepartmentNotices(rows,email,now=Date.now()){
 const recipient=notificationEmail(email);
 if(!recipient||!Array.isArray(rows))return [];
 const ids=new Set();
 return rows.filter(row=>{
  if(!row?.id||ids.has(String(row.id))||notificationEmail(row.recipient_email)!==recipient)return false;
  if(row.scheduled_send_date){const due=Date.parse(row.scheduled_send_date);if(!Number.isFinite(due)||due>now)return false;}
  ids.add(String(row.id));return true;
 });
}
export function recentDepartmentNotices(rows,email,now=Date.now()){
 // Use the same latest page that the Notifications panel has always shown.
 return visibleDepartmentNotices((Array.isArray(rows)?rows:[]).slice(0,DEPARTMENT_NOTICE_PAGE_SIZE),email,now);
}
export const countDepartmentUnread=notices=>(notices||[]).filter(n=>n.is_read!==true).length;
export function applyDepartmentNoticeChange(rows,ids,{deleted=false,acknowledgedAt}={}){
 const changed=new Set((ids||[]).map(String));
 return (rows||[]).flatMap(row=>!changed.has(String(row.id))?[row]:deleted?[]:[{...row,is_read:true,...(acknowledgedAt?{acknowledged_at:acknowledgedAt,requires_acknowledgment:false}:{})}]);
}

// Deleting an inbox item must not bypass an active acknowledgment workflow.
export const requiresNoticeAcknowledgment=notice=>notice?.requires_acknowledgment===true&&!notice.acknowledged_at;
export function deletableDepartmentNotice(notice,email,now=Date.now()){
 if(!notice?.id||requiresNoticeAcknowledgment(notice))return false;
 if(notice.created_date&&Date.parse(notice.created_date)>now)return false;
 return visibleDepartmentNotices([notice],email,now).length===1;
}

// Snapshot every recipient-scoped page before deleting (so removed rows cannot
// shift pagination). Exact IDs and the recipient are both included in each
// bounded batch; newly arriving alerts, other users, future reminders and
// required acknowledgments are never part of the requested deletion.
export async function deleteAllDepartmentNotices(entity,email,{now=Date.now(),onProgress=()=>{}}={}){
 email=notificationEmail(email);
 if(!email)throw Error('No signed-in notification recipient.');
 const cutoff=new Date(now).toISOString(),query={recipient_email:email,created_date:{$lte:cutoff}};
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
 const ids=due.filter(row=>deletableDepartmentNotice(row,email,now)).map(row=>String(row.id));
 const protectedCount=due.filter(requiresNoticeAcknowledgment).length;
 let deleted=0,failed=0;const confirmed=[];
 for(let offset=0;offset<ids.length;offset+=100){
  const batch=ids.slice(offset,offset+100);
  onProgress({completed:deleted,total:ids.length});
  try{
   const result=await entity.deleteMany({recipient_email:email,id:{$in:batch}});
   if(result?.success!==true||!Number.isInteger(result.deleted)||result.deleted<0||result.deleted>batch.length)throw Error('Deletion not confirmed');
   deleted+=result.deleted;
   if(result.deleted===batch.length)confirmed.push(...batch);
   else failed+=batch.length-result.deleted;
  }catch{
   // Stop on a rate limit or other write failure rather than flooding the API.
   // Confirmed earlier batches are still applied, and the user can retry.
   failed+=ids.length-offset;
   break;
  }
 }
 onProgress({completed:deleted,total:ids.length});
 return {deleted,failed,confirmed,protectedCount,total:ids.length};
}
