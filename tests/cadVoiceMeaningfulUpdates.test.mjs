import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const {spokenZone,agencyCallVoiceUpdate,initialCallVoice,assignmentCallVoice,pathfinderStatusVoice,propertyUpdateRecipient,CALL_NOTE_VOICE,buildCadVoiceTestScenario,shouldSuppressCadVoiceLog,normalizedCadUpdateVoice}=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync('base44/shared/cadVoiceWording.ts','utf8')).toString('base64'));
const call={id:'synthetic-test',incident:'Service call',location:'Example Street',agency:'RPD',zone:'113A',priority:'medium',status:'Dispatched',agency_status:'Dispatched',bps_reference:'BPS-202612-0042',description:'Service call at Example Street'};
test('initial call includes priority current status responding agency and reference',()=>{const text=initialCallVoice(call,'Example property');for(const v of ['Example property','Service call','Example Street','Priority medium','Current status: dispatched','Richmond Police','CAD number BPS-202612-0042'])assert.ok(text.includes(v),v);});
test('meaningful update identifies the actual new values, ignores refreshes and duplicate prose',()=>{assert.equal(agencyCallVoiceUpdate(call,{...call,updated_date:'now',latitude:37.5,incident:'SERVICE CALL'}),null);const u=agencyCallVoiceUpdate(call,{...call,incident:'Medical call',location:'New example street',description:'Medical call at New example street',agency_status:'On Scene',priority:'high'});for(const v of ['Agency feed status changed to on scene','Incident type changed to Medical call','Location changed to New example street','Priority changed to high','CAD number BPS-202612-0042'])assert.ok(u.message.includes(v),v);assert.ok(!u.message.includes('Call notes have changed'));assert.equal(u.priority,'high');});
test('agency terminal status remains distinct from assigned officer clearance',()=>{const u=agencyCallVoiceUpdate(call,{...call,agency_status:'Cancelled',status:'Dispatched'});assert.match(u.message,/Agency feed status changed to cancelled/);assert.doesNotMatch(u.message,/Return 10-8/);const gone=agencyCallVoiceUpdate(call,{...call,agency_status:'Not listed'});assert.equal(gone,null);});
test('notes and safety details announce existence but do not disclose raw private content',()=>{const u=agencyCallVoiceUpdate(call,{...call,description:'Private note text',hazards:'Sensitive details',caller_phone:'555-0100'});assert.match(u.message,/Safety information updated/);assert.match(u.message,/Your call is updated\. Review your mobile data terminal\./);assert.doesNotMatch(u.message,/Private note text|Sensitive details|555-0100/);});
test('assignment and status messages are operationally specific',()=>{assert.match(assignmentCallVoice({incident_type:call.incident,location:call.location,cad_number:'123'},true),/additional unit.*Service call.*Example Street.*123/);assert.match(pathfinderStatusVoice(call,'On Scene'),/Pathfinder call status update.*on scene/);assert.equal(propertyUpdateRecipient({role:'admin'}),true);assert.equal(propertyUpdateRecipient({role:'user',additional_roles:['officer','client']}),false);});

test('note alone is exact, old logs cannot revive removed speech, synthetic scenario covers branches',()=>{assert.equal(agencyCallVoiceUpdate(call,{...call,description:'Confidential fixture note'}).message,CALL_NOTE_VOICE);assert.equal(normalizedCadUpdateVoice({event_type:'call_updated',triggering_action:'sharedCadTimeline.note'}),CALL_NOTE_VOICE);assert.equal(shouldSuppressCadVoiceLog({event_type:'call_updated',triggering_action:'ingestGractivecalls.call_updated',new_status:'Not listed'}),true);const scenario=buildCadVoiceTestScenario();assert.equal(scenario.find(x=>x.id==='note').message,CALL_NOTE_VOICE);assert.equal(scenario.find(x=>x.id==='departure').message,null);assert.equal(scenario.filter(x=>x.message).length,10);});

test('Richmond beat numbers use first digit, grouped last two digits and phonetic letters in new and updated call speech',()=>{
 assert.equal(spokenZone('212 B'),'two twelve Bravo');
 assert.equal(spokenZone('112 B'),'one twelve Bravo');
 assert.equal(spokenZone('413C'),'four thirteen Charlie');
 assert.equal(spokenZone('125A'),'one twenty five Alpha');
 assert.equal(spokenZone('212C'),'two twelve Charlie');
 assert.equal(spokenZone('113 A'),'one thirteen Alpha');
 assert.equal(spokenZone('Fairfield'),'Fairfield');
 assert.equal(spokenZone('Matoaca'),'Matoaca');
 assert.match(initialCallVoice({...call,zone:'212 B'}),/Zone two twelve Bravo/);
 assert.match(agencyCallVoiceUpdate(call,{...call,zone:'212C'}).message,/Zone changed to two twelve Charlie/);
});
