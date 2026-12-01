import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildPropertyResponseMetrics,responseDuration} from '../src/lib/propertyResponseMetrics.js';

const T=(hour,minute=0)=>`2026-11-30T${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}:00.000Z`;

const propertyCall={
 id:'call-prop',incident:'Alarm activation',agency:'BPS',status:'Cleared',
 time_received:T(10),time_dispatched:T(10,2),time_on_scene:T(10,6),time_cleared:T(10,20),
};
const gracCall={
 id:'call-grac',incident:'Traffic crash',agency:'RPD',status:'Cleared',source:'grac_rva',source_channel:'grac_richmond',
 time_received:T(11),time_dispatched:T(11,5),time_on_scene:T(11,15),time_cleared:T(11,50),
};
const propertyAlert={id:'alert-1',callId:'call-prop',propertyName:'Maple Court',callIncident:'Alarm activation',callTime:T(10),lifecycle:'active'};

test('only property alert calls are measured; an assigned general GRAC call is excluded',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[propertyAlert],
  calls:[propertyCall,gracCall],
  assignments:[
   {id:'as1',call_id:'call-prop',unit_id:'u1',assigned_at:T(10,2),accepted_at:T(10,3),cleared_at:T(10,20)},
   {id:'as2',call_id:'call-grac',unit_id:'u2',assigned_at:T(11,5),accepted_at:T(11,6),cleared_at:T(11,50)},
  ],
  logs:[
   {id:'l1',call_id:'call-prop',unit_id:'u1',event_type:'unit_on_scene',created_date:T(10,6)},
   {id:'l2',call_id:'call-grac',unit_id:'u2',event_type:'unit_on_scene',created_date:T(11,15)},
  ],
 });
 assert.equal(metrics.incidents,1);
 assert.deepEqual(metrics.rows.map(row=>row.key),['call-prop']);
 assert.equal(metrics.officerResponses,1);
 assert.deepEqual(metrics.responses.map(row=>row.unitId),['u1']);
 assert.equal(metrics.rows[0].propertyLabel,'Maple Court');
 assert.equal(metrics.rows[0].dispatch,2);
 assert.equal(metrics.rows[0].acknowledgement,1);
 assert.equal(metrics.rows[0].travel,4);
 assert.equal(metrics.rows[0].clearance,14);
 assert.equal(metrics.rows[0].total,20);
 assert.equal(metrics.cleared,1);
});

test('an agency call is measured when it carries a persisted property alert, whatever its source label',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[{id:'alert-2',callId:'call-grac',propertyName:'Oak Ridge',callTime:T(11)}],
  calls:[propertyCall,gracCall],
  assignments:[{id:'as2',call_id:'call-grac',unit_id:'u2',assigned_at:T(11,5),accepted_at:T(11,6),cleared_at:T(11,50)}],
  logs:[{id:'l2',call_id:'call-grac',unit_id:'u2',event_type:'unit_on_scene',created_date:T(11,15)}],
 });
 assert.deepEqual(metrics.rows.map(row=>row.key),['call-grac']);
 assert.equal(metrics.rows[0].propertyLabel,'Oak Ridge');
 assert.equal(metrics.rows[0].travel,10);
 assert.equal(metrics.rows[0].total,50);
});

test('several property alerts on one call deduplicate into a single incident',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[propertyAlert,{id:'alert-3',callId:'call-prop',propertyName:'Oak Ridge',callTime:T(10)}],
  calls:[propertyCall],assignments:[],logs:[],
 });
 assert.equal(metrics.alerts,2);
 assert.equal(metrics.incidents,1);
 assert.deepEqual(metrics.rows[0].properties,['Maple Court','Oak Ridge']);
 assert.equal(metrics.rows[0].propertyLabel,'Maple Court / Oak Ridge');
});

test('each officer response is counted and timed separately',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[propertyAlert],
  calls:[propertyCall],
  assignments:[
   {id:'as1',call_id:'call-prop',unit_id:'u1',assigned_at:T(10,2),accepted_at:T(10,3),cleared_at:T(10,20)},
   {id:'as3',call_id:'call-prop',unit_id:'u3',assigned_at:T(10,8),accepted_at:T(10,9),cleared_at:T(10,20)},
  ],
  logs:[
   {id:'l1',call_id:'call-prop',unit_id:'u1',event_type:'unit_on_scene',created_date:T(10,6)},
   {id:'l3',call_id:'call-prop',unit_id:'u3',unit_name:'Unit 12',event_type:'unit_on_scene',created_date:T(10,18)},
  ],
 });
 assert.equal(metrics.officerResponses,2);
 assert.equal(metrics.rows[0].officers,2);
 const byUnit=Object.fromEntries(metrics.responses.map(row=>[row.unitId,row]));
 assert.equal(byUnit.u1.travel,4);
 assert.equal(byUnit.u3.travel,10);
 assert.equal(byUnit.u3.officer,'Unit 12');
 assert.equal(byUnit.u3.total,12);
 assert.equal(byUnit.u1.total,18);
 assert.equal(metrics.stages.travel.measured,2);
 assert.equal(metrics.stages.travel.median,7);
});

