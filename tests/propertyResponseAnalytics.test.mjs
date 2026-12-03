import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {buildPropertyResponseMetrics,responseDuration} from '../src/lib/propertyResponseMetrics.js';

const close=(actual,expected,tolerance=0.02)=>assert.ok(Math.abs(actual-expected)<tolerance,`expected ${expected}, received ${actual}`);

// ---------------------------------------------------------------------------
// Real historical property alerts (production records, stored strings verbatim).
// Base44 server stamps arrive without a zone suffix; officer stamps carry Z.
// ---------------------------------------------------------------------------
const C17958='6b0bb95e62fd1ad332efff06';
const C17626='6b0b6b94a0aec758eeab292c';
const C16668='6b0a4275422c17459f1aa195';
const C16587='6b0a30a3ea2a27b893459787';
const C19837='6b0de9a50181f56a413e6586';

const historical={
 calls:[
  {id:C17958,agency_cad_number:'BPS-202611-17958',incident:'Alarm activation',status:'Cleared',
   time_received:'2026-11-29T05:30:00.000Z',time_dispatched:'2026-11-29T05:34:23.962Z',time_cleared:'2026-11-29T05:48:00.063Z',
   created_date:'2026-11-29T05:34:22.695000'},
  {id:C17626,agency_cad_number:'BPS-202611-17626',incident:'Alarm activation',status:'Cleared',
   time_received:'2026-11-28T23:57:00.000Z',time_dispatched:'2026-11-29T00:02:30.315Z',time_cleared:'2026-11-29T00:46:17.602Z',
   created_date:'2026-11-29T00:02:28.744000'},
  {id:C16668,agency_cad_number:'BPS-202611-16668',incident:'Alarm activation',status:'Cleared',
   time_received:'2026-11-28T02:49:00.000Z',time_dispatched:'2026-11-28T02:54:47.408Z',time_cleared:'2026-11-28T04:31:13.473Z',
   created_date:'2026-11-28T02:54:45.984000'},
  {id:C16587,agency_cad_number:'BPS-202611-16587',incident:'Alarm activation',status:'On Scene',
   time_received:'2026-11-28T01:22:00.000Z',time_dispatched:'2026-11-28T01:52:58.930Z',time_cleared:'2026-11-28T02:04:00.482Z',
   time_closed:'2026-11-28T02:34:37.027Z',created_date:'2026-11-28T01:38:43.753000'},
  {id:C19837,agency_cad_number:'BPS-202611-19837',incident:'Alarm activation',status:'Cleared',
   time_received:'2026-11-30T21:20:00.000Z',time_cleared:null,time_closed:'2026-11-30T22:15:40.363Z',
   created_date:'2026-11-30T21:24:53.823000'},
 ],
 alerts:[
  {id:'alert-17958',callId:C17958,propertyName:'Property 17958',callTime:'2026-11-29T05:30:00.000Z',lifecycle:'active'},
  {id:'alert-17626',callId:C17626,propertyName:'Property 17626',callTime:'2026-11-28T23:57:00.000Z',lifecycle:'active'},
  {id:'alert-16668',callId:C16668,propertyName:'Property 16668',callTime:'2026-11-28T02:49:00.000Z',lifecycle:'active'},
  {id:'alert-16587',callId:C16587,propertyName:'Property 16587',callTime:'2026-11-28T01:22:00.000Z',lifecycle:'active'},
  {id:'alert-19837',callId:C19837,propertyName:'Property 19837',callTime:'2026-11-30T21:20:00.000Z',lifecycle:'active'},
 ],
 assignments:[
  {id:'as-17958',call_id:C17958,unit_id:'u-hiers',assigned_at:'2026-11-29T05:34:23.962Z',accepted_at:'2026-11-29T05:37:37.314Z',cleared_at:'2026-11-29T05:48:00.063Z',status:'cleared'},
  {id:'as-17626',call_id:C17626,unit_id:'u-hiers',assigned_at:'2026-11-29T00:02:30.315Z',accepted_at:'2026-11-29T00:03:37.906Z',cleared_at:'2026-11-29T00:46:17.602Z',status:'cleared'},
  {id:'as-16668-hiers',call_id:C16668,unit_id:'u-hiers',assigned_at:'2026-11-28T02:54:47.408Z',accepted_at:'2026-11-28T04:31:02.896Z',cleared_at:'2026-11-28T04:31:13.473Z',status:'cleared'},
  {id:'as-16668-sherrill',call_id:C16668,unit_id:'u-sherrill',assigned_at:'2026-11-28T02:54:47.408Z',accepted_at:null,cleared_at:'2026-11-28T04:00:48.144Z',status:'cleared'},
  {id:'as-16587',call_id:C16587,unit_id:'u-hiers',assigned_at:'2026-11-28T01:52:58.867Z',accepted_at:null,cleared_at:'2026-11-28T02:04:00.482Z',status:'cleared'},
 ],
 logs:[
  {id:'l-17958-1',call_id:C17958,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_dispatched',created_date:'2026-11-29T05:34:24.947000'},
  {id:'l-17958-2',call_id:C17958,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_acknowledged',created_date:'2026-11-29T05:37:37.898000'},
  {id:'l-17958-3',call_id:C17958,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_on_scene',created_date:'2026-11-29T05:37:47.446000'},
  {id:'l-17958-4',call_id:C17958,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_cleared',created_date:'2026-11-29T05:48:00.283000'},
  {id:'l-17626-1',call_id:C17626,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_dispatched',created_date:'2026-11-29T00:02:31.325000'},
  {id:'l-17626-2',call_id:C17626,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_acknowledged',created_date:'2026-11-29T00:03:38.403000'},
  {id:'l-17626-3',call_id:C17626,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_on_scene',created_date:'2026-11-29T00:07:54.742000'},
  {id:'l-17626-4',call_id:C17626,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_cleared',created_date:'2026-11-29T00:46:17.869000'},
  {id:'l-16668-1',call_id:C16668,unit_id:'u-sherrill',unit_name:'Lt Colonel Sherrill',event_type:'unit_dispatched',created_date:'2026-11-28T02:54:48.020000'},
  {id:'l-16668-2',call_id:C16668,unit_id:'u-sherrill',unit_name:'Lt Colonel Sherrill',event_type:'unit_on_scene',created_date:'2026-11-28T03:53:57.304000'},
  {id:'l-16668-3',call_id:C16668,unit_id:'u-sherrill',unit_name:'Lt Colonel Sherrill',event_type:'unit_cleared',created_date:'2026-11-28T04:00:48.436000'},
  {id:'l-16668-4',call_id:C16668,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_acknowledged',created_date:'2026-11-28T04:31:03.396000'},
  {id:'l-16668-5',call_id:C16668,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_cleared',created_date:'2026-11-28T04:31:13.721000'},
  {id:'l-16587-1',call_id:C16587,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_dispatched',created_date:'2026-11-28T01:52:59.102000'},
  {id:'l-16587-2',call_id:C16587,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_on_scene',created_date:'2026-11-28T02:03:40.739000'},
  {id:'l-16587-3',call_id:C16587,unit_id:'u-hiers',unit_name:'Colonel Hiers',event_type:'unit_cleared',created_date:'2026-11-28T02:04:00.915000'},
  {id:'l-19837-1',call_id:C19837,unit_id:'',unit_name:'',event_type:'property_alert',created_date:'2026-11-30T21:24:53.977000'},
 ],
};

const historicalMetrics=()=>buildPropertyResponseMetrics(historical);

test('server stamps without a zone are read as UTC in a non-UTC browser, and are not hand-shifted by five hours',()=>{
 const file=pathToFileURL(new URL('../src/lib/easternTime.js',import.meta.url).pathname).href;
 const script=`
  const {easternTimestampMs}=await import(${JSON.stringify(file)});
  const out={};
  for(const [key,value] of Object.entries({winter:'2026-11-29T05:34:24.947000',summer:'2026-07-15T05:34:24.947000'})){
    out[key]={naive:Date.parse(value),normalized:easternTimestampMs(value),utc:Date.parse(value+'Z')};
  }
  console.log(JSON.stringify(out));
 `;
 const parsed=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',script],{env:{...process.env,TZ:'America/New_York'},encoding:'utf8'}));
 // The zone-less server stamp is the UTC instant it really is, in both seasons.
 assert.equal(parsed.winter.normalized,parsed.winter.utc);
 assert.equal(parsed.summer.normalized,parsed.summer.utc);
 // A naive browser parse is what produced the impossible 300-minute travel times.
 assert.equal(parsed.winter.naive-parsed.winter.normalized,5*3600*1000);
 assert.equal(parsed.summer.naive-parsed.summer.normalized,4*3600*1000);
});

test('historical BPS-202611-17958 measures real officer minutes, not 300-minute offsets',()=>{
 const row=historicalMetrics().rows.find(item=>item.reference==='BPS-202611-17958');
 close(row.dispatch,4.40);close(row.acknowledgement,3.22);close(row.travel,3.40);
 close(row.clearance,10.21);close(row.total,18.01);
 assert.equal(row.outcome,'officer_cleared');
 assert.equal(row.complete,true);
});

test('historical BPS-202611-17626 and 16587 keep their recorded durations and officer clearance',()=>{
 const metrics=historicalMetrics();
 const row=metrics.rows.find(item=>item.reference==='BPS-202611-17626');
 close(row.dispatch,5.51);close(row.travel,5.41);close(row.total,49.30);
 const late=metrics.rows.find(item=>item.reference==='BPS-202611-16587');
 close(late.travel,10.70);close(late.total,42.02);
 // The feed still says "On Scene"; the officer's own clear is what counts.
 assert.equal(late.status,'On Scene');
 assert.equal(late.outcome,'officer_cleared');
 assert.equal(late.externalClosedAt,null);
});

test('historical BPS-202611-16668 counts both officers separately',()=>{
 const metrics=historicalMetrics();
 const row=metrics.rows.find(item=>item.reference==='BPS-202611-16668');
 assert.equal(row.officers,2);
 close(row.travel,59.16);close(row.total,102.23);
 const responses=metrics.responses.filter(item=>item.reference==='BPS-202611-16668');
 assert.equal(responses.length,2);
 const hiers=responses.find(item=>item.unitId==='u-hiers');
 const sherrill=responses.find(item=>item.unitId==='u-sherrill');
 assert.equal(hiers.travel,null);
 close(sherrill.travel,59.16);close(sherrill.clearance,6.85);
 assert.ok(hiers.missing.includes('On scene'));
});

test('historical BPS-202611-19837 has no officer and stays out of every response measure',()=>{
 const metrics=historicalMetrics();
 const unstaffed=metrics.unstaffedRows.find(item=>item.reference==='BPS-202611-19837');
 assert.ok(unstaffed);
 assert.equal(unstaffed.externalClosedAt,'2026-11-30T22:15:40.363Z');
 assert.equal(metrics.rows.some(item=>item.reference==='BPS-202611-19837'),false);
 assert.equal(metrics.unstaffed,1);
 // Five alerts, four with officers: only those four are measured.
 assert.equal(metrics.alerts,5);
 assert.equal(metrics.incidents,4);
 assert.equal(metrics.officerResponses,5);
 assert.equal(metrics.cleared,4);
 assert.equal(metrics.open,0);
 // The unstaffed alert has no stamps at all and still must not be "missing".
 assert.equal(metrics.incomplete,1);
 assert.equal(metrics.stages.travel.measured,4);
 close(metrics.stages.travel.median,8.05);
});

test('external feed closure is never counted as an officer clearance',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[{id:'alert-ext',callId:'call-ext',propertyName:'Pine View',callTime:'2026-11-20T12:00:00.000Z'}],
  calls:[{id:'call-ext',incident:'Alarm activation',status:'Cleared',time_received:'2026-11-20T12:00:00.000Z',time_cleared:'2026-11-20T13:30:00.000Z',time_closed:'2026-11-20T13:35:00.000Z'}],
  assignments:[{id:'as-ext',call_id:'call-ext',unit_id:'u1',assigned_at:'2026-11-20T12:05:00.000Z',cleared_at:null}],
  logs:[{id:'l-ext',call_id:'call-ext',unit_id:'u1',event_type:'unit_on_scene',created_date:'2026-11-20T12:20:00.000000'}],
 });
 const row=metrics.rows[0];
 assert.equal(row.outcome,'external_closed');
 assert.equal(row.cleared,null);
 assert.equal(row.clearedAt,null);
 assert.equal(row.externalClosedAt,'2026-11-20T13:30:00.000Z');
 assert.equal(metrics.cleared,0);
 assert.equal(metrics.externallyClosed,1);
 assert.equal(metrics.stages.clearance.measured,0);
 assert.ok(row.missing.includes('Officer clearance'));
});

test('officer on scene without clearance stays open, not complete',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[{id:'alert-scene',callId:'call-scene',propertyName:'Cedar Point',callTime:'2026-11-20T12:00:00.000Z'}],
  calls:[{id:'call-scene',incident:'Alarm activation',status:'On Scene',time_received:'2026-11-20T12:00:00.000Z'}],
  assignments:[{id:'as-scene',call_id:'call-scene',unit_id:'u1',assigned_at:'2026-11-20T12:04:00.000Z',accepted_at:'2026-11-20T12:05:00.000Z'}],
  logs:[{id:'l-scene',call_id:'call-scene',unit_id:'u1',event_type:'unit_on_scene',created_date:'2026-11-20T12:18:00.000000'}],
 });
 const row=metrics.rows[0];
 assert.equal(row.outcome,'on_scene');
 assert.equal(row.complete,false);
 assert.deepEqual(row.missing,['Officer clearance']);
 assert.equal(metrics.open,1);
 assert.equal(metrics.cleared,0);
});

test('contradictory stamps are rejected as invalid instead of producing a Complete label',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[{id:'alert-bad',callId:'call-bad',propertyName:'Oak Ridge',callTime:'2026-11-20T12:00:00.000Z'}],
  calls:[{id:'call-bad',incident:'Alarm activation',status:'Cleared',time_received:'2026-11-20T12:00:00.000Z'}],
  assignments:[{id:'as-bad',call_id:'call-bad',unit_id:'u1',assigned_at:'2026-11-20T12:30:00.000Z',cleared_at:'2026-11-20T12:10:00.000Z'}],
  logs:[{id:'l-bad',call_id:'call-bad',unit_id:'u1',event_type:'unit_on_scene',created_date:'2026-11-20T12:10:00.000000'}],
 });
 const row=metrics.rows[0];
 assert.equal(row.complete,false);
 assert.ok(row.invalid.includes('On scene before assignment'));
 assert.ok(row.invalid.includes('Officer clearance before assignment'));
 assert.equal(row.cleared,null);
 assert.equal(metrics.invalidStamps,1);
});

test('a partial read is reported and never presented as a complete count',()=>{
 const metrics=buildPropertyResponseMetrics({...historical,partial:true});
 assert.equal(metrics.partial,true);
 const analytics=readFileSync('src/components/dispatch/cad/CadResponseAnalytics.jsx','utf8');
 assert.ok(analytics.includes('not a complete total'));
 const fn=readFileSync('base44/functions/getPropertyResponseAnalytics/entry.ts','utf8');
 assert.ok(fn.includes('partial: warnings.length > 0'));
 assert.ok(fn.includes('offset'),'officer records must be read with supported pagination');
 assert.ok(!/asServiceRole\.entities\.(CallAssignment|CallStatusLog|PropertyAlert|DispatchCall|CallHistory)/.test(fn),'records must be read with the caller token so entity rules still apply');
 assert.ok(!/'call_cleared'/.test(fn),'external call closure must not be treated as officer clearance');
});

test('several property alerts on one call deduplicate into a single incident',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[
   {id:'alert-a',callId:'call-1',propertyName:'Maple Court',callTime:'2026-11-20T12:00:00.000Z'},
   {id:'alert-b',callId:'call-1',propertyName:'Oak Ridge',callTime:'2026-11-20T12:00:00.000Z'},
  ],
  calls:[{id:'call-1',incident:'Alarm',status:'Cleared',time_received:'2026-11-20T12:00:00.000Z'}],
  assignments:[{id:'as-1',call_id:'call-1',unit_id:'u1',assigned_at:'2026-11-20T12:04:00.000Z',cleared_at:'2026-11-20T12:20:00.000Z'}],
  logs:[{id:'l-1',call_id:'call-1',unit_id:'u1',event_type:'unit_on_scene',created_date:'2026-11-20T12:10:00.000000'}],
 });
 assert.equal(metrics.alerts,2);
 assert.equal(metrics.incidents,1);
 assert.deepEqual(metrics.rows[0].properties,['Maple Court','Oak Ridge']);
 assert.equal(metrics.rows[0].propertyLabel,'Maple Court / Oak Ridge');
});

