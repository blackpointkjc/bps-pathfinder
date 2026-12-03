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

test('officer details show saved platoon and only active attached incidents',async()=>{
 const {unitPlatoonLabel,unitOpenCalls}=await import('../src/lib/cadUnitPresentation.js');
 assert.equal(unitPlatoonLabel({platoon:'A'}),'Platoon A');
 assert.equal(unitPlatoonLabel({platoon:'Command'}),'Company Command');
 assert.equal(unitPlatoonLabel({platoon:'Platoon B'}),'Platoon B');
 const u={id:'u',unit_number:'401',platoon:'A',current_call_id:'old'};
 const calls=[{id:'old',status:'Cleared',assigned_units:['u']},{id:'one',status:'On Scene',assigned_units:['u']},{id:'two',status:'Dispatched',pathfinder_assignment_unit_ids:['u']},{id:'three',status:'New',assigned_units:['other']},{id:'four',status:'New',property_closed:true,assigned_units:['u']},{id:'five',status:'New',property_assignments:[{unit_id:'u',active:false}]}];
 assert.deepEqual(new Set(unitOpenCalls(u,calls).map(c=>c.id)),new Set(['one','two']));
 assert.deepEqual(unitOpenCalls(u,[calls[0],calls[2+1]]),[]);
 assert.equal(rosterEventNeedsRead([{id:'u',platoon:'A'}],{type:'update',id:'u',directory_profile:true,data:{platoon:'B'}}),true);
});

test('a realtime call update stays visible on a cached CAD read without another request', async () => {
 const { build } = await import('esbuild');
 const { createRequire } = await import('node:module');
 const require = createRequire(import.meta.url);
 const bundle = await build({
  entryPoints: ['src/lib/activeDispatchCalls.js'], bundle: true, write: false, platform: 'node', format: 'cjs',
  plugins: [{ name: 'mock-cad-client', setup(builder) {
   builder.onResolve({ filter: /^@\/api\/base44Client$/ }, () => ({ path: 'cad-client', namespace: 'mock' }));
   builder.onLoad({ filter: /cad-client/, namespace: 'mock' }, () => ({ contents: `
    export const getBase44RequestHealth = () => ({});
    export const base44 = { functions: { invoke: () => globalThis.__testCadRead() } };
   ` }));
   builder.onResolve({ filter: /^@\// }, args => ({ path: require.resolve('../src/' + args.path.slice(2) + '.js') }));
  } }],
 });
 const mod = { exports: {} };
 new Function('module', bundle.outputFiles[0].text)(mod);
 const { loadActiveDispatchCallRows, recordCadRealtimeEvent } = mod.exports;
 const stamp = new Date().toISOString();
 const row = { id:'call', source:'richmond', incident:'Service call', location:'100 Example St', status:'New', time_received:stamp, updated_date:stamp };
 let reads = 0;
 globalThis.__testCadRead = async () => { reads++; return {data:{calls:[row],fetched_at:stamp}}; };
 try {
  assert.equal((await loadActiveDispatchCallRows())[0].status, 'New');
  recordCadRealtimeEvent({type:'update', data:{...row,status:'On Scene'}});
  assert.equal((await loadActiveDispatchCallRows())[0].status, 'On Scene');
  recordCadRealtimeEvent({type:'delete', id:'call'});
  assert.deepEqual(await loadActiveDispatchCallRows(), []);
  assert.equal(reads, 1);
 } finally {
  delete globalThis.__testCadRead;
 }
});
