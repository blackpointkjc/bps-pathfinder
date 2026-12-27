import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {searchAuthorizedPages,pageCopy} from '../src/lib/pageSearch.js';
import {canAccessPage} from '../src/lib/workspaceAccess.js';
import {departmentOperationsModules} from '../src/lib/departmentWorkspace.js';
const owner={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access','dispatch']};
const staff=role=>({role:'user',additional_roles:[role]});
const results=(user,query)=>searchAuthorizedPages(user,query).flatMap(m=>m.tools);
test('Historical Movement and GPS audit trail open the tracker directly',()=>{
 for(const query of ['historical movement','GPS audit trail','officer location history']){
  const found=results(owner,query)[0];
  assert.equal(found.page,'AdminLocationTracker');assert.equal(found.query,'view=history');
  assert.equal(found.label,'Historical Movement');
 }
 assert.equal(results(owner,'location tracker')[0].query,'');
 assert.match(pageCopy('AdminLocationTracker'),/select user/);
 assert.ok(departmentOperationsModules(owner).flatMap(m=>m.tools).some(t=>t.page==='AdminLocationTracker'));
});
test('static page-content search works even when text is not part of the title',()=>{
 assert.match(pageCopy('AdminLocationTracker'),/detailed gps view/);
 assert.ok(results(owner,'detailed gps view').some(t=>t.page==='AdminLocationTracker'));
 assert.ok(results(owner,'historical tracking').some(t=>t.page==='AdminLocationTracker'));
 assert.ok(results(owner,'regional assignments').some(t=>t.page==='AdminPlatoonAssignments'&&t.targetPage==='PersonnelCenter'));
});
test('access checks apply to both matched page and destination for every role',()=>{
 for(const user of [owner,staff('officer'),staff('dispatch'),staff('cad_access'),staff('hr'),staff('client'),staff('visitor'),{...owner,disabled:true}]){
  for(const q of ['history','GPS','officer','payroll','location','report','historical movement']){
   for(const tool of results(user,q)){
    assert.ok(canAccessPage(user,tool.page),tool.page);
    assert.ok(canAccessPage(user,tool.targetPage),tool.targetPage);
   }
  }
 }
 assert.ok(!results(staff('officer'),'historical movement').some(t=>t.page==='AdminLocationTracker'));
 assert.equal(results({...owner,disabled:true},'historical movement').length,0);
});
test('Home exposes history search while CAD has no admin history menu',()=>{
 const read=f=>readFileSync(f,'utf8');
 assert.match(read('src/pages/Home.jsx'),/searchAuthorizedPages\(user,q\)/);
 assert.doesNotMatch(read('src/pages/CADCenter.jsx'),/More CAD|history-movement|extraCommands|HISTORY_TRACKER_PAGE/);
 assert.match(read('src/pages/AdminCenter.jsx'),/canAccessPage\(user,'AdminLocationTracker'\)/);
 assert.match(read('src/pages/AdminLocationTracker.jsx'),/searchParams.get\('view'\) === 'history'/);
 assert.match(read('src/components/dispatch/cad/CadCommandPalette.jsx'),/command.searchTerms/);
});

test('search surfaces individual functions, never legacy role center landing pages',()=>{
 for(const q of ['center','supervisor','officer','training','human resources','admin']){
  assert.ok(results(owner,q).every(t=>!['AdminCenter','OfficerCenter','SupervisorCenter','HRCenter','TrainerCenter','AccountingCenter','ClientCenter'].includes(t.page)));
 }
 assert.ok(results(owner,'supervisor performance').some(t=>t.page==='SupervisorPerformanceReview'));
});