test('a general agency call with no property alert is excluded even when assigned',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[historical.alerts[0]],
  calls:[historical.calls[0],{id:'call-grac',incident:'Traffic crash',agency:'RPD',status:'Cleared',source:'grac_rva',source_channel:'grac_richmond',time_received:'2026-11-29T11:00:00.000Z'}],
  assignments:[...historical.assignments,{id:'as-grac',call_id:'call-grac',unit_id:'u9',assigned_at:'2026-11-29T11:05:00.000Z',cleared_at:'2026-11-29T11:50:00.000Z'}],
  logs:[{id:'l-grac',call_id:'call-grac',unit_id:'u9',event_type:'unit_on_scene',created_date:'2026-11-29T11:15:00.000000'}],
 });
 assert.deepEqual(metrics.rows.map(row=>row.reference),['BPS-202611-17958']);
 assert.equal(metrics.officerResponses,1);
});

test('an agency call carrying a persisted property alert is measured, whatever its source label',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[{id:'alert-grac',callId:'call-grac',propertyName:'Oak Ridge',callTime:'2026-11-29T11:00:00.000Z'}],
  calls:[{id:'call-grac',incident:'Traffic crash',status:'Cleared',source:'grac_rva',time_received:'2026-11-29T11:00:00.000Z'}],
  assignments:[{id:'as-grac',call_id:'call-grac',unit_id:'u9',assigned_at:'2026-11-29T11:05:00.000Z',cleared_at:'2026-11-29T11:50:00.000Z'}],
  logs:[{id:'l-grac',call_id:'call-grac',unit_id:'u9',event_type:'unit_on_scene',created_date:'2026-11-29T11:15:00.000000'}],
 });
 assert.equal(metrics.incidents,1);
 close(metrics.rows[0].travel,10);close(metrics.rows[0].total,50);
});

