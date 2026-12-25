import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
// Render the real workspace component. Isolate provider-bound children so
// this test never opens a Base44 preview, makes requests or starts a map SDK.
const bundle=await build({entryPoints:['src/components/dispatch/cad/UnifiedCadGrid.jsx'],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',external:['react','react/jsx-runtime','react-dom'],loader:{'.css':'empty'},plugins:[{name:'isolate-operational-panels',setup(b){
 b.onResolve({filter:/^(\.\.\/TacticalCommandMap|\.\.\/CommandIncidentDetails|\.\/CadIncidentComments)$/},args=>({path:args.path,namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:'export default function Panel(){return null;}',loader:'js'}));
 b.onResolve({filter:/^@\//},args=>({path:require.resolve('../src/'+args.path.slice(2)+'.js')}));
 }}]});
const mod={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(require,mod,mod.exports);
const Workspace=mod.exports.default;
const pending={id:'pending',status:'New',incident:'Alarm',location:'100 Test St',assigned_units:[]};
const active={id:'active',status:'Dispatched',incident:'Assist',location:'200 Test St',assigned_units:['u1']};
const props={calls:[pending,active],allCalls:[pending,active],units:[{id:'u1',unit_number:'100',status:'Available',session_active:true}],priorityOf:()=> 'medium',priorities:{medium:{label:'P3 · Standard'}},identifierOf:c=>({value:c.id}),incidentOf:c=>c.incident,elapsedOf:()=> '1m',callDistrict:()=> 'Test district',showMap:true,canManage:true,query:'',agency:'all'};
const render=extra=>renderToStaticMarkup(React.createElement(Workspace,{...props,...extra}));
test('monitor view has real pending/active queues and units without a vacant incident editor',()=>{
 const html=render({});
 assert.match(html,/data-selected="false"/);
 assert.match(html,/Pending incidents \(1\)/);assert.match(html,/Active incidents \(1\)/);
 assert.match(html,/cc-radio-row/);assert.match(html,/100 Test St/);
 assert.ok(!html.includes('aria-label="Selected incident"'));
 assert.match(html,/aria-label="Live map"/);
});
test('selected call opens a tabbed center editor with comments beside it and preserves both queues',()=>{
 const html=render({detail:active});
 assert.match(html,/data-selected="true"/);assert.match(html,/aria-label="Open incidents"/);
 assert.match(html,/role="tab" aria-selected="true">active/);
 assert.match(html,/cc-editor-comments/);assert.match(html,/Pending incidents \(1\)/);assert.match(html,/Active incidents \(1\)/);
});
test('draft is rendered inline rather than obscuring the live queues; layout contains monitor and selected compositions',()=>{
 const html=render({draftOpen:true,draft:React.createElement('div',null,'Test unsaved draft')});
 assert.match(html,/data-draft="true"/);assert.match(html,/Test unsaved draft/);assert.match(html,/Pending incidents \(1\)/);assert.match(html,/Active incidents \(1\)/);
 const css=readFileSync('src/components/dispatch/cad/unified-cad-grid.css','utf8');
 assert.ok(css.includes('grid-template-areas:"units pending active map"'));
 assert.ok(css.includes('grid-template-areas:"units pending incident active map"'));
 const intake=readFileSync('src/components/dispatch/CreateCallDialog.jsx','utf8');
 assert.ok(intake.includes('if(inline)'));assert.ok(intake.includes("invoke('createDispatchCall'"));
});

test('officer board shows the wider pending queue and no dispatcher or map controls even with dispatcher capability props',()=>{
 const html=render({officerMode:true,showMap:true,canManage:true,detail:active,propertyIds:new Set(['pending'])});
 assert.match(html,/cc-officer-workspace/);
 assert.match(html,/data-map="false"/);
 assert.match(html,/Property calls · Last 12 hours \(1\)/);
 assert.match(html,/Expand/);
 assert.ok(!html.includes('aria-label="Live map"'));
 assert.ok(!html.includes('Field initiated'));
 assert.ok(!html.includes('> Map</button>'));
});
test('officer command contains manual call pins, not duplicated filters or toolbar',()=>{
 const html=render({officerMode:true,monitoredIds:['pending'],onTogglePin:()=>{},dutyControl:React.createElement('button',null,'My status')});
 assert.ok(!html.includes('Find incident · CAD number'));assert.ok(!html.includes('All agencies'));
 assert.ok(!html.includes('Browser full screen'));assert.ok(!html.includes('Reset filters'));
 assert.match(html,/aria-label="Stop monitoring pending"/);assert.match(html,/aria-label="Monitor active"/);
 assert.match(html,/My status/);
});

test('property log displays closed and assigned incidents newest first, with officer names and no duplicate active incident',()=>{
 const now=Date.now(),recent={...active,time_received:new Date(now-3600000).toISOString(),property_log:true,property_closed:false,property_read_only:false,property_record_available:true,property_names:['Example property'],property_assignments:[{unit_id:'u1',label:'Unit 100 Officer Example',status:'on_scene',active:true}]};
 const closed={...pending,id:'closed',status:'Cleared',time_received:new Date(now-4*3600000).toISOString(),property_log:true,property_closed:true,property_read_only:true,property_record_available:true,property_assignments:[{unit_id:'u1',label:'Unit 100 Officer Example',status:'cleared',active:false}]};
 const old={...closed,id:'old',time_received:new Date(now-13*3600000).toISOString()};
 const html=render({officerMode:true,propertyRows:[recent,old,closed],detail:closed,monitoredIds:[],onTogglePin:()=>{}});
 assert.match(html,/Property calls · Last 12 hours \(2\)/);
 assert.match(html,/Closed · Cleared/);assert.match(html,/Unit 100 Officer Example/);
 assert.match(html,/Read-only property incident record/);assert.ok(!html.includes('Monitor closed'));assert.ok(!html.includes('Monitor old'));
 assert.ok(html.indexOf('Closed · Cleared')>html.indexOf('Unit 100 Officer Example (On Scene)'));
 assert.match(html,/Government Agency Calls \(1\)/);
});

test('officer board has independent property and other live lists, both queues default, and accessible navigation',()=>{
 const html=render({officerMode:true,propertyIds:new Set(['pending']),dutyControl:React.createElement('button',null,'My status')});
 assert.match(html,/data-view="queues"/);
 assert.match(html,/data-queue-side="property"/);
 assert.match(html,/data-queue-side="other"/);
 assert.match(html,/aria-label="Property calls · Last 12 hours list"/);
 assert.match(html,/aria-label="Government Agency Calls list"/);
 assert.ok(html.indexOf('data-queue-side="property"')<html.indexOf('data-queue-side="other"'));
 assert.match(html,/>Both queues<\//);
 assert.equal((html.match(/>My status<\//g)||[]).length,1);
 const css=readFileSync('src/components/dispatch/cad/unified-cad-grid.css','utf8');
 assert.ok(css.includes('grid-template-areas:"pending active"'));
 assert.ok(css.includes('grid-template-areas:"pending units active"'));
 assert.ok(css.includes('overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain'));
 assert.ok(css.includes('@container(max-width:640px)'));
});

test('officer queues render compact incident rows with distinct priority and response fields', () => {
 const html=render({
  officerMode:true,
  onTogglePin:()=>{},
  priorityOf:call=>call.id==='active'?'critical':'high',
  priorities:{critical:{label:'P1 · Critical'},high:{label:'P2 · High'}},
 });
 assert.equal((html.match(/class="cad-incident-row"/g)||[]).length,2);
 assert.match(html,/data-priority="critical" data-closed="false"/);
 assert.match(html,/class="cad-incident-priority">P1/);
 assert.match(html,/class="cad-incident-priority">P2/);
 assert.match(html,/class="cad-incident-response"><strong>Dispatched<\/strong><span>100<\/span>/);
 assert.match(html,/aria-label="Monitor active"/);
 assert.doesNotMatch(html,/class="cc-call-wrap"/);
});

test('unit roster gives the middle panel a readable minimum width, full names and statuses, and an expanded roster',()=>{
 const html=render({officerMode:true,units:[{id:'u1',unit_number:'102',rank:'Lt Colonel',last_name:'Example',status:'On Scene',session_active:true}]});
 assert.match(html,/Unit 102/);assert.match(html,/Lt Colonel Example/);assert.match(html,/pf-roster-duty">On scene/);
 assert.match(html,/aria-label="Unit roster"/);assert.match(html,/Full roster/);
 const css=readFileSync('src/components/dispatch/cad/unified-cad-grid.css','utf8');
 assert.ok(css.includes('minmax(320px,23%)'));
 assert.ok(css.includes('@container(min-width:1400px)'));
 assert.ok(css.includes('grid-template-areas:"pending units active"'));
 assert.ok(css.includes('repeat(auto-fit,minmax(min(100%,300px),1fr))'));
});

test('command unit roster lists only signed-in officers without losing assigned-unit identities',()=>{
 const units=[
  {id:'u1',unit_number:'100',rank:'Colonel',last_name:'SignedIn',status:'Available',session_active:true},
  {id:'u2',unit_number:'102',rank:'Lt Colonel',last_name:'StaleSession',status:'Busy',session_active:true,connection_stale:true,presence_state:'stale'},
  {id:'u3',unit_number:'400',rank:'Lieutenant',last_name:'SignedOut',status:'Out of Service',session_active:false,clocked_in:true},
  {id:'u4',unit_number:'401',rank:'Lieutenant',last_name:'NoSession',status:'Available',clocked_in:true},
  {id:'u5',unit_number:'650',rank:'Officer',last_name:'SignedInOOS',status:'Out of Service',session_active:true}
 ];
 const html=render({officerMode:true,units});
 const panel=html.slice(html.indexOf('aria-label="Units"'),html.indexOf('data-queue-side="property"'));
 assert.match(panel,/Unit roster \(3\)/);
 assert.match(panel,/SignedIn/);assert.match(panel,/StaleSession/);assert.match(panel,/SignedInOOS/);
 assert.doesNotMatch(panel,/SignedOut|NoSession/);
 assert.match(render({officerMode:true,units:[units[2],units[3]]}),/No officers currently signed in/);
 const dispatch=render({officerMode:false,units});
 assert.match(dispatch,/Units \(5\)/);
});

test('Operations renders real property and agency totals, ranked unit status and incident actions', async () => {
 const operationsBundle = await build({
  entryPoints: ['src/components/dispatch/cad/CadOperations.jsx'],
  bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  external: ['react', 'react/jsx-runtime', 'react-dom'],
  plugins: [{ name: 'isolate-map-sdk', setup(builder) {
   builder.onResolve({ filter: /^\.\.\/TacticalCommandMap$/ }, () => ({ path: 'map', namespace: 'mock' }));
   builder.onLoad({ filter: /^map$/, namespace: 'mock' }, () => ({ contents: 'export default function Map(){return null;}' }));
   builder.onResolve({ filter: /^@\// }, args => ({ path: require.resolve('../src/' + args.path.slice(2) + '.js') }));
  } }],
 });
 const loaded = { exports: {} };
 new Function('require', 'module', 'exports', operationsBundle.outputFiles[0].text)(require, loaded, loaded.exports);
 const html = renderToStaticMarkup(React.createElement(loaded.exports.default, {
  calls: [pending, active, { ...active, id: 'closed', status: 'Cleared' }],
  units: [{ id: 'u1', unit_number: '100', rank: 'Sergeant', last_name: 'Example', status: 'Available', session_active: true }],
  propertyIds: new Set(['pending']),
  propertyLog: {rows:[{id:'archived-property',status:'Cleared',incident:'Archived property alarm',time_received:new Date().toISOString()}]},
 }));
 assert.match(html, /Archived property alarm/);
 assert.match(html, /Property <b>2<\/b>/);
 assert.match(html, /Government Agency <b>1<\/b>/);
 assert.match(html, /Select incident REFERENCE PENDING/);
 assert.match(html, /Sergeant Example/);
 assert.match(html, /Live operations map/);
 assert.match(html, /Waiting for assignment/);
 assert.match(html, /Incident details/);
 assert.match(html, /Unit status/);
 assert.doesNotMatch(html, /New incident/);
});
