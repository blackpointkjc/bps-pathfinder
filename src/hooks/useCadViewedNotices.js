import {useEffect} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {base44,clearBase44ReadCacheMatching} from '@/api/base44Client';
import {departmentNotificationKey,applyDepartmentNoticeChange} from '@/lib/departmentNotificationInbox';
export function useCadViewedNotices(user,callId){
 const client=useQueryClient(),email=String(user?.email||'').trim().toLowerCase(),userId=user?.id;
 useEffect(()=>{
  if(!email||!callId||!userId)return;
  let alive=true,timer;const read=async()=>{
   if(document.hidden||!alive)return;
   try{const r=await base44.functions.invoke('manageDepartmentInbox',{action:'view_cad_calls',call_ids:[String(callId)]});const data=r.data||r;
    if(!data.success||!data.ids?.length)return;
    clearBase44ReadCacheMatching('entity:Notification:');
    client.setQueryData(departmentNotificationKey(userId,email),rows=>rows?applyDepartmentNoticeChange(rows,data.ids):rows);
    window.dispatchEvent(new CustomEvent('bps-notification-read',{detail:{recipientEmail:email,ids:data.ids}}));
    window.dispatchEvent(new Event('bps-unread-refresh'));
   }catch{/* Recipient may retry on the next actual view. */}
  };
  const queue=()=>{clearTimeout(timer);timer=setTimeout(read,350);};queue();
  let unsubscribe;try{unsubscribe=base44.entities.Notification.subscribe(e=>{if(e?.type==='create'&&String(e.data?.related_id)===String(callId)&&String(e.data?.recipient_email||'').toLowerCase()===email&&e.data?.source_name!=='CAD Welfare')queue();});}catch{}
  document.addEventListener('visibilitychange',queue);return()=>{alive=false;clearTimeout(timer);if(typeof unsubscribe==='function')unsubscribe();document.removeEventListener('visibilitychange',queue);};
 },[email,userId,callId,client]);
}