test('test alerts never enter the measurement',()=>{
 const metrics=buildPropertyResponseMetrics({
  alerts:[{...historical.alerts[0],id:'alert-test',isTest:true},{...historical.alerts[0],id:'alert-life',lifecycle:'test'}],
  calls:historical.calls,assignments:historical.assignments,logs:historical.logs,
 });
 assert.equal(metrics.incidents,0);
 assert.equal(metrics.unstaffed,0);
 assert.equal(metrics.excludedAlerts,2);
});

test('recorded durations format without inventing values',()=>{
 assert.equal(responseDuration(null),'—');
 assert.equal(responseDuration(0.5),'30s');
 assert.equal(responseDuration(4),'4.0 min');
});
test('agency closure releases an assignment without reporting officer clearance', () => {
 const result = buildPropertyResponseMetrics({
  alerts: [{callId:'released'}],
  calls: [{id:'released', time_closed:'2026-11-20T12:25:00Z'}],
  assignments: [{call_id:'released', unit_id:'u1', assigned_at:'2026-11-20T12:05:00Z', cleared_at:'2026-11-20T12:25:00Z'}],
  logs: [{call_id:'released', unit_id:'u1', event_type:'unit_enroute', created_date:'2026-11-20T12:08:00Z'}],
 });
 assert.equal(result.rows[0].outcome,'external_closed');
 assert.equal(result.responses[0].cleared,null);
 assert.equal(result.responses[0].dispatch,null);
 assert.equal(result.responses[0].enRoute,Date.parse('2026-11-20T12:08:00Z'));
 assert.equal(result.responses[0].assignmentReleased,Date.parse('2026-11-20T12:25:00Z'));
});

