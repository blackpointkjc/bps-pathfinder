import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {AWAY_IDLE_MS,isAwayStatus,awayTransition} from '@/lib/awayMode';
import {isOperationalOfficer} from '@/lib/directoryUtils';
export default function OfficerAwayMode({user,alertActive=false}){
 const enabled=isOperationalOfficer(user);
 const [state,setState]=useState(()=>awayTransition({},user?.status,Date.now()));
 const last=useRef(Date.now()),button=useRef(null);
 useEffect(()=>{setState(s=>awayTransition(s,user?.status,Date.now()));},[user?.id,user?.status]);
 useEffect(()=>{if(!enabled)return;const change=e=>{const d=e.detail||{};if(d.officer_id&&String(d.officer_id)!==String(user.id))return;if(d.email&&d.email.toLowerCase()!==user.email.toLowerCase())return;if(d.status)setState(s=>awayTransition(s,d.status,Date.now()));};window.addEventListener('bps-officer-status-changed',change);return()=>window.removeEventListener('bps-officer-status-changed',change);},[enabled,user?.id,user?.email]);
 useEffect(()=>{if(!enabled||!state.eligible||state.locked)return;last.current=Date.now();const activity=()=>{last.current=Date.now();};const events=['pointerdown','pointermove','keydown','touchstart','wheel','input'];events.forEach(e=>window.addEventListener(e,activity,{passive:true,capture:true}));const check=()=>{if(Date.now()-last.current>=AWAY_IDLE_MS)setState(s=>({...s,locked:true}));};const timer=setInterval(check,1000);document.addEventListener('visibilitychange',check);return()=>{clearInterval(timer);events.forEach(e=>window.removeEventListener(e,activity,true));document.removeEventListener('visibilitychange',check);};},[enabled,state.eligible,state.locked]);
 const visible=enabled&&isAwayStatus(state.status)&&state.locked&&!alertActive;
 useEffect(()=>{if(visible)button.current?.focus();},[visible]);
 if(!visible)return null;
 return createPortal(<div role="dialog" aria-modal="true" aria-label="Pathfinder away mode" onKeyDown={e=>{if(e.key==='Tab'){e.preventDefault();button.current?.focus();}}} style={{position:'fixed',inset:0,zIndex:190,background:'#050a12',display:'grid',placeItems:'center'}}><button ref={button} type="button" aria-label="Unlock Pathfinder" title="Tap or click logo to unlock" onClick={()=>{last.current=Date.now();setState(s=>({...s,locked:false}));}} style={{background:'transparent',border:0,cursor:'pointer',padding:24,maxWidth:'80vw'}}><img src="/black-point-shield.webp" alt="Black Point — tap to unlock" style={{width:'min(42vw, 320px)',maxHeight:'60dvh',objectFit:'contain'}}/></button></div>,document.body);
}
