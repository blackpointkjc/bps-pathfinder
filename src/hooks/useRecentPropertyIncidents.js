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
 },staleTime:10000,refetchInterval:30000,refetchIntervalInBackground:false,refetchOnWindowFocus:false,retry:false});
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
   const schedule=()=>{if(timer)return;timer=setTimeout(()=>{timer=null;if(getBase44RequestHealth().criticalRetryAt){schedule();return;}lastEventRead=Date.now();clearBase44ReadCacheMatching('function:getCallHistoryFeed:');void refetch({cancelRefetch:false});},Math.max(15000,30000-(Date.now()-lastEventRead)));};
   let unsubscribe;try{unsubscribe=base44.entities.PropertyAlert.subscribe(schedule);}catch{}
   window.addEventListener('bps-cad-ingest-finished',schedule);
   window.addEventListener('bps-operational-resume',schedule);
   return()=>{clearTimeout(timer);unsubscribe?.();window.removeEventListener('bps-cad-ingest-finished',schedule);window.removeEventListener('bps-operational-resume',schedule);};
 },[userId,enabled,refetch]);
 return {rows:query.data?.rows||[],loading:query.isPending,refreshing:query.isFetching,fetchedAt:query.data?.fetchedAt,error:query.isError?'Property incident log delayed. Last available records shown.':query.data?.warning||'',refresh};
}
