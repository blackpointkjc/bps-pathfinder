import {callZoneLabel} from '@/utils/districtLookup';
import CadHeaderActions from './CadHeaderActions';
import {formatEasternDateTime} from '@/lib/easternTime';
import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import { MessageSquare, Search, X, Plus, PanelRightClose, PanelRightOpen, ChevronDown, ChevronRight, RefreshCw, Maximize, Minimize, Pin, PinOff} from 'lucide-react';
import CommandIncidentDetails from '../CommandIncidentDetails';
import CadIncidentComments from './CadIncidentComments';
import {cadUnitAvailable,cadAgeLabel} from '@/lib/cadOperationalStatus';
import {splitCadIncidents,isFieldInitiated,cadDisplayUnitState,isOpenIncident,assignedCadUnitIds,isVerifiedPropertyCall,recentPropertyRows} from '@/lib/cadWorkspaceModel';
import './unified-cad-grid.css';
import OfficerUnitRoster from './OfficerUnitRoster';
import {unitPlatoonLabel,unitDutyLabel,unitOpenCalls,signedInCommandUnits} from '@/lib/cadUnitPresentation';

const TacticalCommandMap=lazy(()=>import('../TacticalCommandMap'));

const unitKey=u=>String(u.id||u.email||u.unit_number);
const available=u=>cadUnitAvailable(u)&&cadDisplayUnitState(u)==='available';
const stateCode={available:'AV',dispatched:'AS',enroute:'ENRT','on scene':'ARRVD',busy:'BUSY',distress:'SOS','out of service':'OOS',offline:'OFF',stale:'STALE',hold:'HOLD'};
const unitStatusLabel=(u,state)=>({available:'Available',dispatched:'Dispatched',enroute:'En route','on scene':'On scene',busy:'Busy',distress:'Distress','out of service':'Out of service',offline:'Offline',stale:'Connection stale',hold:'On hold'}[state]||assignmentStatus(u.status||state));
const age=(value,now)=>{const t=Date.parse(value||'');return Number.isFinite(t)&&t<=now?cadAgeLabel((now-t)/60000):'—';};
const assignmentStatus=value=>String(value||"Status unavailable").replace(/_/g," ").replace(/\b\w/g,ch=>ch.toUpperCase());
const name=u=>[u.rank,u.last_name].filter(Boolean).join(' ')||u.full_name||'Officer';
export default function UnifiedCadGrid({calls=[],allCalls=[],units=[],loading,rosterLoading,rosterError,onRetryRoster,detail,onOpen,onClose,onDispatch,onMap,onPriority,onClear,canChangePriority,canClear,canManage,priorityOf,priorities,identifierOf,incidentOf,elapsedOf,callDistrict,working,onCreate,onRefresh,query,setQuery,agency,setAgency,showMap=true,onMapVisibility,screen,unitFilter='all',setUnitFilter,onReset,draft,draftOpen=false,onCloseDraft,officerMode=false,monitoredIds=[],onTogglePin,standaloneMonitor,onToggleMonitor,dutyControl,emergencyControl,propertyIds=new Set(),propertyError,currentUser,selfAttachUser,propertyRows,propertyLoading,propertyRefreshing,propertyFetchedAt,propertyLogError,onPropertyRefresh}){
 const [view,setView]=useState('queues');
 const mapVisible=showMap&&!officerMode;
 const dispatchControls=canManage&&!officerMode;
 const [pendingExpanded,setPendingExpanded]=useState(false);
 const [unitSearch,setUnitSearch]=useState('');
 const [fieldOnly,setFieldOnly]=useState(false);
 const [tabs,setTabs]=useState(()=>detail?.id?[detail.id]:[]);
 const [draftSelected,setDraftSelected]=useState(draftOpen);
 const [collapsed,setCollapsed]=useState({});
 const [now,setNow]=useState(Date.now);
 const [unitDetail,setUnitDetail]=useState(null);
 const unitSearchRef=useRef(null),workspaceRef=useRef(null);
 const [fullscreen,setFullscreen]=useState(false),[fullscreenError,setFullscreenError]=useState('');
 useEffect(()=>{const update=()=>setFullscreen(document.fullscreenElement===document.documentElement);document.addEventListener('fullscreenchange',update);return()=>document.removeEventListener('fullscreenchange',update);},[]);
 const toggleFullscreen=async()=>{setFullscreenError('');try{if(document.fullscreenElement===document.documentElement)await document.exitFullscreen();else if(document.documentElement?.requestFullscreen)await document.documentElement.requestFullscreen();else throw Error('Full-screen is not available in this browser.');}catch(error){setFullscreenError(error.message||'Could not enter full-screen.');}};
 useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),15000);return()=>clearInterval(t);},[]);
 useEffect(()=>{if(detail?.id){setTabs(old=>old.includes(detail.id)?old:[...old,detail.id]);setView('incident');setDraftSelected(false);}},[detail?.id]);
 useEffect(()=>{if(draftOpen){setDraftSelected(true);setView('incident');}else setDraftSelected(false);},[draftOpen]);
 useEffect(()=>{if(screen==='units'){setView('units');unitSearchRef.current?.focus();}else if(screen==='incidents')setView('queues');},[screen]);
 const open=c=>{onOpen(c);setPendingExpanded(false);setDraftSelected(false);setView('incident');};
 const liveById=useMemo(()=>{const map=new Map(allCalls.map(c=>[c.id,c]));for(const c of propertyRows||[])map.set(c.id,c);if(detail?.id&&!map.has(detail.id))map.set(detail.id,detail);return map;},[allCalls,detail,propertyRows]);
 const openTabs=[...new Set([...tabs,...(detail?.id?[detail.id]:[])])].filter(id=>liveById.has(id)&&(isOpenIncident(liveById.get(id))||officerMode&&liveById.get(id)?.property_log));
 const closeTab=id=>{
  setTabs(old=>old.filter(x=>x!==id));
  if(detail?.id===id){const next=openTabs.filter(x=>x!==id).at(-1);if(next)open(liveById.get(next));else if(draftOpen){onClose();setDraftSelected(true);}else{onClose();setView('queues');}}
 };
 const selected=detail&&(isOpenIncident(detail)||officerMode&&detail.property_log)?detail:null;
 const editing=Boolean((!officerMode&&draftOpen)||selected);
 useEffect(()=>{if(draftOpen&&!selected)setDraftSelected(true);},[draftOpen,selected?.id]);
 useEffect(()=>{if(!editing&&['incident','comments'].includes(view))setView('queues');},[editing,view]);
 const myUnit=units.find(u=>[u.id,u.user_id,u.officer_id].some(id=>id&&String(id)===String(currentUser?.id))||currentUser?.email&&String(u.email||u.officer_email||'').toLowerCase()===String(currentUser.email).toLowerCase());
 const ownIds=[currentUser?.id,currentUser?.email,myUnit?.id,myUnit?.user_id,myUnit?.officer_id,myUnit?.active_officer_id,myUnit?.unit_number];
 const split=splitCadIncidents(calls,fieldOnly,officerMode?propertyIds:null,officerMode?ownIds:[]);
 const pending=officerMode&&propertyRows!==undefined?recentPropertyRows([...propertyRows,...calls.filter(c=>isOpenIncident(c)&&isVerifiedPropertyCall(c,propertyIds)).map(c=>{const prior=propertyRows.find(row=>row.id===c.id);return {...prior,...c,property_log:true,property_closed:false,property_read_only:false,property_record_available:true,property_names:c.pathfinder_property_names||prior?.property_names||[],property_assignments:assignedCadUnitIds(c).map(id=>{const previous=prior?.property_assignments?.find(a=>String(a.unit_id)===String(id));const u=units.find(u=>[u.id,u.user_id,u.active_officer_id,u.email].some(key=>key&&String(key)===String(id)));return previous?.active?previous:{unit_id:id,label:u?[u.unit_number?'Unit '+u.unit_number:'',name(u)].filter(Boolean).join(' '):'Assigned officer',status:'Attached',active:true};}).concat((prior?.property_assignments||[]).filter(a=>!a.active))};})],now):split.pending;
 const propertyLogIds=new Set(pending.map(c=>String(c.id)));
 const active=officerMode?calls.filter(c=>isOpenIncident(c)&&!propertyLogIds.has(String(c.id))):split.active;
 const roster=officerMode?signedInCommandUnits(units):units.filter(u=>(unitFilter==='all'||String(u.status||'').toLowerCase()===unitFilter)&&[u.unit_number,u.rank,u.last_name,u.full_name,u.email,u.status,u.platoon].join(' ').toLowerCase().includes(unitSearch.toLowerCase()));
 useEffect(()=>{if(unitDetail&&!roster.some(u=>unitKey(u)===unitDetail))setUnitDetail(null);},[unitDetail,roster]);
 const unitsById=useMemo(()=>{const map=new Map();for(const u of units)for(const id of [u.id,u.user_id,u.active_officer_id,u.unit_number,u.email])if(id!=null)map.set(String(id),u);return map;},[units]);
 const groups=[['Available',roster.filter(available)],['Assigned & busy',roster.filter(u=>!available(u)&&!['offline','stale','out of service','hold'].includes(cadDisplayUnitState(u)))],['Unavailable / offline',roster.filter(u=>!available(u)&&['offline','stale','out of service','hold'].includes(cadDisplayUnitState(u)))]];
 const officerRow = call => {
  const reference = identifierOf(call).value;
  const priority = priorityOf(call);
  const pinned = monitoredIds.includes(String(call.id));
  const canPin = onTogglePin && !call.property_read_only;
  const assignment = call.property_assignments?.map(item =>
   item.label + ' (' + (item.active ? '' : 'Previously attached · ') + assignmentStatus(item.status) + ')'
  ).join(' · ');
  const unitLabels = assignedCadUnitIds(call).map(id => unitsById.get(id)?.unit_number || 'Assigned unit');
  const property = call.property_log ? call.property_names?.join(' · ') || 'Monitored property' : '';
  const status = call.status || (call.property_closed ? 'Status unavailable' : 'Reported');
  return <div className="cad-incident-row" key={call.id} role="listitem">
   <button className="cad-incident-open" type="button" onClick={() => open(call)}
    aria-pressed={!draftSelected && selected?.id === call.id}
    data-priority={priority} data-closed={call.property_closed === true}>
    <span className="cad-incident-reference">
     <strong className="cad-incident-priority">{priorities[priority]?.label.split(' · ')[0] || 'P3'}</strong>
     <span><b>{reference}</b><time>{call.property_log ? formatEasternDateTime(call.time_received) + ' ET' : elapsedOf(call) || '—'}</time></span>
    </span>
    <span className="cad-incident-summary">
     <strong>{incidentOf(call)}</strong>
     <span>{call.location || 'Location pending'}</span>
     {call.hazards && <span className="cad-incident-hazard">⚠ {call.hazards}</span>}
    </span>
    <span className="cad-incident-response">
     <strong>{call.property_closed && !/^closed$/i.test(status) ? 'Closed · ' : ''}{status}</strong>
     {(property || call.agency) && <span>{[property, call.agency].filter(Boolean).join(' · ')}</span>}
     {assignment ? <span>{assignment}</span> : unitLabels.length > 0 ? <span>{unitLabels.join(' · ')}</span> : null}
     <span>Beat / zone: {callZoneLabel(call)}</span>
     {call.pathfinder_local_response && <span>Local response · Off GRAC</span>}
     {call.property_boundary_recovered && <span>Property boundary match</span>}
     {call.property_log && !call.property_record_available && <span>Source record unavailable</span>}
    </span>
   </button>
   {canPin && <button className="cad-incident-pin" type="button" aria-pressed={pinned}
    aria-label={(pinned ? 'Stop monitoring ' : 'Monitor ') + reference}
    title={pinned ? 'Stop monitoring' : 'Monitor incident'} onClick={() => onTogglePin(call.id)}>
    {pinned ? <PinOff size={15} /> : <Pin size={15} />}
   </button>}
  </div>;
 };
 const card=c=><div className="cc-call-wrap" key={c.id}><button type="button" className="cc-call" data-priority={c.property_closed?undefined:priorityOf(c)} data-property-closed={c.property_closed===true} aria-pressed={!draftSelected&&selected?.id===c.id} onClick={()=>open(c)}>
 <div className="cc-call-index"><b>{identifierOf(c).value}</b><time>{c.property_log?formatEasternDateTime(c.time_received)+' ET':elapsedOf(c)||'—'}</time><MessageSquare size={12}/></div>
 <div className="cc-call-body"><div className="cc-call-title"><em>{priorities[priorityOf(c)]?.label.split(' · ')[0]||'P3'}</em><strong>{incidentOf(c)}</strong></div><p>{c.location||'Location pending'}</p><small>{[c.agency,callZoneLabel(c)].filter(Boolean).join(' · ')}</small>{c.pathfinder_local_response&&<small>Local officer response · No longer on GRAC</small>}{c.property_log&&<div className="cc-property-summary"><span>{c.property_names?.join(' · ')||'Monitored property'}</span><strong data-closed={c.property_closed}>{c.property_closed&&!/^closed$/i.test(c.status||'')?'Closed · ':''}{c.status||'Status unavailable'}</strong><span>{c.property_assignments?.length?c.property_assignments.map(a=>a.label+' ('+(a.active?assignmentStatus(a.status):'Previously attached · '+assignmentStatus(a.status))+')').join(' · '):'No attached officers recorded'}</span>{c.property_boundary_recovered&&<small>Matched to property boundary · no saved alert</small>}{!c.property_record_available&&<small>Retained alert; source record unavailable</small>}</div>}{c.hazards&&<span className="cc-hazard" title={c.hazards}>⚠ {c.hazards}</span>}
 <div className="cc-call-tags">{!c.property_log&&assignedCadUnitIds(c).map(id=>{const u=unitsById.get(String(id));const state=u?cadDisplayUnitState(u):'unknown';return <small key={id} data-unit="true" data-state={state}>{u?.unit_number||'Unit'} {stateCode[state]||''}</small>})}{isFieldInitiated(c)&&<small>FIELD</small>}{!c.property_log&&!assignedCadUnitIds(c).length&&<small>{officerMode&&!isVerifiedPropertyCall(c,propertyIds)?(c.agency||'Outside agency')+' · '+(c.status||'Reported'):c.status||'New'}</small>}</div></div>
 {c.description&&<p className="cc-snippet">{c.description}</p>}</button>{officerMode&&onTogglePin&&!c.property_read_only&&<button type="button" className="cc-pin" aria-pressed={monitoredIds.includes(String(c.id))} aria-label={(monitoredIds.includes(String(c.id))?'Stop monitoring ':'Monitor ')+identifierOf(c).value} title={monitoredIds.includes(String(c.id))?'Stop monitoring':'Monitor this incident'} onClick={()=>onTogglePin(c.id)}>{monitoredIds.includes(String(c.id))?<PinOff size={14}/>:<Pin size={14}/>}</button>}</div>;
 const queue=(title,items,kind)=><section className={'cc-panel cc-'+kind} aria-label={title} data-queue-side={officerMode?(kind==='pending'?'property':'other'):undefined}><header><b>{title} ({kind==='pending'&&officerMode&&!items.length&&(propertyLoading||propertyLogError)?'—':items.length})</b>{officerMode&&kind==='pending'&&<button type="button" aria-pressed={pendingExpanded} onClick={()=>{setPendingExpanded(v=>!v);setView(pendingExpanded?'queues':'pending');}}>{pendingExpanded?'Restore':'Expand'}</button>}{!officerMode&&<button type="button" title="Refresh incidents" onClick={onRefresh}><RefreshCw size={12}/></button>}</header>{kind==='pending'&&dispatchControls&&<div className="cc-create"><button type="button" onClick={()=>{onCreate('dispatch');setDraftSelected(true);setView('incident')}}><Plus size={12}/> Incident</button><button type="button" onClick={()=>{onCreate('field');setDraftSelected(true);setView('incident')}}><Plus size={12}/> Field initiated</button></div>}{kind==='pending'&&officerMode&&<div className="cc-property-log-note">Newest first · Eastern time <button type="button" onClick={onPropertyRefresh} disabled={propertyRefreshing} aria-busy={!!propertyRefreshing} title={propertyFetchedAt?"Last verified: "+new Date(propertyFetchedAt).toLocaleTimeString("en-US",{timeZone:"America/New_York"})+" ET":"Refresh property incidents"}>{propertyRefreshing?"Refreshing…":"Refresh"}</button>{!propertyRefreshing&&propertyFetchedAt&&<small className="cc-property-verified">Updated {new Date(propertyFetchedAt).toLocaleTimeString("en-US",{timeZone:"America/New_York",hour:"numeric",minute:"2-digit"})} ET</small>}</div>}{kind==='active'&&officerMode&&<div className="cc-property-log-note">Regional agency feed <button type="button" onClick={onRefresh}>Refresh</button></div>}<div className="cc-scroll cc-call-list" role="region" aria-label={title+' list'} tabIndex={0}>{kind==='pending'&&(propertyLogError||propertyError)&&<p role="status" className="cc-empty">{propertyLogError||propertyError}</p>}{officerMode
  ? <div className="cad-incident-list" role="list" aria-label={title}>{items.map(officerRow)}</div>
  : items.map(card)}{!items.length&&<p className="cc-empty">{kind==='pending'&&officerMode?(propertyLoading?'Loading property incidents…':propertyLogError?'Unable to verify property incidents':'No property incidents in the last 12 hours'):loading?'Loading calls…':'No matching incidents'}</p>}</div></section>;
 const toggleMap=()=>{onMapVisibility?.(!showMap);if(!showMap)setView('map');else if(view==='map')setView('queues');};
 return <div ref={workspaceRef} className={'cc-workspace cc-workspace-v2'+(officerMode?' cc-officer-workspace cc-split-board':'')}>
  {!officerMode&&<div className="cc-toolbar"><label><Search size={14}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find incident · CAD number, address, type" aria-label="Search CAD incidents"/></label><select value={agency} onChange={e=>setAgency(e.target.value)} aria-label="Agency"><option value="all">All agencies</option>{[...new Set(allCalls.map(c=>c.agency).filter(Boolean))].sort().map(a=><option key={a}>{a}</option>)}</select><button type="button" aria-pressed={fieldOnly} onClick={()=>setFieldOnly(v=>!v)}>Field calls</button><button type="button" onClick={()=>{setFieldOnly(false);onReset?.();}}>Reset filters</button>{!officerMode&&<button type="button" aria-pressed={showMap} onClick={toggleMap}>{showMap?<PanelRightClose size={14}/>:<PanelRightOpen size={14}/>} Map</button>}<button type="button" onClick={toggleFullscreen} aria-pressed={fullscreen}>{fullscreen?<Minimize size={14}/>:<Maximize size={14}/>} {fullscreen?'Exit full screen':'Browser full screen'}</button></div>}{fullscreenError&&<p role="alert" className="cc-empty">{fullscreenError}</p>}
  <CadHeaderActions><nav className="cc-mobile" aria-label="Compact CAD panels">{(officerMode?[['queues','Both queues'],['pending','Property calls'],['active','Agency calls'],['units','Units'],['incident','Incident'],['comments','Comments']]:[['units','Units'],['queues','Calls'],['incident','Incident'],['comments','Comments'],['map','Map']]).map(([id,label])=><button key={id} type="button" aria-pressed={view===id} disabled={id==='incident'&&!editing||id==='comments'&&(!selected||selected.property_read_only)} onClick={()=>{if(id==='map')onMapVisibility?.(true);if(id==='comments')setDraftSelected(false);if(officerMode)setPendingExpanded(false);setView(id);}}>{label}</button>)}{officerMode&&<div className="cc-split-utilities">{dutyControl}{emergencyControl}{standaloneMonitor!==undefined&&<button type="button" aria-pressed={standaloneMonitor} onClick={onToggleMonitor}>Monitor {standaloneMonitor?'on':'off'}</button>}</div>}</nav></CadHeaderActions>
  <div className="cc-grid" data-view={view} data-map={mapVisible} data-pending-expanded={pendingExpanded} data-selected={editing} data-draft={draftOpen&&draftSelected}>
   <section className="cc-panel cc-units" aria-label="Units"><header><b>{officerMode?'Unit roster':'Units'} ({roster.length})</b>{officerMode&&<button type="button" onClick={()=>setView(view==='units'?'queues':'units')}>{view==='units'?'Back to queues':'Full roster'}</button>}{!officerMode&&<button onClick={onRetryRoster} disabled={rosterLoading} type="button" title="Refresh units"><RefreshCw size={12}/></button>}</header>{!officerMode&&<div className="cc-unit-filters"><input ref={unitSearchRef} className="cc-unit-search" aria-label="Search units" value={unitSearch} onChange={e=>setUnitSearch(e.target.value)} placeholder="Find unit"/><select className="cc-unit-search" aria-label="Filter unit status" value={unitFilter} onChange={e=>setUnitFilter?.(e.target.value)}><option value="all">All statuses</option>{[...new Set(units.map(u=>String(u.status||'').toLowerCase()).filter(Boolean))].sort().map(s=><option key={s}>{s}</option>)}</select></div>}{rosterError&&<p className="cc-empty" role="status">{rosterError} {onRetryRoster&&<button type="button" onClick={onRetryRoster}>Retry roster</button>}</p>}
   {officerMode?<OfficerUnitRoster units={roster} now={now} selected={unitDetail} loading={rosterLoading} onSelect={id=>setUnitDetail(old=>old===id?null:id)}/>:(<div className="cc-scroll cc-unit-roster" role="region" aria-label="Unit roster" tabIndex={0}>{groups.map(([title,rows])=><div key={title}><button type="button" className="cc-unit-group" aria-expanded={!collapsed[title]} onClick={()=>setCollapsed(v=>({...v,[title]:!v[title]}))}>{collapsed[title]?<ChevronRight size={12}/>:<ChevronDown size={12}/>} {title} ({rows.length})</button>{!collapsed[title]&&rows.map(u=>{const state=cadDisplayUnitState(u);return <button type="button" className="cc-unit cc-radio-row" title={name(u)+' · '+state} aria-pressed={unitDetail===unitKey(u)} key={unitKey(u)} data-state={state} onClick={()=>setUnitDetail(old=>old===unitKey(u)?null:unitKey(u))}>{officerMode?<><div className="cc-unit-identity"><b>{u.unit_number?'Unit '+u.unit_number:'Unit not recorded'}</b><span>{name(u)}</span></div><div className="cc-unit-state-line"><span className="cc-unit-state-label">{unitStatusLabel(u,state)}</span><time title={u.status_updated_at||u.last_status_change?'Time since status change':'Time since last recorded update'}>{age(u.status_updated_at||u.last_status_change||u.last_update,now)}</time></div></>:<><b>{u.unit_number||'—'}</b><span>{stateCode[state]||String(u.status||'?').toUpperCase()}</span><time title={u.status_updated_at||u.last_status_change?'Time since status change':'Time since last recorded update'}>{age(u.status_updated_at||u.last_status_change||u.last_update,now)}</time></>}</button>})}</div>)}{!roster.length&&<p className="cc-empty">{rosterLoading?'Loading roster…':'No matching units'}</p>}</div>)}
   {unitDetail&&(()=>{const u=roster.find(u=>unitKey(u)===unitDetail);if(!u)return null;
     const attached=unitOpenCalls(u,[...allCalls,...(propertyRows||[])]);
     const pendingVerification=Boolean(u.current_call_id)&&!attached.length&&!allCalls.some(c=>String(c.id)===String(u.current_call_id));
     return <div className="cc-unit-pop pf-unit-detail" aria-label="Selected officer details">
       <div className="pf-unit-detail-heading"><b>{name(u)}</b><button type="button" onClick={()=>setUnitDetail(null)} aria-label="Close officer details"><X size={16}/></button></div>
       <p>{unitPlatoonLabel(u)} · {unitDutyLabel(u)}</p>
       <div className="pf-unit-call-heading">{attached.length?('Active '+(attached.length===1?'call':'calls')+' ('+attached.length+')'):pendingVerification||loading?'Active call verification pending':'No active call'}</div>
       {attached.map(c=><button type="button" className="pf-unit-call" key={c.id} onClick={()=>open(c)}><strong>{identifierOf(c).value} · {incidentOf(c)}</strong><span>{c.location||'Location pending'} · {callZoneLabel(c)} · {assignmentStatus(c.status)}</span></button>)}
       {pendingVerification&&u.current_call_info&&<p>{u.current_call_info}</p>}
     </div>})()}
   </section>
   {queue(officerMode?'Property calls · Last 12 hours':'Pending incidents',pending,'pending')}
   {editing&&<section className="cc-panel cc-incident" aria-label="Selected incident"><div className="cc-tabs" role="tablist" aria-label="Open incidents">{openTabs.map(id=>{const c=liveById.get(id);return <div className="cc-tab" key={id} data-active={!draftSelected&&selected?.id===id}><button type="button" role="tab" aria-selected={!draftSelected&&selected?.id===id} onClick={()=>open(c)}>{identifierOf(c).value}</button><button type="button" title="Close incident tab" onClick={()=>closeTab(id)}><X size={12}/></button></div>})}{!officerMode&&draftOpen&&<div className="cc-tab" data-active={draftSelected}><button type="button" role="tab" aria-selected={draftSelected} onClick={()=>{setDraftSelected(true);setView('incident')}}>DRAFT</button><button title="Discard draft" type="button" onClick={onCloseDraft}><X size={12}/></button></div>}</div>
   {!officerMode&&draftOpen&&<div className="cc-draft-host" hidden={!draftSelected}>{draft}</div>}
   {selected&&!draftSelected&&selected.property_read_only&&<div className="cc-scroll cc-property-detail"><header><b>{identifierOf(selected).value}</b><button type="button" onClick={()=>closeTab(selected.id)}>Close details</button></header><h2>{incidentOf(selected)}</h2><p>{selected.location} · {callZoneLabel(selected)}</p><p>{selected.property_names?.join(' · ')}</p><p>Received: {formatEasternDateTime(selected.time_received)} ET</p><p>Status: {selected.status}</p>{selected.time_cleared&&<p>Cleared: {formatEasternDateTime(selected.time_cleared)} ET</p>}{selected.property_disposition&&<p>Disposition: {selected.property_disposition}</p>}<h3>Recorded officer attachments</h3>{selected.property_assignments?.length?selected.property_assignments.map(a=><article key={a.unit_id}><b>{a.label}</b><p>{a.role?assignmentStatus(a.role):'Role not recorded'} · {assignmentStatus(a.status)}</p>{a.assigned_at&&<p>Attached: {formatEasternDateTime(a.assigned_at)} ET</p>}{a.cleared_at&&<p>Cleared: {formatEasternDateTime(a.cleared_at)} ET</p>}</article>):<p>No attached officers recorded.</p>}<p>Read-only property incident record. {selected.property_closed&&selected.property_record_available?'This incident is closed.':'The original live record is unavailable.'}</p></div>}
   {selected&&!draftSelected&&!selected.property_read_only&&<div className="cc-editor"><CommandIncidentDetails key={selected.id} call={selected} units={units} allCalls={allCalls} priority={priorities[priorityOf(selected)]||priorities.medium} reference={identifierOf(selected).value} incident={incidentOf(selected)} elapsed={elapsedOf(selected)} district={callZoneLabel(selected)} onClose={()=>closeTab(selected.id)} onUnits={officerMode?undefined:()=>{setView('units');unitSearchRef.current?.focus();}} onDispatch={officerMode?undefined:onDispatch} onMap={officerMode?undefined:onMap} onPriority={onPriority} onClear={onClear} canChangePriority={!officerMode&&canChangePriority} canClear={!officerMode&&canClear} canManage={dispatchControls} working={working} unified inlineComments selfAttachUser={officerMode?selfAttachUser:null} onChanged={onRefresh} onCloned={open}/><section className="cc-editor-comments" aria-label="Live incident comments"><header><MessageSquare size={13}/> Live comments</header><CadIncidentComments key={selected.id} call={selected}/></section></div>}
   </section>}
   {queue(officerMode?'Government Agency Calls':'Active incidents',active,'active')}
   {mapVisible&&<section className="cc-panel cc-map" aria-label="Live map"><header><b>Map</b><button type="button" onClick={toggleMap} title="Hide map"><X size={14}/></button></header><Suspense fallback={<div role="status" className="cc-empty">Opening map…</div>}><TacticalCommandMap calls={allCalls} units={units} selectedCall={selected} onCallClick={open}/></Suspense></section>}
  </div>
 </div>
}
