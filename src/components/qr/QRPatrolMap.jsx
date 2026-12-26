import {useEffect,useMemo,useState,useRef} from 'react';
import {MapContainer,Marker,Popup,Circle,useMap} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {MapPin,LocateFixed,Clock,AlertTriangle} from 'lucide-react';
import PathfinderTileLayer from '@/components/map/PathfinderTileLayer';
import {mappedScanRows,scanPointGroups,scanGpsLabel} from '@/lib/qrScanLocation';
const colors={success:'#15803d',duplicate:'#b45309',rejected:'#b91c1c'};
const colorFor=scan=>scan.scan_status==='success'?colors.success:scan.scan_status==='duplicate'?colors.duplicate:colors.rejected;
const timeLabel=scan=>{const d=new Date(scan.scanned_at);return Number.isFinite(d.getTime())?d.toLocaleTimeString([], {hour:'numeric',minute:'2-digit',second:'2-digit'}):scan.scanned_time||'Time unavailable';};
function ScanMapViewport({groups,chosen,reset}){
 const map=useMap();
 const groupKey=groups.map(g=>g.key).join('|');
 useEffect(()=>{
  if(!groups.length)return;
  map.invalidateSize();
  if(groups.length===1)map.setView([groups[0].lat,groups[0].lng],18);
  else map.fitBounds(groups.map(g=>[g.lat,g.lng]),{padding:[28,28],maxZoom:18});
 },[map,groupKey,reset]);
 useEffect(()=>{if(chosen?.pin)map.setView([chosen.pin.lat,chosen.pin.lng],Math.max(map.getZoom(),18));},[map,chosen?.id,chosen?.pin?.lat,chosen?.pin?.lng]);
 useEffect(()=>{
  if(typeof ResizeObserver==='undefined')return;
  const observer=new ResizeObserver(()=>map.invalidateSize({pan:false}));
  observer.observe(map.getContainer());return ()=>observer.disconnect();
 },[map]);
 return null;
}
function ScanMarker({group,selected,onSelect,numbers}){
 const ref=useRef(null);
 const last=group.scans[group.scans.length-1],active=group.scans.some(s=>s.id===selected);
 const number=group.scans.length>1?group.scans.length:numbers.get(last.id);
 const col=group.scans.some(s=>s.scan_status!=='success'&&s.scan_status!=='duplicate')?colors.rejected:group.scans.some(s=>s.scan_status==='duplicate')?colors.duplicate:colorFor(last);
 const icon=useMemo(()=>L.divIcon({className:'qr-patrol-map-marker',html:'<div style="width:30px;height:30px;display:flex;align-items:center;justify-content:center;border:2px solid white;box-shadow:0 2px 6px #1119;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:'+col+';color:#fff;font-size:12px;font-weight:800"><span style="transform:rotate(45deg)">'+number+'</span></div>',iconSize:[30,30],iconAnchor:[15,29],popupAnchor:[0,-31]}),[number,col]);
 useEffect(()=>{if(active&&ref.current)ref.current.openPopup();},[active]);
 return <Marker ref={ref} position={[group.lat,group.lng]} icon={icon} zIndexOffset={active?1000:0} eventHandlers={{click:()=>onSelect(last.id)}}><Popup maxWidth={260}><div className="max-h-44 space-y-2 overflow-y-auto">{group.scans.map(s=><div key={s.id} className="border-b pb-2 last:border-0 last:pb-0"><p className="font-semibold">{s.checkpoint_name_snapshot||'Checkpoint scan'}</p><p>{timeLabel(s)} · {String(s.scan_status||'scan').replaceAll('_',' ')}</p><p>{scanGpsLabel(s)}{s.pending_sync?' · pending sync':''}</p>{s.gps_captured_at&&<p className="text-xs">GPS captured {timeLabel({scanned_at:s.gps_captured_at})}</p>}<p className="font-mono text-xs">{s.pin.lat.toFixed(6)}, {s.pin.lng.toFixed(6)}</p></div>)}</div></Popup></Marker>;
}
export default function QRPatrolMap({scans=[],title='Patrol scan locations',client=false,initialSelected=null,compact=false}){
 const rows=useMemo(()=>mappedScanRows(scans,{client}),[scans,client]);
 const mapped=rows.filter(s=>s.pin),groups=useMemo(()=>scanPointGroups(rows),[rows]);
 const numbers=new Map(mapped.map((s,i)=>[s.id,i+1]));
 const [selected,setSelected]=useState(initialSelected),[reset,setReset]=useState(0);
 const [online,setOnline]=useState(()=>typeof navigator==='undefined'||navigator.onLine);
 useEffect(()=>{const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return ()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
 const chosen=mapped.find(s=>s.id===selected);
 useEffect(()=>{if(initialSelected)setSelected(initialSelected);},[initialSelected]);
 const missing=rows.length-mapped.length;
 return <section aria-label={title} className="min-w-0 overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-900">
  <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5"><div className="flex min-w-0 items-center gap-2"><MapPin className="h-4 w-4 shrink-0 text-blue-700"/><div><h2 className="text-sm font-semibold">{title}</h2><p className="text-xs text-slate-600">{mapped.length} mapped · {missing} without GPS</p></div></div>{groups.length>0&&<button type="button" onClick={()=>{setSelected(null);setReset(n=>n+1);}} className="inline-flex min-h-9 items-center gap-1 rounded-md border border-slate-300 px-2 text-xs font-semibold"><LocateFixed className="h-4 w-4"/> Fit all pins</button>}</header>
  {groups.length>0?<>{!online&&<p className="border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">Offline: map tiles may be unavailable, but recorded scan pins and coordinates are retained.</p>}<div className={`relative isolate w-full bg-slate-200 ${compact?'h-[240px] sm:h-[300px]':'h-[280px] sm:h-[400px]'}`}><MapContainer center={[groups[0].lat,groups[0].lng]} zoom={17} maxZoom={20} scrollWheelZoom={false} style={{height:'100%',width:'100%'}}><PathfinderTileLayer theme="day"/><ScanMapViewport groups={groups} chosen={chosen} reset={reset}/>{chosen?.pin?.accuracy>0&&<Circle center={[chosen.pin.lat,chosen.pin.lng]} radius={chosen.pin.accuracy} pathOptions={{color:'#2563eb',fillOpacity:0.10,weight:1}}/>}{groups.map(group=><ScanMarker key={group.key} group={group} selected={selected} onSelect={setSelected} numbers={numbers}/>)}</MapContainer></div>
  <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-slate-200 px-3 py-2 text-[11px] text-slate-600"><span>● <span className="text-green-700">Successful</span></span><span>● <span className="text-amber-800">Duplicate</span></span>{!client&&<span>● <span className="text-red-700">Rejected</span></span>}<span>Numbers identify scans; overlapping pins show a count.</span></div></>:<div className="flex min-h-24 items-center justify-center gap-2 px-4 py-5 text-sm text-slate-600"><AlertTriangle className="h-4 w-4 shrink-0"/>{rows.length?'No scans have recorded GPS coordinates.':'No scan locations for this selection.'}</div>}
  {rows.length>0&&<div className="max-h-48 divide-y overflow-auto border-t border-slate-200">{rows.map(s=><button key={s.id} type="button" disabled={!s.pin} onClick={()=>setSelected(s.id)} className={`flex w-full items-center gap-2 px-3 py-2 text-left text-xs ${selected===s.id?'bg-blue-50':'bg-white'} ${s.pin?'hover:bg-slate-50':'opacity-70'}`}><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 font-bold text-slate-700">{s.pin?numbers.get(s.id):'—'}</span><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{s.checkpoint_name_snapshot||'Checkpoint scan'}</span><span className="block text-slate-500">{scanGpsLabel(s)}{s.pending_sync?' · pending sync':''}</span></span><span className="inline-flex shrink-0 items-center gap-1 text-slate-600"><Clock className="h-3 w-3"/>{timeLabel(s)}</span></button>)}</div>}
 </section>;
}
