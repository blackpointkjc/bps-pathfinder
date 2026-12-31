const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
const key=v=>clean(v).toLowerCase();
const safe=v=>clean(v).slice(0,150);
const beatDigits=['zero','one','two','three','four','five','six','seven','eight','nine'];
const beatTeens=['ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
const beatTens=['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
const spokenBeatPair=pair=>{
 const n=Number(pair);
 if(n<10)return 'zero '+beatDigits[n];
 if(n<20)return beatTeens[n-10];
 return beatTens[Math.floor(n/10)]+(n%10?' '+beatDigits[n%10]:'');
};
const beatLetters=['Alpha','Bravo','Charlie','Delta','Echo','Foxtrot','Golf','Hotel','India','Juliet','Kilo','Lima','Mike','November','Oscar','Papa','Quebec','Romeo','Sierra','Tango','Uniform','Victor','Whiskey','X-ray','Yankee','Zulu'];
// Speech only: preserve the original beat/zone in CAD records and visual displays.
export function spokenZone(value){
 const raw=safe(value);
 const match=raw.match(/^(?:Richmond\s+Beat\s+)?(\d{3})(?:[\s-]*([A-Z]|Alpha|Bravo|Charlie))?$/i);
 if(!match)return raw;
 const suffix=match[2]||'';
 const phonetic=suffix.length===1?beatLetters[suffix.toUpperCase().charCodeAt(0)-65]:beatLetters.find(word=>word.toLowerCase()===suffix.toLowerCase());
 return beatDigits[Number(match[1][0])]+' '+spokenBeatPair(match[1].slice(1))+(phonetic?' '+phonetic:'');
}

const statusNames={new:'new',dispatched:'dispatched',enroute:'en route','en route':'en route','on scene':'on scene',onscene:'on scene',acknowledged:'acknowledged',cleared:'cleared',closed:'closed',cancelled:'cancelled',canceled:'cancelled',resolved:'resolved',completed:'completed','not listed':'no longer listed on the active-call feed'};
export const CALL_NOTE_VOICE='Your call is updated. Review your mobile data terminal.';
export const spokenStatus=v=>statusNames[key(v)]||safe(v);
const agencyNames={RPD:'Richmond Police',RFD:'Richmond Fire',HPD:'Henrico Police',HFD:'Henrico Fire',CCPD:'Chesterfield Police',CCFD:'Chesterfield Fire'};
const agencyName=v=>agencyNames[clean(v).toUpperCase()]||safe(v);
export const cadReference=c=>safe(c?.agency_cad_number||c?.bps_reference||c?.call_id||c?.cad_number);
const sentence=v=>clean(v).replace(/[.]+$/,'')+'.';
const parts=items=>items.filter(Boolean).map(sentence).join(' ');
export function initialCallVoice(c,property=''){
 return parts([property?'Active call for service at '+safe(property):['critical','high'].includes(key(c.priority))?'New priority call for service':'New call for service',safe(c.incident||c.incident_type)||'Incident not specified',c.location?'Location '+safe(c.location):'Location not available',c.priority?'Priority '+safe(c.priority):'',(c.agency_status||c.status)?'Current status: '+spokenStatus(c.agency_status||c.status):'',c.agency?'Responding agency: '+agencyName(c.agency):'',c.zone?'Zone '+spokenZone(c.zone):'',cadReference(c)?'CAD number '+cadReference(c):'']);
}
export function agencyCallVoiceUpdate(previous,saved){
 // A feed omission is bookkeeping, not a voice event.
 if(key(saved.agency_status??saved.status)==='not listed')return null;
 const changes=[],phrases=[];
 const add=(field,label,render=safe)=>{if(saved[field]===undefined||key(previous[field])===key(saved[field]))return;changes.push(label+': '+safe(previous[field]||'not listed')+' → '+safe(saved[field]||'not listed'));phrases.push(saved[field]?label+' changed to '+render(saved[field]):label+' is no longer listed');};
 const before=previous.agency_status||previous.status,after=saved.agency_status??saved.status;
 if(after&&key(spokenStatus(before))!==key(spokenStatus(after))){
   changes.push('Agency status: '+spokenStatus(before||'unknown')+' → '+spokenStatus(after));
   phrases.push('Agency feed status changed to '+spokenStatus(after));
 }
 add('incident','Incident type');add('location','Location');add('priority','Priority');add('agency','Responding agency',agencyName);add('zone','Zone',spokenZone);add('cross_street','Cross street');add('landmark','Landmark');
 if(saved.hazards!==undefined&&key(previous.hazards)!==key(saved.hazards)){changes.push('Safety information changed');phrases.push('Safety information updated. Review the call details on your mobile data terminal');}
 const duplicateDescription=c=>key(c.description)===key((c.incident||'')+' at '+(c.location||''));
 if(saved.description!==undefined&&key(previous.description)!==key(saved.description)&&!(duplicateDescription(previous)&&duplicateDescription(saved))){changes.push('Call notes changed');phrases.push(CALL_NOTE_VOICE);}
 if(saved.agency_cad_number&&key(previous.agency_cad_number)!==key(saved.agency_cad_number)){changes.push('Official CAD reference supplied');phrases.push('Official CAD reference updated');}
 if(!changes.length)return null;
 const priority=key(saved.priority||previous.priority);
 return {notes:changes.join('; ').slice(0,950),message:changes.length===1&&changes[0]==='Call notes changed'?CALL_NOTE_VOICE:parts(['Active call update',cadReference(saved)||cadReference(previous)?'CAD number '+(cadReference(saved)||cadReference(previous)):'',...phrases, !phrases.some(x=>x.startsWith('Incident type'))&&saved.incident?safe(saved.incident):'',!phrases.some(x=>x.startsWith('Location'))&&saved.location?'Location '+safe(saved.location):'']),priority:priority==='critical'?'critical':priority==='high'?'high':'normal'};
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

// A synthetic call through the actual production wording builders. No real CAD
// call, assignment, alert, notification, source poll or receipt is created.
export function buildCadVoiceTestScenario(){
 const call={id:'voice-test-only',call_id:'TEST-0001',incident:'Training service call',location:'Training location',priority:'medium',status:'New',agency_status:'New',agency:'RPD',zone:'212 B',description:'Training service call at Training location'};
 const assigned={...call,status:'Dispatched'},onScene={...assigned,agency_status:'On Scene'};
 const changed={...onScene,priority:'high',incident:'Training incident update',location:'Alternate training location',description:'Training incident update at Alternate training location'};
 const note={...changed,description:'Synthetic field note'};
 const event={incident_type:call.incident,location:call.location,cad_number:call.call_id};
 return [
 {id:'new',label:'New monitored-property call',message:initialCallVoice(call,'Training property')},
 {id:'assigned',label:'Unit assigned',message:assignmentCallVoice(event)},
 {id:'ack',label:'Assignment acknowledged',message:pathfinderStatusVoice(assigned,'Acknowledged')},
 {id:'enroute',label:'En route',message:pathfinderStatusVoice(assigned,'Enroute')},
 {id:'agency',label:'Agency on scene',message:agencyCallVoiceUpdate(assigned,onScene)?.message},
 {id:'on-scene',label:'Pathfinder on scene',message:pathfinderStatusVoice(onScene,'On Scene')},
 {id:'change',label:'Incident, address and priority changed',message:agencyCallVoiceUpdate(onScene,changed)?.message},
 {id:'note',label:'Call note added',message:agencyCallVoiceUpdate(changed,note)?.message},
 {id:'departure',label:'GRAC feed removal (silent)',message:agencyCallVoiceUpdate(note,{...note,agency_status:'Not listed'})?.message||null},
 {id:'clear',label:'Call clearance',message:pathfinderStatusVoice(note,'Cleared')},
 {id:'cancel',label:'Alternate cancellation test',message:pathfinderStatusVoice({...note,call_id:'TEST-0002'},'Cancelled')},
 ];
}
export function shouldSuppressCadVoiceLog(event){
 return key(event?.event_type)==='call_updated'&&key(event?.triggering_action)==='ingestgractivecalls.call_updated'&&key(event?.new_status)==='not listed';
}
export function normalizedCadUpdateVoice(event){
 if(key(event?.event_type)!=='call_updated')return null;
 if(event?.triggering_action==='sharedCadTimeline.note'||(event?.triggering_action==='ingestGractivecalls.call_updated'&&key(event?.notes)==='call notes changed'))return CALL_NOTE_VOICE;
 return null;
}
