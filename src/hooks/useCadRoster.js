import {isDispatchDuty} from '@/lib/dispatchDuty';
import {createContext,createElement,useCallback,useContext,useEffect,useRef,useState} from 'react';
import {base44,getBase44RequestHealth} from '@/api/base44Client';
import {getAppDirectory} from '@/lib/appDirectory';
import {isOperationalOfficer} from '@/lib/directoryUtils';
import {getOfficerLocationSnapshot,subscribeOfficerLocationChanges,applyOfficerLocationEvent} from '@/lib/officerLocationHub';
import {rosterEventNeedsRead,cadReadRetryDelay} from "@/lib/cadRefreshBudget";
const CadRosterContext=createContext(null);
const emailOf=p=>String(p?.email||p?.officer_email||'').trim().toLowerCase();
export function mergeCadRoster(directory=[],live=[]) {
 const byEmail=new Map(live.filter(emailOf).map(p=>[emailOf(p),p]));
 const known=new Set(directory.map(emailOf).filter(Boolean));
 const joined=directory.filter(isOperationalOfficer).map(p=>{
  const status=byEmail.get(emailOf(p));
  return {...p,...status,id:p.id||status?.user_id||status?.id,user_id:p.id||status?.user_id,email:p.email,rank:p.rank||status?.rank,last_name:p.last_name||status?.last_name,additional_roles:p.additional_roles||status?.additional_roles||[],disabled:p.disabled,termination_date:p.termination_date,employment_status:p.employment_status,account_status:p.account_status,platoon:status?.platoon??p.platoon??null,oversight_platoon:status?.oversight_platoon??p.oversight_platoon??null,profile_photo_url:p.profile_photo_url||status?.profile_photo_url,dispatch_duty_active:p.dispatch_duty_active===true||status?.dispatch_duty_active===true,status:isDispatchDuty(p)||isDispatchDuty(status)?'Dispatch':status?.status||p.status||'Out of Service'};
 });
 return [...joined,...live.filter(p=>!known.has(emailOf(p))&&isOperationalOfficer({...p,email:p.email||p.officer_email})).map(p=>({...p,id:p.user_id||p.id,email:p.email||p.officer_email,status:p.status||'Out of Service'}))];
}
function useLocalCadRoster(enabled=true){
 const [rows,setRows]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[directoryError,setDirectoryError]=useState(''),[lastVerifiedAt,setLastVerifiedAt]=useState(null);
 const pending=useRef(null),hasSnapshot=useRef(false),directoryRef=useRef([]),liveRef=useRef([]),mounted=useRef(false);
 const refresh=useCallback((force=false)=>{
  if(!enabled)return Promise.resolve();
  if(pending.current)return pending.current;
  if(cadReadRetryDelay(getBase44RequestHealth())>0&&hasSnapshot.current)return Promise.resolve();
  if(!hasSnapshot.current)setLoading(true);
  const request=(async()=>{
   const errors=[];
   // Fetch live status first; defer directory enrichment until the roster paints.
   const statusRequest=getOfficerLocationSnapshot({force}).then(payload=>{
    if(!mounted.current)return;
    const live=Array.isArray(payload.units)?payload.units:payload.users;
    if(!Array.isArray(live))throw Error('Invalid officer roster');
    if(payload.stale){errors.push('Live unit status delayed. Showing the last confirmed roster.');if(hasSnapshot.current)return;}
    hasSnapshot.current=true;
    liveRef.current=live;
    setRows(mergeCadRoster(directoryRef.current,liveRef.current));
    if(payload.verified_at)setLastVerifiedAt(new Date(payload.verified_at));
   }).catch(()=>errors.push('Unit status could not be confirmed.'));
   await statusRequest;
   if(mounted.current){setError(errors.join(" "));setLoading(false);}
   if(!directoryRef.current.length&&!liveRef.current.length||force)await getAppDirectory(false).then(payload=>{
    if(!mounted.current)return;
    if(Array.isArray(payload.users)&&payload.users.length)directoryRef.current=payload.users;
    setDirectoryError(payload.meta?.degraded_sources?.includes('company employees')?'Officer directory details are delayed.':'');
    setRows(mergeCadRoster(directoryRef.current,liveRef.current));
   }).catch(()=>{if(mounted.current)setDirectoryError('Officer directory details could not refresh.');});

   if(mounted.current){setError(errors.join(' '));setLoading(false);}
  })().finally(()=>{if(pending.current===request)pending.current=null;});
  pending.current=request;return request;
 },[enabled]);
 useEffect(()=>{
  if(!enabled)return;
  mounted.current=true;void refresh();
  let reconcileTimer;
  const reconcile=()=>{if(reconcileTimer)return;reconcileTimer=setTimeout(()=>{
    reconcileTimer=null;
    if(cadReadRetryDelay(getBase44RequestHealth())>0){reconcile();return;}
    void refresh();
  },Math.max(10000,cadReadRetryDelay(getBase44RequestHealth())+250));};
  const unsub=subscribeOfficerLocationChanges(event=>{
   if(rosterEventNeedsRead(liveRef.current,event))reconcile();
   if(event.directory_profile&&event.type==='delete'){directoryRef.current=directoryRef.current.filter(row=>String(row.id)!==String(event.id||event.data?.id));liveRef.current=liveRef.current.filter(row=>String(row.user_id||row.id)!==String(event.id||event.data?.id));setRows(mergeCadRoster(directoryRef.current,liveRef.current));return;}
   if(event.directory_profile)directoryRef.current=applyOfficerLocationEvent(directoryRef.current,event);
   liveRef.current=applyOfficerLocationEvent(liveRef.current,event);
   setRows(old=>applyOfficerLocationEvent(old,event));
  });
  const timer=setInterval(()=>{if(document.visibilityState!=='hidden')void refresh();},45000);
  const resume=()=>{if(document.visibilityState!=='hidden')reconcile();};
  const subscriptions=[];for(const name of ['CallAssignment','TimeEntry']){try{const off=base44.entities[name].subscribe(reconcile);if(typeof off==='function')subscriptions.push(off);}catch{}}
  window.addEventListener('bps-officer-status-changed',reconcile);window.addEventListener('bps-operational-resume',resume);
  const onPhotoUpdated=event=>{const change=event.detail;if(!change?.userId||!change?.profile_photo_url)return;setRows(old=>old.map(p=>String(p.id)===String(change.userId)?{...p,profile_photo_url:change.profile_photo_url}:p));void refresh();};
  window.addEventListener('online',resume);window.addEventListener('bps-personnel-photo-updated',onPhotoUpdated);
  document.addEventListener('visibilitychange',resume);
  return()=>{mounted.current=false;unsub?.();clearInterval(timer);clearTimeout(reconcileTimer);subscriptions.forEach(off=>off());window.removeEventListener('bps-officer-status-changed',reconcile);window.removeEventListener('bps-operational-resume',resume);window.removeEventListener('online',resume);window.removeEventListener('bps-personnel-photo-updated',onPhotoUpdated);document.removeEventListener('visibilitychange',resume);};
 },[enabled,refresh]);
 return {rows,loading,error,directoryError,lastVerifiedAt,refresh};
}
export function CadRosterProvider({children}){
 const value=useLocalCadRoster();
 return createElement(CadRosterContext.Provider,{value},children);
}
export default function useCadRoster(){
 const shared=useContext(CadRosterContext);
 const local=useLocalCadRoster(!shared);
 return shared||local;
}
