import {useEffect,useRef} from 'react';
import {useQuery} from '@tanstack/react-query';
import {base44,clearBase44ReadCacheMatching,getBase44RequestHealth} from '@/api/base44Client';
export default function useRecentPropertyIncidents(userId,enabled=true){
 const manual=useRef(false);
 const query=useQuery({queryKey:['recentPropertyIncidents',userId],enabled:!!userId&&enabled,queryFn:async()=>{
   const force=manual.current;
   manual.current=false;
   const response=await base44.functions.invoke('getCallHistoryFeed',{action:'recent_property_incidents',cached:true,...(force?{refresh:true}:{})});
   const payload=response?.data||response;
   if(!payload?.success||!Array.isArray(payload.calls))throw Error(payload?.error||'Property incident log unavailable');
   return {rows:payload.calls,warning:payload.warning||"",fetchedAt:payload.fetched_at||null};
 },staleTime:60000,refetchInterval:90000,refetchIntervalInBackground:false,refetchOnWindowFocus:false,retry:(count,error)=>count<1&&!/429|rate limit|too many requests/i.test(String(error?.message||error))&&Number(error?.response?.status||error?.status)!==429,retryDelay:15000});
 const refresh=async()=>{
   if(!userId||query.isFetching)return;
   manual.current=true;
   clearBase44ReadCacheMatching('function:getCallHistoryFeed:');
   try{return await query.refetch({cancelRefetch:false});}finally{manual.current=false;}
 };
 const refetch=query.refetch;
 useEffect(()=>{
   if(!userId||!enabled)return;
   let timer,lastEventRead=0;
   const schedule=()=>{if(timer)return;timer=setTimeout(()=>{timer=null;if(getBase44RequestHealth().criticalRetryAt){schedule();return;}lastEventRead=Date.now();void refetch({cancelRefetch:false});},Math.max(20000,60000-(Date.now()-lastEventRead)));};
   let unsubscribe;try{unsubscribe=base44.entities.PropertyAlert.subscribe(schedule);}catch{}
   window.addEventListener('bps-operational-resume',schedule);
   return()=>{clearTimeout(timer);unsubscribe?.();window.removeEventListener('bps-operational-resume',schedule);};
 },[userId,enabled,refetch]);
 // Successful saved-record recovery needs no banner; each row already marks unavailable status.
 const warning=query.data?.warning==='Property alerts recovered from saved records; any unavailable status is marked per call'?'':query.data?.warning||'';
 return {rows:query.data?.rows||[],loading:query.isPending,refreshing:query.isFetching,fetchedAt:query.data?.fetchedAt,error:query.isError?(query.data?.rows?.length?'Property incident log delayed. Last available records shown; refreshing automatically.':'Property incident log delayed; refreshing automatically.'):warning,refresh};
}