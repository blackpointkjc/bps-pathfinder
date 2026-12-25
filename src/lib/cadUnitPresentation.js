import {isDispatchDuty} from './dispatchDuty.js';
import {cadDisplayUnitState,isOpenIncident,assignedCadUnitIds} from './cadWorkspaceModel.js';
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

export function unitPlatoonLabel(u){
 const value=String(u.platoon||u.oversight_platoon||'').trim();
 if(!value)return 'Platoon not assigned';
 if(/^command$/i.test(value))return 'Company Command';
 return /^platoon\b/i.test(value)?value:'Platoon '+value;
}
export function unitOpenCalls(u,calls=[]){
 const ids=new Set([u.id,u.user_id,u.officer_id,u.active_officer_id,u.unit_number,u.email,u.officer_email].filter(Boolean).map(norm));
 const matches=new Map();
 for(const call of calls){
  if(!call?.id||!isOpenIncident(call)||call.property_closed===true)continue;
  const attached=assignedCadUnitIds(call).some(id=>ids.has(norm(id)))||
   (call.property_assignments||[]).some(a=>a.active===true&&ids.has(norm(a.unit_id)));
  // Only use a current pointer when the roster verified the assignment; a
  // historical pointer by itself is not evidence of an open attached call.
  const confirmed=String(call.id)===String(u.current_call_id||'')&&u.status_source==='confirmed_cad_assignment';
  if(attached||confirmed)matches.set(String(call.id),call);
 }
 return [...matches.values()].sort((a,b)=>Number(String(b.id)===String(u.current_call_id))-Number(String(a.id)===String(u.current_call_id))||String(b.time_received||'').localeCompare(String(a.time_received||'')));
}

// Sign-in and duty are different. A retained stale session still represents
// a signed-in officer, while a clocked-in but signed-out officer does not.
export function signedInCommandUnits(units=[]){
 return units.filter(u=>!isDispatchDuty(u)&&u?.session_active===true&&u.presence_state!=='offline');
}
