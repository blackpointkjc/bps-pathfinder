import './OfficerAwayMode.css';
import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {AWAY_IDLE_MS,isAwayStatus,awayTransition,awayGpsActivity,awayIdleExpired} from '@/lib/awayMode';
import {getLiveLocation,subscribeLiveLocation} from '@/lib/liveLocationService';
import {isOperationalOfficer} from '@/lib/directoryUtils';
export default function OfficerAwayMode({user,alertActive=false}){
 const enabled=isOperationalOfficer(user);
 const currentGps=()=>awayGpsActivity(getLiveLocation(AWAY_IDLE_MS),Date.now(),user?.status);
 const [navigationActive,setNavigationActive]=useState(false);
 useEffect(()=>{const sync=()=>setNavigationActive(!!document.querySelector('[data-driving="true"]'));sync();const observer=new MutationObserver(sync);observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-driving']});return()=>observer.disconnect();},[]);
 const [state,setState]=useState(()=>awayTransition({},user?.status,Date.now(),currentGps()));
 const last=useRef(Date.now()),lastGps=useRef(0),button=useRef(null);
 useEffect(()=>{const now=Date.now();setState(s=>awayTransition(s,user?.status,now,Math.max(lastGps.current,currentGps())));},[user?.id,user?.status]);
 useEffect(()=>{if(!enabled)return;const change=e=>{const d=e.detail||{};if(d.officer_id&&String(d.officer_id)!==String(user.id))return;if(d.email&&String(d.email).toLowerCase()!==String(user.email||'').toLowerCase())return;if(d.status){const now=Date.now();setState(s=>awayTransition(s,d.status,now,Math.max(lastGps.current,currentGps())));}};window.addEventListener('bps-officer-status-changed',change);return()=>window.removeEventListener('bps-officer-status-changed',change);},[enabled,user?.id,user?.email]);
 // Subscribe even while the logo is visible: actual vehicle movement must restore
 // the operational workspace, without needing a click or server confirmation.
 useEffect(()=>{
   if(!enabled)return;
   const accept=fix=>{
     const at=awayGpsActivity(fix,Date.now(),user?.status);
     if(!at||at<=lastGps.current)return;
     lastGps.current=at;
     setState(s=>s.locked?{...s,locked:false}:s);
   };
   return subscribeLiveLocation(accept);
 },[enabled,user?.id,user?.status]);
 useEffect(()=>{
   if(!enabled||!state.eligible||state.locked||navigationActive||alertActive)return;
   last.current=Date.now();
   const activity=()=>{last.current=Date.now();};
   const events=['pointerdown','pointermove','keydown','touchstart','wheel','input'];
   events.forEach(e=>window.addEventListener(e,activity,{passive:true,capture:true}));
   const check=()=>{
     const now=Date.now();
     lastGps.current=Math.max(lastGps.current,currentGps());
     if(awayIdleExpired(last.current,lastGps.current,now,state.status))setState(s=>s.eligible&&!s.locked?{...s,locked:true}:s);
   };
   const timer=setInterval(check,1000);
   document.addEventListener('visibilitychange',check);
   return()=>{clearInterval(timer);events.forEach(e=>window.removeEventListener(e,activity,true));document.removeEventListener('visibilitychange',check);};
 },[enabled,state.eligible,state.locked,state.status,navigationActive,alertActive]);
 const visible=enabled&&isAwayStatus(state.status)&&state.locked&&!alertActive&&!navigationActive;
 useEffect(()=>{if(visible)button.current?.focus();},[visible]);
 if(!visible)return null;
 return createPortal(<div role="dialog" aria-modal="true" aria-label="Pathfinder away mode" className="pf-away-screen" onKeyDown={e=>{if(e.key==='Tab'){e.preventDefault();button.current?.focus();}}}>
 <div aria-hidden="true" style={{position:'fixed',inset:0,background:'#000',zIndex:0}}/>
 <button ref={button} type="button" className="pf-away-brand" aria-label="Unlock Pathfinder" onClick={()=>{last.current=Date.now();setState(s=>({...s,locked:false}));}}>
 <img className="pf-away-shield" src="https://base44.app/api/apps/694de31c7e0f5645fb95de52/files/mp/public/694de31c7e0f5645fb95de52/93791438c1a75320cca96253ba194ef8_blackpoint-badge-gold.png" alt="Black Point Security Services gold badge"/>
 <span className="pf-away-wordmark">PATHFINDER</span>
 <span className="pf-away-rule" aria-hidden="true"/>
 <span className="pf-away-subtitle">COMPUTER-AIDED DISPATCH</span>
 <span className="pf-away-unlock"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0"/></svg> Unlock workspace</span>
 </button></div>,document.body);
}