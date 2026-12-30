const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
const key=v=>clean(v).toLowerCase();
const safe=v=>clean(v).slice(0,150);
const statusNames={new:'new',dispatched:'dispatched',enroute:'en route','en route':'en route','on scene':'on scene',onscene:'on scene',acknowledged:'acknowledged',cleared:'cleared',closed:'closed',cancelled:'cancelled',canceled:'cancelled',resolved:'resolved',completed:'completed','not listed':'no longer listed on the active-call feed'};
export const spokenStatus=v=>statusNames[key(v)]||safe(v);
const agencyNames={RPD:'Richmond Police',RFD:'Richmond Fire',HPD:'Henrico Police',HFD:'Henrico Fire',CCPD:'Chesterfield Police',CCFD:'Chesterfield Fire'};
const agencyName=v=>agencyNames[clean(v).toUpperCase()]||safe(v);
export const cadReference=c=>safe(c?.agency_cad_number||c?.bps_reference||c?.call_id||c?.cad_number);
const sentence=v=>clean(v).replace(/[.]+$/,'')+'.';
const parts=items=>items.filter(Boolean).map(sentence).join(' ');
export function initialCallVoice(c,property=''){
 return parts([property?'Active call for service at '+safe(property):['critical','high'].includes(key(c.priority))?'New priority call for service':'New call for service',safe(c.incident||c.incident_type)||'Incident not specified',c.location?'Location '+safe(c.location):'Location not available',c.priority?'Priority '+safe(c.priority):'',(c.agency_status||c.status)?'Current status: '+spokenStatus(c.agency_status||c.status):'',c.agency?'Responding agency: '+agencyName(c.agency):'',c.zone?'Zone '+safe(c.zone):'',cadReference(c)?'CAD number '+cadReference(c):'']);
}
export function agencyCallVoiceUpdate(previous,saved){
 const changes=[],phrases=[];
 const add=(field,label,render=safe)=>{if(saved[field]===undefined||key(previous[field])===key(saved[field]))return;changes.push(label+': '+safe(previous[field]||'not listed')+' → '+safe(saved[field]||'not listed'));phrases.push(saved[field]?label+' changed to '+render(saved[field]):label+' is no longer listed');};
 const before=previous.agency_status||previous.status,after=saved.agency_status??saved.status;
 if(after&&key(spokenStatus(before))!==key(spokenStatus(after))){
   changes.push('Agency status: '+spokenStatus(before||'unknown')+' → '+spokenStatus(after));
   phrases.push(key(after)==='not listed'?'The call is no longer listed on the confirmed agency active-call feed. This does not confirm Pathfinder clearance':'Agency feed status changed to '+spokenStatus(after));
 }
 add('incident','Incident type');add('location','Location');add('priority','Priority');add('agency','Responding agency',agencyName);add('zone','Zone');add('cross_street','Cross street');add('landmark','Landmark');
 if(saved.hazards!==undefined&&key(previous.hazards)!==key(saved.hazards)){changes.push('Safety information changed');phrases.push('Safety information updated. Review the call details on your mobile data terminal');}
 const duplicateDescription=c=>key(c.description)===key((c.incident||'')+' at '+(c.location||''));
 if(saved.description!==undefined&&key(previous.description)!==key(saved.description)&&!(duplicateDescription(previous)&&duplicateDescription(saved))){changes.push('Call notes changed');phrases.push('Call notes have changed. Review the new notes on your mobile data terminal');}
 if(saved.agency_cad_number&&key(previous.agency_cad_number)!==key(saved.agency_cad_number)){changes.push('Official CAD reference supplied');phrases.push('Official CAD reference updated');}
 if(!changes.length)return null;
 const priority=key(saved.priority||previous.priority);
 return {notes:changes.join('; ').slice(0,950),message:parts(['Active call update',cadReference(saved)||cadReference(previous)?'CAD number '+(cadReference(saved)||cadReference(previous)):'',...phrases, !phrases.some(x=>x.startsWith('Incident type'))&&saved.incident?safe(saved.incident):'',!phrases.some(x=>x.startsWith('Location'))&&saved.location?'Location '+safe(saved.location):'']),priority:priority==='critical'?'critical':priority==='high'?'high':'normal'};
}
export function assignmentCallVoice(event,additional=false){
 return parts([additional?'You have been assigned as an additional unit':'You have been assigned a call',event.incident_type?safe(event.incident_type):'',event.location?'Location '+safe(event.location):'',event.cad_number?'CAD number '+safe(event.cad_number):'', 'Check your mobile data terminal for assignment details']);
}
export function pathfinderStatusVoice(call,status,terminology='Return 10-8'){
 return parts(['Pathfinder call status update',cadReference(call)?'CAD number '+cadReference(call):'', 'Status changed to '+spokenStatus(status),call.incident?safe(call.incident):'',call.location?'Location '+safe(call.location):'',key(status)==='cancelled'?terminology:'']);
}
export function propertyUpdateRecipient(user){
 const roles=new Set((user?.additional_roles||[]).map(key));
 if(['client','student','visitor'].includes(key(user?.user_type))||['client','student','visitor'].includes(key(user?.role))||['client','student','visitor'].some(r=>roles.has(r)))return false;
 return ['admin','officer','supervisor','dispatch','dispatcher'].includes(key(user?.role))||['officer','supervisor','dispatch','dispatcher','cad_access','full_access'].some(r=>roles.has(r))||user?.dispatch_role===true||user?.is_supervisor===true;
}
