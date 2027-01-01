import {assignedCadUnitIds,isOpenIncident,isVerifiedPropertyCall,needsPropertyAssignment,recentPropertyRows,withoutClosedPropertyCalls} from './cadWorkspaceModel.js';
import {unitRosterSummary,signedInCommandUnits,sortUnitRoster} from './cadUnitPresentation.js';
const key=call=>String(call?.id||'');
const stamp=call=>Date.parse(call?.time_received||call?.created_date||'')||0;
export function buildCadDeck(calls=[],history=[],propertyIds=new Set(),units=[],priority=()=> 'medium'){
 const live=withoutClosedPropertyCalls(calls,history).filter(row=>row?.id&&isOpenIncident(row));
 const historical=recentPropertyRows(history).filter(row=>!isOpenIncident(row)||live.some(call=>key(call)===key(row)));
 const knownProperty=new Set([...propertyIds,...historical.map(key)]);
 const propertyLive=live.filter(c=>isVerifiedPropertyCall(c,knownProperty));
 const propertyMap=new Map([...historical,...propertyLive].map(c=>[key(c),c]));
 const property=[...propertyMap.values()].sort((a,b)=>stamp(b)-stamp(a));
 const agency=live.filter(c=>!propertyMap.has(key(c))&&!isVerifiedPropertyCall(c,knownProperty));
 const pending=propertyLive.filter(c=>needsPropertyAssignment(c,knownProperty));
 const levels={critical:0,high:1,medium:2,low:3};
 const sort=(a,b)=>(levels[priority(a)]??2)-(levels[priority(b)]??2)||stamp(a)-stamp(b)||key(a).localeCompare(key(b));
 const roster=sortUnitRoster(signedInCommandUnits(units));
 return {live,property,agency,pending:pending.sort(sort),urgent:live.filter(c=>['critical','high'].includes(priority(c))),roster,unitSummary:unitRosterSummary(roster),sort};
}
export function deckQueue(deck,scope='property',filter='all',query='',priority=()=> 'medium'){
 const records=scope==='agency'?deck.agency:scope==='all'?[...new Map([...deck.property,...deck.agency].map(c=>[key(c),c])).values()]:deck.property;
 const pendingIds=new Set(deck.pending.map(key));
 const words=String(query).toLowerCase().trim().split(/\s+/).filter(Boolean);
 const filtered=records.filter(c=>{
  if(filter==='pending'&&(!pendingIds.has(key(c))||!isOpenIncident(c)))return false;
  if(filter==='urgent'&&(!isOpenIncident(c)||!['critical','high'].includes(priority(c))))return false;
  if(filter==='active'&&!isOpenIncident(c))return false;
  return words.every(word=>[c.incident,c.location,c.agency_cad_number,c.bps_reference,c.call_id,c.status].filter(Boolean).join(' ').toLowerCase().includes(word));
 });
 return [
  {id:'pending',label:'Waiting for assignment',rows:filtered.filter(c=>pendingIds.has(key(c))&&isOpenIncident(c)).sort(deck.sort)},
  {id:'responding',label:scope==='agency'?'Active agency incidents':'Active / responding',rows:filtered.filter(c=>isOpenIncident(c)&&!pendingIds.has(key(c))).sort(deck.sort)},
  {id:'history',label:'Closed property calls · last 12h',rows:filtered.filter(c=>!isOpenIncident(c)).sort((a,b)=>stamp(b)-stamp(a))},
 ];
}
export function deckAssignedUnits(call,units=[]){
 const ids=assignedCadUnitIds(call);
 return ids.map(id=>{const unit=units.find(u=>[u.id,u.user_id,u.officer_id,u.active_officer_id,u.email,u.unit_number].filter(Boolean).some(v=>String(v).toLowerCase()===String(id).toLowerCase()));return unit?{id,label:[unit.unit_number?'Unit '+unit.unit_number:'',unit.rank,unit.last_name].filter(Boolean).join(' ')||'Assigned unit'}:{id,label:'Assigned unit (identity unavailable)'};});
}
