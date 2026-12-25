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
export function applyDepartmentNoticeChange(rows,ids,{deleted=false}={}){
 const changed=new Set((ids||[]).map(String));
 return (rows||[]).flatMap(row=>!changed.has(String(row.id))?[row]:deleted?[]:[{...row,is_read:true}]);
}
