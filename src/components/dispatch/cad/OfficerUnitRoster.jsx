import {compactLastSeen,sortUnitRoster,unitDutyLabel,unitPresence,unitRosterSummary} from '@/lib/cadUnitPresentation';
import {cadDisplayUnitState} from '@/lib/cadWorkspaceModel';
import './officer-unit-roster.css';
const key=u=>String(u.id||u.email||u.unit_number);
export default function OfficerUnitRoster({units,now,selected,onSelect,loading}){
 const counts=unitRosterSummary(units);
 return <>
  <div className="pf-roster-summary" aria-label="Unit availability summary">
   <div data-tone="ready"><strong>{counts.ready}</strong><span>Available</span></div>
   <div data-tone="active"><strong>{counts.assigned}</strong><span>Assigned / busy</span></div>
   <div data-tone="offline"><strong>{counts.unavailable}</strong><span>Unavailable</span></div>
  </div>
  <div className="cc-scroll pf-roster-list" role="region" aria-label="Unit roster" tabIndex={0}>
   {sortUnitRoster(units).map(u=>{
    const presence=unitPresence(u),state=cadDisplayUnitState(u),duty=unitDutyLabel(u);
    const name=[u.rank,u.last_name].filter(Boolean).join(' ')||u.full_name||'Officer';
    const stamp=u.last_update||u.last_updated;
    return <button type="button" key={key(u)} className="pf-roster-card" aria-label={'Unit '+(u.unit_number||'not recorded')+' · '+name+' · '+duty+' · '+presence} data-duty={String(u.status||'').toLowerCase()} data-state={state} aria-pressed={selected===key(u)} onClick={()=>onSelect(key(u))}>
      <span className="pf-roster-id">{u.unit_number||'—'}</span>
      <span className="pf-roster-info"><strong>{name}</strong><span className="pf-roster-sub"><span className="pf-roster-duty">{duty}</span>{u.dispatch_hold_new_calls&&<span className="pf-roster-hold">On hold</span>}</span></span>
      <span className="pf-roster-connection" data-presence={presence}><span><i aria-hidden="true"/>{presence==='online'?'Online':presence==='stale'?'Stale':'Offline'}</span><time dateTime={stamp||undefined} title={stamp?'Last recorded contact: '+stamp:'No contact timestamp'}>{compactLastSeen(stamp,now)}</time></span>
    </button>;
   })}
   {!units.length&&<p className="cc-empty">{loading?'Loading roster…':'No officers currently signed in'}</p>}
  </div>
 </>;
}
