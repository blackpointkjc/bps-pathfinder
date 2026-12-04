import {mapOfficerName} from '@/lib/mapUnitGrouping';
import {mapUnitLabel,mapUnitStatus} from '@/lib/mapUnitStatus';
export default function MapUnitGroupDetails({members=[],onNavigate}){
 return <div className="min-w-[215px] max-h-[270px] overflow-y-auto space-y-2">
  {members.map(unit=><div key={unit.id||unit.user_id||unit.officer_email||unit.unit_number} className="rounded-md border border-slate-300 bg-slate-50 p-2 text-slate-900">
   <div className="flex items-center gap-2"><span className="rounded bg-slate-900 px-2 py-1 text-xs font-black text-white">{mapUnitLabel(unit.unit_number||unit.unitName,unit.self?'YOU':'UNIT')}</span><strong className="text-xs">{mapOfficerName(unit)}{unit.self?' (You)':''}</strong></div>
   <div className="mt-1 flex items-center gap-2 text-xs"><i aria-hidden="true" style={{background:mapUnitStatus(unit.status).color}} className="h-2.5 w-2.5 rounded-full border border-slate-600"/>{unit.status||'Status unknown'}</div>
   {unit.location_state==='last_known'||unit.connection_stale?<p className="mt-1 text-[11px] font-semibold text-amber-800">Last known / connection stale</p>:null}
   {unit.current_call_info&&<p className="mt-1 text-[11px] text-slate-700">{unit.current_call_info}</p>}
   {onNavigate&&!unit.self&&<button type="button" onClick={()=>onNavigate(unit)} className="mt-2 rounded bg-blue-700 px-2 py-1 text-xs font-bold text-white">Navigate to unit</button>}
  </div>)}
 </div>;
}
