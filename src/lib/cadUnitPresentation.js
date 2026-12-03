import {cadDisplayUnitState} from './cadWorkspaceModel.js';
const norm=v=>String(v||'').trim().toLowerCase();
export function unitPresence(u){
 if(u.connection_stale||u.presence_state==='stale')return 'stale';
 if(u.session_active===false||u.presence_state==='offline')return 'offline';
 return u.presence_online===true||u.session_active===true?'online':'offline';
}
export function unitDutyLabel(u){
 const value=norm(u.status);
 return ({available:'Available',enroute:'En route','en route':'En route','on scene':'On scene',busy:'Busy',dispatched:'Dispatched','out of service':'Out of service',dispatch:'Dispatch',distress:'Distress',emergency:'Emergency'})[value]||u.status||'Unconfirmed';
}
export function compactLastSeen(value,now=Date.now()){
 const t=Date.parse(value||'');
 if(!Number.isFinite(t)||t>now)return 'Not recorded';
 const m=Math.floor((now-t)/60000);
 if(m<1)return 'Just now';
 if(m<60)return m+'m ago';
 if(m<1440)return Math.floor(m/60)+'h ago';
 return Math.floor(m/1440)+'d ago';
}
export function unitRosterSummary(units){
 const summary={ready:0,assigned:0,unavailable:0};
 for(const u of units){
  const state=cadDisplayUnitState(u);
  if(state==='available')summary.ready++;
  else if(['dispatched','enroute','en route','on scene','busy','distress','emergency'].includes(state))summary.assigned++;
  else summary.unavailable++;
 }
 return summary;
}
export function sortUnitRoster(units){
 const order=u=>['distress','emergency'].includes(norm(u.status))?0:cadDisplayUnitState(u)==='available'?1:unitPresence(u)==='online'&&norm(u.status)!=='out of service'?2:unitPresence(u)==='stale'?3:4;
 return [...units].sort((a,b)=>order(a)-order(b)||String(a.unit_number||'999999').localeCompare(String(b.unit_number||'999999'),undefined,{numeric:true}));
}
