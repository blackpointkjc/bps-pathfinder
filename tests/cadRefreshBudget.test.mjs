import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rosterEventNeedsRead,cadReadRetryDelay} from '../src/lib/cadRefreshBudget.js';
import {unitRosterSummary,unitDutyLabel,unitPresence,compactLastSeen,sortUnitRoster} from '../src/lib/cadUnitPresentation.js';
test('GPS events do not trigger full roster reloads',()=>{
 const rows=[{id:'user',active_officer_id:'live',email:'test@example.invalid',status:'Busy',session_active:true}];
 for(let i=0;i<120;i++)assert.equal(rosterEventNeedsRead(rows,{type:'update',id:'live',data:{status:'Busy',session_active:true,latitude:37+i/10000}}),false);
 assert.equal(rosterEventNeedsRead(rows,{type:'update',id:'live',data:{status:'Busy',session_active:false}}),true);
 assert.equal(rosterEventNeedsRead(rows,{type:'update',id:'user',directory_profile:true,data:{status:'Available'}}),true);
 assert.equal(rosterEventNeedsRead(rows,{type:'update',id:'user',directory_profile:true,data:{status:'Busy'}}),false);
 assert.equal(cadReadRetryDelay({criticalRetryAt:'2026-12-03T06:05:00Z'},Date.parse('2026-12-03T06:04:50Z')),10000);
});
test('unit roster counts each unit once, separates duty from connectivity, and uses day-scale ages',()=>{
 const rows=[{unit_number:'100',status:'Available',session_active:true},{unit_number:'102',status:'Enroute',connection_stale:true},{unit_number:'400',status:'Out of Service',session_active:false},{unit_number:'103',status:'Busy',session_active:true},{unit_number:'401',status:'Distress',session_active:true}];
 assert.deepEqual(unitRosterSummary(rows),{ready:1,assigned:2,unavailable:2});
 assert.equal(unitDutyLabel(rows[1]),'En route');assert.equal(unitPresence(rows[1]),'stale');
 assert.equal(unitDutyLabel(rows[2]),'Out of service');assert.equal(unitPresence(rows[2]),'offline');
 assert.equal(sortUnitRoster(rows)[0].unit_number,'401');
 const now=Date.parse('2026-12-03T06:00:00Z');
 assert.equal(compactLastSeen(new Date(now-750*3600000).toISOString(),now),'31d ago');
 assert.equal(compactLastSeen(new Date(now-1110*3600000).toISOString(),now),'46d ago');
 assert.equal(compactLastSeen('',now),'Not recorded');
});
