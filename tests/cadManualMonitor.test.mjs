import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {monitorStorageKey,normalizeMonitorIds,toggleMonitorId,monitoredIncidents} from '../src/lib/cadMonitorSelection.js';
const read=path=>readFileSync(path,'utf8');
test('manual incident monitor never auto-selects; follows selected incidents and keeps different officer accounts separate',()=>{
 const calls=[{id:'a',status:'New'},{id:'b',status:'Dispatched'},{id:'c',status:'Cleared'}];
 assert.deepEqual(monitoredIncidents(calls,[]),[]);
 assert.deepEqual(monitoredIncidents(calls,['b','a','b','c','missing']).map(c=>c.id),['b','a']);
 assert.deepEqual(toggleMonitorId(['b'],'a'),['b','a']);
 assert.deepEqual(toggleMonitorId(['b','a'],'b'),['a']);
 assert.deepEqual(normalizeMonitorIds(['a','a','',null,42]),['a']);
 assert.notEqual(monitorStorageKey('officer-a'),monitorStorageKey('officer-b'));
});
test('Aa drives one shared account-specific zoom for every workspace, not separate CAD page zooms',()=>{
 const aa=read('src/components/DisplayPreferences.jsx'),layout=read('src/Layout.jsx'),css=read('src/workspace-viewport.css');
 assert.ok(aa.includes('Workspace zoom (all pages)'));assert.ok(aa.includes('CadZoomControls'));assert.ok(aa.includes('bps-cad-display-changed'));
 assert.ok(layout.includes('style={{zoom:workspaceScale}}'));assert.ok(layout.includes('bps-cad-display-changed'));
 assert.ok(css.includes('width:auto!important'));assert.ok(css.includes('container-type:inline-size'));
 for(const path of ['src/pages/CADCenter.jsx','src/pages/CommandDashboard.jsx','src/pages/DispatchCenter.jsx']){
  const page=read(path);assert.ok(!page.includes('<CadZoomControls'));assert.ok(!page.includes('style={{zoom:'));
 }
});