test('missing timestamps are exposed instead of being counted as zero',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[{id:'alert-4',callId:'call-open',propertyName:'Pine View',callTime:T(12)}],
  calls:[{id:'call-open',incident:'Glass break',status:'Dispatched',time_received:T(12),time_dispatched:T(12,3)}],
  assignments:[{id:'as4',call_id:'call-open',unit_id:'u4',assigned_at:T(12,3)}],
  logs:[],
 });
 const incident=metrics.rows[0];
 assert.equal(incident.dispatch,3);
 assert.equal(incident.travel,null);
 assert.equal(incident.cleared,null);
 assert.deepEqual(incident.missing,['Acknowledged','On scene','Cleared']);
 assert.equal(metrics.incomplete,1);
 assert.equal(metrics.open,1);
 assert.equal(metrics.responses[0].missingText,'Acknowledged, On scene, Cleared');
 assert.equal(metrics.stages.travel.median,null);
});

test('historical cleared property alerts resolve through the archived call record',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[{id:'alert-hist',callId:'orig-hist',propertyName:'Cedar Point',callTime:T(8),lifecycle:'resolved'}],
  calls:[{id:'archive-row',original_call_id:'orig-hist',agency_cad_number:'BPS-20261130-0007',incident:'Suspicious person',status:'Cleared',time_received:T(8),time_dispatched:T(8,4),time_on_scene:T(8,12),time_cleared:T(8,42)}],
  assignments:[{id:'as5',call_id:'orig-hist',unit_id:'u5',assigned_at:T(8,4),accepted_at:T(8,5),cleared_at:T(8,42)}],
  logs:[{id:'l5',call_id:'orig-hist',unit_id:'u5',event_type:'unit_on_scene',created_date:T(8,12)}],
 });
 assert.equal(metrics.incidents,1);
 assert.equal(metrics.cleared,1);
 assert.equal(metrics.rows[0].reference,'BPS-20261130-0007');
 assert.equal(metrics.rows[0].callMissing,false);
 assert.equal(metrics.rows[0].clearedAt,'2026-11-30T08:42:00.000Z');
 assert.equal(metrics.recent.length,1);
 assert.equal(metrics.rows[0].dispatch,4);
 assert.equal(metrics.rows[0].travel,8);
 assert.equal(metrics.rows[0].clearance,30);
 assert.equal(metrics.rows[0].total,42);
});

test('test alerts never enter the measurement',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[{...propertyAlert,id:'alert-test',isTest:true},{...propertyAlert,id:'alert-life',lifecycle:'test'}],
  calls:[propertyCall],assignments:[{id:'as1',call_id:'call-prop',unit_id:'u1',assigned_at:T(10,2)}],logs:[],
 });
 assert.equal(metrics.incidents,0);
 assert.equal(metrics.officerResponses,0);
 assert.equal(metrics.excludedAlerts,2);
});

test('a cancelled property call stays an incident but records no clearance',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[{id:'alert-5',callId:'call-cancel',propertyName:'Maple Court',callTime:T(9)}],
  calls:[{id:'call-cancel',incident:'Alarm activation',status:'Cancelled',time_received:T(9),time_dispatched:T(9,1),time_cleared:T(9,4)}],
  assignments:[{id:'as6',call_id:'call-cancel',unit_id:'u6',assigned_at:T(9,1),accepted_at:T(9,2),cleared_at:T(9,4)}],
  logs:[],
 });
 assert.equal(metrics.incidents,1);
 assert.equal(metrics.rows[0].cancelled,true);
 assert.equal(metrics.rows[0].cleared,null);
 assert.equal(metrics.cleared,0);
 assert.equal(metrics.cancelled,1);
});

test('recorded durations format without inventing values',()=>{
 assert.equal(responseDuration(null),'—');
 assert.equal(responseDuration(0.5),'30s');
 assert.equal(responseDuration(4),'4.0 min');
});

test('the analytics view measures through the property alert service, not the general call feed',()=>{
 const source=readFileSync('src/components/dispatch/cad/CadResponseAnalytics.jsx','utf8');
 assert.ok(source.includes('getPropertyResponseAnalytics'));
 assert.ok(!/entities\.DispatchCall\.count/.test(source));
 assert.ok(!/entities\.CallAssignment\.filter/.test(source));
});