import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {needsPropertyAssignment,splitCadIncidents,isOperationalPropertyAlert,withoutClosedPropertyCalls} from '../src/lib/cadWorkspaceModel.js';
import {canAccessCadAdminPages} from '../src/lib/dispatchPermissions.js';
import {propertyAlertWasTimely,propertyAlertUpstreamDelayMs,propertyAlertIsCurrentlyFresh} from '../src/lib/propertyAlertFreshness.js';
test('only verified active property alerts without BPS assignment are waiting; other agency and personal queue are distinct',()=>{
 const property={id:'p',status:'On Scene',assigned_units:[]},external={id:'e',status:'Dispatched',assigned_units:[]},assigned={id:'a',status:'On Scene',assigned_units:['officer']},mine={id:'m',status:'New',assigned_units:['me']};
 const ids=new Set(['p','a','m']);
 assert.ok(needsPropertyAssignment(property,ids));assert.ok(!needsPropertyAssignment(external,ids));assert.ok(!needsPropertyAssignment(assigned,ids));assert.ok(!needsPropertyAssignment(property,ids,new Set(['p'])));
 const result=splitCadIncidents([property,external,assigned,mine],false,ids,['me']);
 assert.deepEqual(result.pending.map(x=>x.id),['p']);assert.deepEqual(result.active.map(x=>x.id),['e','a']);
 assert.ok(!isOperationalPropertyAlert({callId:'p',propertyId:'site',lifecycle_status:'resolved'}));assert.ok(!isOperationalPropertyAlert({callId:'p',propertyId:'public-helpme'}));
});
test('Armstrong late-publication alert stays silent; closed alerts cannot replay',()=>{
 const row={callTime:'2026-11-28T01:22:00.000Z',created_date:'2026-11-28T01:38:43.829000',callStatus:'On Scene',lifecycle_status:'active'};
 assert.ok(propertyAlertUpstreamDelayMs(row)>15*60000);assert.ok(!propertyAlertWasTimely(row));assert.ok(propertyAlertWasTimely({...row,created_date:"2026-11-28T01:30:00Z"}));
 assert.ok(!propertyAlertWasTimely({...row,callTime:'2026-12-26T22:35:00Z',created_date:'2026-12-27T00:18:07.893000'}));assert.ok(!propertyAlertWasTimely({...row,callTime:null}));assert.ok(!propertyAlertWasTimely({...row,callStatus:'Cleared'}));assert.ok(!propertyAlertWasTimely({...row,lifecycle_status:'resolved'}));
});
test('timely detection expires at exactly 15 minutes after upstream receive time',()=>{
 const received=Date.parse('2026-12-26T22:35:00Z');
 const row={callTime:new Date(received).toISOString(),created_date:new Date(received+60000).toISOString(),callStatus:'New'};
 assert.ok(propertyAlertIsCurrentlyFresh(row,received+899999));
 assert.ok(!propertyAlertIsCurrentlyFresh(row,received+900000));
 assert.ok(!propertyAlertIsCurrentlyFresh(row,received+103*60000));
 assert.ok(!propertyAlertWasTimely({...row,created_date:new Date(received+900000).toISOString()}));
});
test('history and analytics are admin-only; dispatcher and supervisory roles alone are insufficient',()=>{
 assert.ok(canAccessCadAdminPages({role:'admin'}));for(const user of [{role:'dispatch'},{additional_roles:['supervisor']},{role:'admin',disabled:true},{role:'admin',additional_roles:['client']}])assert.ok(!canAccessCadAdminPages(user));
 const shell=readFileSync('src/pages/CADCenter.jsx','utf8');assert.ok(shell.includes("if(['history','response'].includes(tool)&&!adminAllowed)return"));assert.ok(shell.includes('selectedIds={monitoredIds} onTogglePin={togglePin}'));
});

test('assignment record-only links do not duplicate the officer queue or count as waiting',()=>{
 const call={id:'linked',status:'On Scene',assigned_units:[],pathfinder_property_alert:true,pathfinder_assignment_unit_ids:['me']};
 assert.ok(!needsPropertyAssignment(call,new Set()));assert.equal(splitCadIncidents([call],false,new Set(),['me']).active.length,0);
});
test('assignment and property notifications deep-link to the correct authorized workstations',()=>{
 const banner=readFileSync('src/components/GlobalMessageBanner.jsx','utf8'),queue=readFileSync('src/pages/OfficerDispatchQueue.jsx','utf8');
 assert.ok(banner.includes("page: 'OfficerDispatchQueue', kind: 'assignment'"));assert.ok(banner.includes("page: 'CommandDashboard',"));
 assert.ok(banner.includes('cadDestination(page,new URLSearchParams(banner.callId?{call_id:banner.callId}:{}))'));
 assert.ok(queue.includes('setSelectedId(linkedCallId)'));
});

test('a confirmed property closure wins over a stale live row without closing an unrelated incident', () => {
 const stale = {id:'cleared',status:'On Scene',pathfinder_property_alert:true};
 const waiting = {id:'waiting',status:'On Scene',pathfinder_property_alert:true};
 const log = [{id:'cleared',status:'Cleared',property_closed:true}];
 const live = withoutClosedPropertyCalls([stale,waiting],log);
 assert.deepEqual(live.filter(call => needsPropertyAssignment(call)).map(call => call.id), ['waiting']);
 assert.equal(needsPropertyAssignment({...stale,property_closed:true}),false);
 assert.equal(isOperationalPropertyAlert({callId:'cleared',propertyId:'site',callStatus:'Cleared'}),false);
 assert.deepEqual(withoutClosedPropertyCalls([waiting],[{id:'waiting',property_read_only:true,status:'On Scene'}]),[waiting]);
});
