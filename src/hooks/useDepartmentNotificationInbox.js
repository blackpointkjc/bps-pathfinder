import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {base44,getBase44RequestHealth} from '@/api/base44Client';
import {departmentNotificationKey,notificationEmail,recentDepartmentNotices,countDepartmentUnread,loadRecentDepartmentNotices,departmentNoticeCutoff,excludeConfirmedDismissals} from '@/lib/departmentNotificationInbox';

// One recipient-scoped query feeds the bell, its panel and tool unread badges.
export function useDepartmentNotificationInbox(user){
 const email=notificationEmail(user?.email),userId=user?.id;
 const [now,setNow]=useState(()=>Date.now());
 const nowRef=useRef(now);
 const [dismissals,setDismissals]=useState({owner:null,ids:new Set()});
 const owner=String(userId||'')+':'+email;
 const dismissedIds=useMemo(()=>dismissals.owner===owner?dismissals.ids:new Set(),[dismissals,owner]);
 const rememberDismissals=useCallback(ids=>setDismissals(previous=>({owner,ids:new Set([...(previous.owner===owner?previous.ids:[]),...ids.map(String)])})),[owner]);
 const advanceClock=useCallback(()=>{const value=Date.now();nowRef.current=value;setNow(value);return value;},[]);
 const queryKey=useMemo(()=>departmentNotificationKey(userId,email),[userId,email]);
 const query=useQuery({
  queryKey,
  queryFn:()=>loadRecentDepartmentNotices(base44.entities.Notification,email,nowRef.current),
  enabled:false,
  staleTime:30000,
  retry:false,
 });
 const refetch=query.refetch;
 const refresh=useCallback(()=>{
  advanceClock();
  if(!email||document.hidden||!navigator.onLine||getBase44RequestHealth().rateLimitedUntil)return;
  return refetch({cancelRefetch:false});
 },[email,refetch,advanceClock]);
 useEffect(()=>{
  if(!email)return;
  let timer;
  const schedule=(delay=1000)=>{clearTimeout(timer);timer=setTimeout(refresh,delay);};
  const onRefresh=()=>schedule();
  const onVisible=()=>{if(!document.hidden)schedule();};
  let unsubscribe;
  try{unsubscribe=base44.entities.Notification.subscribe(event=>{
   if(notificationEmail(event?.data?.recipient_email)===email){if(event.data?.is_dismissed===true&&event.data?.dismissed_at)rememberDismissals([event.data.id||event.id]);schedule();}else if(event?.type==='delete')schedule();
  });}catch{}
  schedule(5500);
  const interval=setInterval(refresh,90000);
  const expiryClock=setInterval(advanceClock,60000);
  window.addEventListener('bps-unread-refresh',onRefresh);
  window.addEventListener('online',onRefresh);
  document.addEventListener('visibilitychange',onVisible);
  return()=>{clearTimeout(timer);clearInterval(interval);clearInterval(expiryClock);if(typeof unsubscribe==='function')unsubscribe();window.removeEventListener('bps-unread-refresh',onRefresh);window.removeEventListener('online',onRefresh);document.removeEventListener('visibilitychange',onVisible);};
 },[email,userId,refresh,advanceClock,rememberDismissals]);
 const recent=useMemo(()=>recentDepartmentNotices(excludeConfirmedDismissals(query.data,dismissedIds),email,now),[query.data,query.dataUpdatedAt,email,now,dismissedIds]);
 return {queryKey,recent,dismissedIds,rememberDismissals,unreadCount:countDepartmentUnread(recent),loaded:query.data!==undefined,loading:query.isFetching,error:query.error,refresh,email,userId,now,cutoff:departmentNoticeCutoff(now)};
}
