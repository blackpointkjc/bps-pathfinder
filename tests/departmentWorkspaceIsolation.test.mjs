import {test} from 'node:test';
import assert from 'node:assert/strict';
import {departmentOperationsModules,operationalWorkspaceLaunches,operationalRouteLinks,isOperationalWorkspacePage,cadAdditionalTools} from '../src/lib/departmentWorkspace.js';
import {consolidatedOperationsModules,consolidatedFavorites,consolidatedUsage,searchConsolidatedOperations,familyPages} from '../src/lib/operationsToolFamilies.js';
import {canAccessPage} from '../src/lib/workspaceAccess.js';
const owner={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access','dispatch']};
const roles=[owner,{role:'officer'},{role:'supervisor'},{role:'admin'},{role:'dispatch'},{role:'cad_access'},{role:'hr'},{role:'client'},{...owner,disabled:true}];
test('department directory removes CAD and dispatch, even from mixed tool families',()=>{
 for(const user of roles){
  const mod=departmentOperationsModules(user),tools=mod.flatMap(m=>m.tools);
  assert.ok(!mod.some(m=>m.id==='response'));
  assert.ok(tools.every(t=>!isOperationalWorkspacePage(t.page)&&!isOperationalWorkspacePage(t.targetPage)));
  assert.ok(tools.flatMap(familyPages).every(p=>!isOperationalWorkspacePage(p)));
  for(const t of tools)assert.ok((t.sections||[]).every(s=>!isOperationalWorkspacePage(s.page)&&!isOperationalWorkspacePage(s.targetPage)));
  assert.ok(tools.every(t=>canAccessPage(user,t.page)));
  const saved=['CADCenter','DispatchCenter','Navigation','OfficerDispatchQueue','DispatcherShiftReports'];
  assert.deepEqual(consolidatedFavorites(saved,tools),[]);
  const usage=Object.fromEntries(saved.map(p=>[p,{count:5,lastAt:200}]));
  assert.deepEqual(consolidatedUsage(usage,tools),{});
  for(const q of ['CAD command console','dispatch shift reports','tactical navigation'])assert.deepEqual(searchConsolidatedOperations(mod,q),[]);
  // Retain all non-operational original routes.
  const expected=consolidatedOperationsModules(user).flatMap(m=>m.tools).flatMap(familyPages).filter(p=>!isOperationalWorkspacePage(p));
  assert.deepEqual(tools.flatMap(familyPages).sort(),expected.sort());
 }
});
test('only authorized operational entry points, with officer-specific fallback and no new grant',()=>{
 assert.equal(operationalWorkspaceLaunches(owner).cad,'CADCenter');
 assert.equal(operationalWorkspaceLaunches(owner).dispatch,'DispatchCenter');
 assert.equal(operationalWorkspaceLaunches({role:'officer'}).cad,'OfficerDispatchQueue');
 assert.equal(operationalWorkspaceLaunches({role:'officer'}).dispatch,null);
 assert.equal(operationalWorkspaceLaunches({role:'dispatch'}).cad,null);
 assert.equal(operationalWorkspaceLaunches({role:'dispatch'}).dispatch,'DispatchCenter');
 for(const u of roles){
  const {cad,dispatch,cadUnread,dispatchUnread}=operationalWorkspaceLaunches(u);
  for(const p of [cad,dispatch,...cadUnread,...dispatchUnread].filter(Boolean))assert.ok(canAccessPage(u,p));
  assert.ok(!cadUnread.some(p=>dispatchUnread.includes(p)));
  assert.ok(!operationalRouteLinks(u,'Home').length);
 }
});
test('operational links exclude admin location and dispatch configuration',()=>{
 for(const u of roles){
  for(const item of cadAdditionalTools(u))assert.ok(canAccessPage(u,item.page));
  for(const p of ['CallsForService','OfficerDispatchQueue','AdminLocationTracker','ActiveTracker','AdminAutoDispatchControls','BOLOAlerts','DispatcherShiftReports']){
   for(const item of operationalRouteLinks(u,p,true))assert.ok(canAccessPage(u,item.page));
  }
 }
 assert.deepEqual(operationalRouteLinks({role:'officer'},'OfficerDispatchQueue').map(x=>x.page),['OfficerDispatchQueue']);
 assert.deepEqual(operationalRouteLinks(owner,'CallsForService'),[]);
 assert.deepEqual(operationalRouteLinks(owner,'ActiveTracker'),[]);
 assert.equal(operationalRouteLinks(owner,'BOLOAlerts',true)[0].page,'DispatchCenter');
 assert.equal(operationalRouteLinks(owner,'BOLOAlerts',false)[0].page,'CADCenter');
 assert.ok(!cadAdditionalTools(owner).some(t=>['AdminLocationTracker','AdminAutoDispatchControls'].includes(t.page)));
 assert.deepEqual(operationalRouteLinks(owner,'AdminLocationTracker'),[]);
 assert.deepEqual(operationalRouteLinks(owner,'AdminAutoDispatchControls'),[]);
});