test('the analytics endpoint retrieves more than 300 alerts through its two index cursors', async () => {
 const { transformSync } = await import('esbuild');
 const source = readFileSync('base44/functions/getPropertyResponseAnalytics/entry.ts', 'utf8')
  .replace(/^import .*;$/gm, '');
 const compiled = transformSync(source, { loader: 'ts', format: 'cjs' }).code;
 const stamp = new Date(Date.now() - 60000).toISOString();
 const records = Array.from({ length: 350 }, (_, id) => ({ id: String(id), callTime: stamp, created_date: stamp }));
 const db = {
  PropertyAlert: { filter: async (query, sort, limit, offset) => records.slice(offset, offset + limit) },
 };
 const mod = { exports: {} };
 new Function('module', 'createClientFromRequest', 'portalSessionState', compiled)(
  mod, () => ({ auth: { me: async () => ({ role: 'admin' }) }, entities: db }), async () => ({ state: 'valid' }),
 );
 let cursor;
 const ids = new Set();
 do {
  const request = new Request('https://example.test/analytics', {
   method: 'POST',
   body: JSON.stringify({ range: '7d', windowEnd: stamp, paged: true, cursor }),
  });
  const response = await mod.exports.default(request);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.partial, false);
  assert.equal(result.truncated, false);
  for (const alert of result.alerts) ids.add(alert.id);
  cursor = result.nextCursor;
 } while (cursor);
 assert.equal(ids.size, 350);
});
