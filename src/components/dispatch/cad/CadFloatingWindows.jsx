import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Map, RadioTower, Minus, Maximize2, Minimize2, X, Grip } from 'lucide-react';
import {useMobileFieldLayout} from '@/hooks/useMobileFieldLayout';
import { clampCadWindow, initialCadWindow } from '@/lib/cadWindowModel';
import './cad-floating-windows.css';

const labels={map:'Live map & navigation',dispatch:'Dispatch workstation'};
const icons={map:Map,dispatch:RadioTower};
function viewport(){return {width:document.documentElement.clientWidth||window.innerWidth,height:window.innerHeight}}
function CadWindow({entry,active,onRaise,onClose,onMinimize,onMaximize,children}){
 const {id,minimized,maximized,order}=entry;
 const title=labels[id],Icon=icons[id];
 const [size,setSize]=useState(()=>viewport());
 const [bounds,setBounds]=useState(()=>{const v=viewport();return initialCadWindow(id,v.width,v.height)});
 const gesture=useRef(null);
 const titleRef=useRef(null);
 useEffect(()=>{if(!minimized&&active)titleRef.current?.focus({preventScroll:true})},[minimized]);
 useEffect(()=>{
  const resize=()=>{const v=viewport();setSize(v);setBounds(b=>clampCadWindow(b,v.width,v.height))};
  window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);
 },[]);
 const mobileField=useMobileFieldLayout();
 const compact=mobileField||size.width<760||size.height<430;
 const full=maximized||compact;
 function begin(e,mode){
  if(full||e.button!==0||e.target.closest('button'))return;
  e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
  gesture.current={mode,x:e.clientX,y:e.clientY,start:bounds};
 }
 function move(e){
  const g=gesture.current;if(!g)return;
  const dx=e.clientX-g.x,dy=e.clientY-g.y,b=g.start;
  setBounds(clampCadWindow(g.mode==='move'?{...b,left:b.left+dx,top:b.top+dy}:{...b,width:b.width+dx,height:b.height+dy},size.width,size.height));
 }
 function end(){gesture.current=null;}
 const pointer={onPointerMove:move,onPointerUp:end,onPointerCancel:end,onLostPointerCapture:end};
 return <section role="dialog" aria-label={title} aria-modal={false} data-cad-window={id} data-focused={active} data-full={full} hidden={minimized} onPointerDown={onRaise} onFocusCapture={onRaise}
   className="pf-window" style={{...(full?{left:0,top:0,width:size.width,height:size.height}:bounds),zIndex:1600+order}}>
   <header ref={titleRef} tabIndex={-1} className="pf-window-titlebar" onPointerDown={e=>begin(e,'move')} {...pointer} onDoubleClick={e=>{if(!compact&&!e.target.closest('button'))onMaximize()}}>
     <div className="pf-window-title"><Icon size={18}/><strong>{title}</strong>{!full&&<Grip size={15} className="pf-window-grip"/>}</div>
     <div className="pf-window-controls">
       <button type="button" title="Minimize window" aria-label={'Minimize '+title} onClick={onMinimize}><Minus size={18}/></button>
       {!compact&&<button type="button" title={maximized?'Restore window':'Maximize window'} aria-label={(maximized?'Restore ':'Maximize ')+title} onClick={onMaximize}>{maximized?<Minimize2 size={17}/>:<Maximize2 size={17}/>}</button>}
       <button type="button" className="pf-window-close" title="Close window" aria-label={'Close '+title} onClick={onClose}><X size={19}/></button>
     </div>
   </header>
   <div className="pf-window-body">{children}</div>
   {!full&&<div className="pf-window-resize" aria-hidden="true" onPointerDown={e=>begin(e,'resize')} {...pointer}/>}
 </section>;
}
export default function CadFloatingWindows({windows,active,onRaise,onClose,onMinimize,onMaximize,renderWindow}){
 if(!windows.length)return null;
 return createPortal(<>
  {windows.map(entry=><CadWindow key={entry.id} entry={entry} active={active===entry.id&&!entry.minimized}
    onRaise={()=>onRaise(entry.id)} onClose={()=>onClose(entry.id)} onMinimize={()=>onMinimize(entry.id)} onMaximize={()=>onMaximize(entry.id)}>
    {renderWindow(entry,active===entry.id&&!entry.minimized)}
  </CadWindow>)}
  {(windows.length>1||windows.some(entry=>entry.minimized))&&<nav className="pf-window-dock" aria-label="Switch CAD windows">
    {windows.map(entry=>{const Icon=icons[entry.id];return <button key={entry.id} type="button" aria-pressed={active===entry.id&&!entry.minimized} onClick={()=>onRaise(entry.id)}><Icon size={16}/>{labels[entry.id]} {entry.minimized&&<Maximize2 size={14}/>}</button>})}
  </nav>}
 </>,document.body);
}
