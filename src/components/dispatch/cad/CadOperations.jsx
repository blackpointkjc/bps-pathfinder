import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, ArrowRight, ArrowUpRight, Clock, Crosshair, FileText, List, Map as MapIcon, MapPin, Phone, Plus, RadioTower, RefreshCw, Search, Shield, Users, X } from 'lucide-react';
import { cadAgeLabel, cadAgeMinutes, cadAnchor, cadPriority, cadReferenceValue } from '@/lib/cadOperationalStatus';
import { assignedCadUnitIds, isOpenIncident } from '@/lib/cadWorkspaceModel';
import { unitDutyLabel, unitPresence, unitOpenCalls } from '@/lib/cadUnitPresentation';
import { buildCadDeck, deckQueue, deckAssignedUnits } from '@/lib/cadDeckModel';

const TacticalCommandMap = lazy(() => import('../TacticalCommandMap'));
const code={critical:'P1',high:'P2',medium:'P3',low:'P4'};
const name=unit=>[unit?.rank,unit?.last_name].filter(Boolean).join(' ')||unit?.full_name||'Officer';
const key=call=>String(call?.id||'');
const displayTime=call=>{const time=cadAnchor(call);return time?new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(time)+' ET':'Not recorded'};
const status=call=>isOpenIncident(call)?call.status||'Reported':'Closed';
export default function CadOperations({ calls=[], units=[], propertyIds=new Set(), loading=false, propertyLog={}, rosterLoading=false, rosterError='', lastRosterVerifiedAt, rateLimited=false, onOpenCall, onOpenUnit, onMap, onDispatch, onDispatchCall, onNewIncident, onRefresh, dispatchAllowed=false }) {
 const [scope,setScope]=useState('property');
 const [filter,setFilter]=useState('all');
 const [query,setQuery]=useState('');
 const [unitSearch,setUnitSearch]=useState('');
 const [panel,setPanel]=useState('calls');
 const [selectedId,setSelectedId]=useState(null);
 const [mapOpen,setMapOpen]=useState(false);
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const interval=setInterval(()=>setNow(Date.now()),15000);return()=>clearInterval(interval)},[]);
 const deck=useMemo(()=>buildCadDeck(calls,propertyLog.rows||[],propertyIds,units,cadPriority),[calls,propertyLog.rows,propertyIds,units]);
 const lanes=useMemo(()=>deckQueue(deck,scope,filter,query,cadPriority),[deck,scope,filter,query]);
 const selected=deck.live.find(c=>key(c)===selectedId)||deck.property.find(c=>key(c)===selectedId);
 const assigned=selected?deckAssignedUnits(selected,units):[];
 const visibleUnits=useMemo(()=>units.filter(unit=>unit.live_location_hidden!==true),[units]);
 const roster=deck.roster.filter(u=>[u.unit_number,name(u),unitDutyLabel(u),unitPresence(u)].join(' ').toLowerCase().includes(unitSearch.toLowerCase().trim()));
 const chooseCall=call=>{setSelectedId(key(call));setPanel('incident');setMapOpen(false)};
 const chooseScope=value=>{setScope(value);setFilter('all');setPanel('calls');setMapOpen(false)};
 const statFilter=value=>{setScope(value==='pending'?'property':'all');setFilter(value);setPanel('calls');setMapOpen(false)};
 const knownRoster=lastRosterVerifiedAt||units.length>0;
 const showTactical=()=>{setMapOpen(true);setPanel('map')};
 const closeTactical=()=>{setMapOpen(false);setPanel(selected?'incident':'calls')};
 return <div className="pf-deck-deck" data-panel={panel} data-map-open={mapOpen} data-selected={Boolean(selected)}>
  <div className="pf-deck-deck-heading">
    <div className="pf-deck-deck-title"><RadioTower size={21}/><div><h1>CAD command center</h1><span>{rateLimited?'Feed delayed · last received data':loading?'Connecting to CAD feed…':'Computer-aided dispatch'}</span></div></div>
    <div className="pf-deck-deck-actions">
      <button type="button" onClick={onMap}><MapIcon size={16}/> Map window <ArrowUpRight size={13}/></button>
      {dispatchAllowed&&<button type="button" onClick={onDispatch}><RadioTower size={16}/> Dispatch window <ArrowUpRight size={13}/></button>}
      <button type="button" onClick={onRefresh||propertyLog.refresh} disabled={propertyLog.refreshing}><RefreshCw size={15}/><span>Refresh</span></button>
      {dispatchAllowed&&<button type="button" className="pf-deck-new" onClick={onNewIncident}><Plus size={17}/> New incident</button>}
    </div>
  </div>
  <div className="pf-deck-metrics" aria-label="Live workload">
    <button type="button" onClick={()=>statFilter('active')} data-tone="blue"><Activity size={19}/><span><small>Live incidents</small><b>{(loading||rateLimited)&&!deck.live.length?'—':deck.live.length}</b></span></button>
    <button type="button" onClick={()=>statFilter('pending')} data-tone="amber"><List size={19}/><span><small>Property awaiting assignment</small><b>{(loading||rateLimited)&&!deck.live.length?'—':deck.pending.length}</b></span></button>
    <button type="button" onClick={()=>statFilter('urgent')} data-tone="red"><AlertTriangle size={19}/><span><small>Priority 1 / 2</small><b>{(loading||rateLimited)&&!deck.live.length?'—':deck.urgent.length}</b></span></button>
    <button type="button" onClick={()=>{setUnitSearch('Available');setMapOpen(false);setPanel('units')}} data-tone="green"><Shield size={19}/><span><small>Available units</small><b>{knownRoster?deck.unitSummary.ready:'—'}</b></span></button>
    <button type="button" onClick={()=>{setUnitSearch('');setMapOpen(false);setPanel('units')}} data-tone="blue"><Users size={19}/><span><small>Signed-in units</small><b>{knownRoster?deck.roster.length:'—'}</b></span></button>
  </div>
  <div className="pf-deck-panel-tabs" role="group" aria-label="Operations panels">
    {[['calls','Incidents',List],['map','Map',MapIcon],['incident','Details',FileText],['units','Units',Users]].map(([id,label,Icon])=><button key={id} type="button" aria-pressed={panel===id} onClick={()=>{if(id==='map')showTactical();else{setMapOpen(false);setPanel(id)}}}><Icon size={15}/>{label}</button>)}
  </div>
  <div className="pf-deck-deck-grid">
   <section className="pf-deck-queue pf-deck-pane" aria-label="Incident queues">
    <header className="pf-deck-pane-head"><div><h2>Incident queue</h2><small>{scope==='property'?'Open property calls + last 12h closed':scope==='agency'?'Active government agency calls':'All current calls and property history'}</small></div>{query&&<button type="button" aria-label="Clear incident search" onClick={()=>setQuery('')}><X size={16}/></button>}</header>
    <div className="pf-deck-queue-controls">
      <div className="pf-deck-source-tabs" role="group" aria-label="Call source">
        <button type="button" aria-pressed={scope==='property'} onClick={()=>chooseScope('property')}>Property <b>{deck.property.length}</b></button>
        <button type="button" aria-pressed={scope==='agency'} onClick={()=>chooseScope('agency')}>Government Agency <b>{deck.agency.length}</b></button>
        <button type="button" aria-pressed={scope==='all'} onClick={()=>chooseScope('all')}>All</button>
      </div>
      <div className="pf-deck-search"><Search size={15}/><input aria-label="Search incidents" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Incident, reference or address"/></div>
      <div className="pf-deck-filter" role="group" aria-label="Incident status filter">{[['all','All'],['pending','Awaiting'],['active','Active'],['urgent','P1 / P2']].map(([id,label])=><button type="button" key={id} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</button>)}</div>
    </div>
    <div className="pf-deck-pane-scroll" tabIndex={0}>
      {scope!=='agency'&&propertyLog.error&&<div className="pf-deck-notice" role="status">{propertyLog.error}</div>}
      {lanes.filter(l=>l.rows.length||l.id==='pending'&&scope!=='agency'&&(filter==='all'||filter==='pending')).map(lane=><section className={'pf-deck-lane pf-deck-lane-'+lane.id} key={lane.id}><h3><span>{lane.label}</span><b>{lane.rows.length}</b></h3>
       {lane.rows.map(call=>{const priority=cadPriority(call),open=isOpenIncident(call);return <button className="pf-deck-incident-row" type="button" key={key(call)} data-priority={priority} data-closed={!open} aria-pressed={selectedId===key(call)} aria-label={'Select incident '+cadReferenceValue(call)+' · '+(call.incident||'Call for service')} onClick={()=>chooseCall(call)}>
        <div className="pf-deck-row-top"><span className="pf-deck-priority" data-priority={priority}>{code[priority]}</span><strong>{call.incident||'Call for service'}</strong><time>{open&&cadAnchor(call)?cadAgeLabel(cadAgeMinutes(call,now)):''}</time></div>
        <div className="pf-deck-row-address"><MapPin size={13}/>{call.location||'Location pending'}</div>
        <div className="pf-deck-row-meta"><span>{cadReferenceValue(call)}</span><span>{status(call)}</span>{assignedCadUnitIds(call).length>0&&<span>{assignedCadUnitIds(call).length} unit(s)</span>}</div>
        {call.hazards&&<small className="pf-deck-hazard"><AlertTriangle size={13}/> Safety alert</small>}
       </button>})}
       {!lane.rows.length&&<p className="pf-deck-empty">{loading?'Loading incidents…':'No calls waiting for assignment.'}</p>}
      </section>)}
      {!lanes.some(l=>l.rows.length)&&!(scope!=='agency'&&(filter==='pending'||filter==='all'))&&<p className="pf-deck-empty">{loading||propertyLog.loading?'Loading incident feed…':'No incidents match this view.'}</p>}
    </div>
   </section>
   <div className="pf-deck-center" aria-label="Incident and tactical map workspace">
   <section className="pf-deck-detail pf-deck-pane" aria-label="Selected incident details" aria-hidden={mapOpen||panel!=='incident'} inert={mapOpen?'':undefined}>
    <header className="pf-deck-pane-head"><div><h2>Incident details</h2><small>{selected?cadReferenceValue(selected):'Select a call to inspect'}</small></div><div className="pf-deck-center-actions"><button type="button" onClick={showTactical}><MapIcon size={16}/> View tactical map</button>{selected&&<button type="button" aria-label="Clear selected incident" onClick={()=>{setSelectedId(null);setMapOpen(false);setPanel('calls')}}><X size={15}/></button>}</div></header>
    {selected?<><div className="pf-deck-detail-body">
       <div className="pf-deck-detail-main"><span className="pf-deck-priority" data-priority={cadPriority(selected)}>{code[cadPriority(selected)]}</span><div><h3>{selected.incident||'Call for service'}</h3><p><MapPin size={15}/>{selected.location||'Location pending'}</p></div><span className="pf-deck-detail-status">{status(selected)}</span></div>
       <dl className="pf-deck-facts"><div><dt>Received</dt><dd>{displayTime(selected)}</dd></div><div><dt>Assigned</dt><dd>{assigned.length} unit{assigned.length!==1?'s':''}</dd></div><div><dt>Reference</dt><dd>{cadReferenceValue(selected)}</dd></div>{selected.agency&&<div><dt>Agency</dt><dd>{selected.agency}</dd></div>}{selected.zone&&<div><dt>Zone / beat</dt><dd>{selected.zone}</dd></div>}{selected.cross_street&&<div><dt>Cross street</dt><dd>{selected.cross_street}</dd></div>}{selected.time_dispatched&&<div><dt>Dispatched</dt><dd>{displayTime({time_received:selected.time_dispatched})}</dd></div>}{selected.time_on_scene&&<div><dt>On scene</dt><dd>{displayTime({time_received:selected.time_on_scene})}</dd></div>}{selected.disposition&&<div><dt>Disposition</dt><dd>{selected.disposition}</dd></div>}</dl>
       {assigned.length>0&&<p className="pf-deck-assigned">{assigned.map(u=>u.label).join(' · ')}</p>}
       {selected.hazards&&<p className="pf-deck-hazard"><AlertTriangle size={15}/> {selected.hazards}</p>}
       <div className="pf-deck-narrative"><h4>Incident narrative</h4><p>{(typeof selected.description==='string'&&selected.description)||(typeof selected.notes==='string'&&selected.notes)||'No narrative recorded.'}</p></div>
     </div><footer className="pf-deck-detail-actions">
       <button type="button" aria-label={'Open incident '+cadReferenceValue(selected)} onClick={()=>onOpenCall?.(selected)}><FileText size={16}/> Open incident record <ArrowRight size={16}/></button>
       {dispatchAllowed&&isOpenIncident(selected)&&deck.live.some(c=>key(c)===key(selected))&&<button type="button" className="pf-deck-new" onClick={()=>onDispatchCall?.(selected)}><RadioTower size={16}/> Manage / assign</button>}
     </footer></>:<div className="pf-deck-detail-empty"><FileText size={23}/><p>Select a queue entry or map marker to view its information.</p><button type="button" onClick={()=>{setMapOpen(false);setPanel('calls')}}>Browse incidents <ArrowRight size={15}/></button></div>}
   </section>
   <section className="pf-deck-map pf-deck-pane" aria-label="Live operations map">
    <header className="pf-deck-pane-head"><div><h2>Live operations map</h2><small>{selected?cadReferenceValue(selected):'Incident and unit locations'}</small></div><div className="pf-deck-center-actions">{mapOpen?<button type="button" onClick={closeTactical}><X size={16}/> {selected?'Back to incident':'Close tactical map'}</button>:<button type="button" onClick={()=>{setMapOpen(false);setPanel('incident')}}><FileText size={16}/> Incident details</button>}</div></header>
    <div className="pf-deck-map-content">{(mapOpen||panel!=='incident')&&<Suspense fallback={<div className="pf-deck-empty" role="status">Loading tactical map…</div>}><TacticalCommandMap calls={deck.live} units={visibleUnits} selectedCall={selected||null} onCallClick={chooseCall}/></Suspense>}</div>
    <div className="pf-deck-map-footer"><span><MapPin size={14}/> {deck.live.length} live incident{deck.live.length!==1?'s':''}</span></div>
   </section>
   </div>
   <section className="pf-deck-units pf-deck-pane" aria-label="Signed-in unit status">
    <header className="pf-deck-pane-head"><div><h2>Unit status</h2><small>{rosterError?'Roster unavailable / last confirmed':rosterLoading?'Checking unit status…':deck.roster.length+' signed in'}</small></div></header>
    <div className="pf-deck-unit-summary"><span data-tone="green"><b>{knownRoster?deck.unitSummary.ready:'—'}</b> Ready</span><span data-tone="blue"><b>{knownRoster?deck.unitSummary.assigned:'—'}</b> Assigned</span><span data-tone="muted"><b>{knownRoster?deck.unitSummary.unavailable:'—'}</b> Other</span></div>
    <div className="pf-deck-search pf-deck-unit-search"><Search size={15}/><input aria-label="Find unit" placeholder="Unit, name or status" value={unitSearch} onChange={e=>setUnitSearch(e.target.value)}/>{unitSearch&&<button type="button" onClick={()=>setUnitSearch('')} aria-label="Clear unit search"><X size={15}/></button>}</div>
    <div className="pf-deck-pane-scroll" tabIndex={0}>{roster.map(unit=>{const presence=unitPresence(unit),duty=unitDutyLabel(unit),open=unitOpenCalls(unit,deck.live);return <button key={unit.id||unit.email} className="pf-deck-unit-row" type="button" onClick={()=>onOpenUnit?.(unit)}><span className="pf-deck-unit-number">{unit.unit_number||'—'}</span><span className="pf-deck-unit-info"><strong>{name(unit)}</strong><small>{open.length?open.length+' active assignment'+(open.length!==1?'s':''):presence==='stale'?'Last connection stale':duty}</small><span data-presence={presence} data-duty={duty.toLowerCase()}><i/>{duty} · {presence}</span></span><ArrowUpRight size={14}/></button>})}
     {!roster.length&&<p className="pf-deck-empty">{rosterLoading?'Loading units…':unitSearch?'No units match this filter.':'No signed-in units reported.'}</p>}
    </div>
   </section>
  </div>
 </div>;
}
