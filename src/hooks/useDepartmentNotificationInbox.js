import {useCallback,useEffect,useMemo} from 'react';
import {useQuery} from '@tanstack/react-query';
import {base44,getBase44RequestHealth} from '@/api/base44Client';
import {DEPARTMENT_NOTICE_PAGE_SIZE,departmentNotificationKey,notificationEmail,recentDepartmentNotices,countDepartmentUnread} from '@/lib/departmentNotificationInbox';

// One recipient-scoped query feeds the bell, its panel and tool unread badges.
export function useDepartmentNotificationInbox(user){
 const email=notificationEmail(user?.email),userId=user?.id;
 const queryKey=useMemo(()=>departmentNotificationKey(userId,email),[userId,email]);
 const query=useQuery({
  queryKey,
  queryFn:()=>base44.entities.Notification.filter({recipient_email:email},'-created_date',DEPARTMENT_NOTICE_PAGE_SIZE),
  enabled:false,
  staleTime:30000,
  retry:false,
 });
 const refetch=query.refetch;
 const refresh=useCallback(()=>{
  if(!email||document.hidden||!navigator.onLine||getBase44RequestHealth().rateLimitedUntil)return;
  return refetch({cancelRefetch:false});
 },[email,refetch]);
 useEffect(()=>{
  if(!email)return;
  let timer;
  const schedule=(delay=1000)=>{clearTimeout(timer);timer=setTimeout(refresh,delay);};
  const onRefresh=()=>schedule();
  const onVisible=()=>{if(!document.hidden)schedule();};
  let unsubscribe;
  try{unsubscribe=base44.entities.Notification.subscribe(event=>{
   if(notificationEmail(event?.data?.recipient_email)===email||event?.type==='delete')schedule();
  });}catch{}
  schedule(5500);
  const interval=setInterval(refresh,90000);
  window.addEventListener('bps-unread-refresh',onRefresh);
  window.addEventListener('online',onRefresh);
  document.addEventListener('visibilitychange',onVisible);
  return()=>{clearTimeout(timer);clearInterval(interval);if(typeof unsubscribe==='function')unsubscribe();window.removeEventListener('bps-unread-refresh',onRefresh);window.removeEventListener('online',onRefresh);document.removeEventListener('visibilitychange',onVisible);};
 },[email,userId,refresh]);
 const recent=useMemo(()=>recentDepartmentNotices(query.data,email),[query.data,query.dataUpdatedAt,email]);
 return {queryKey,recent,unreadCount:countDepartmentUnread(recent),loaded:query.data!==undefined,loading:query.isFetching,error:query.error,refresh,email,userId};
}
