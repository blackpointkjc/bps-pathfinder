import assert from 'node:assert/strict';
import {test} from 'node:test';
import {workspacePreviewOptions,workspacePreviewProfile,canPreviewWorkspace,workspacePreviewHref,workspacePreviewHomeHref,portalReviewRole} from '../src/lib/workspaceRolePreview.js';
import {allowedCenters,canAccessPage,workspaceHome,workspaceTitle} from '../src/lib/workspaceAccess.js';
import {departmentOperationsModules,operationalWorkspaceLaunches} from '../src/lib/departmentWorkspace.js';
const owner={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access','accounting','dispatch'],first_name:'Real',email:'real@example.test'};
const admin={id:'ordinary-admin',role:'admin'};
test('only department role options remain and the Admin tab is the actual administrator workspace',()=>{
 const snapshot=JSON.stringify(owner);
 assert.equal(workspacePreviewOptions(owner)[0].id,'admin');
 for(const removed of ['admin','cad','dispatch','support','full-admin','unknown','visitor'])assert.equal(workspacePreviewProfile(owner,removed),null);
 for(const [role,centers,permitted] of [
  ['officer',['officer'],'TimeClock'],
  ['supervisor',['supervisor','officer'],'SupervisorTasks'],
  ['trainer',['training'],'ManageStudents'],
  ['student',['student'],'StudentPortal'],
  ['hr',['hr'],'ManageTimeEntries'],
  ['client',['client'],'ClientDashboard']
 ]){
  const profile=workspacePreviewProfile(owner,role);
  assert.deepEqual(allowedCenters(profile).sort(),centers.sort(),role);
  assert.ok(canAccessPage(profile,permitted),role);
  assert.equal(profile.email,undefined);
  assert.equal(profile.first_name,'Role');
  assert.equal(workspaceHome(profile),'Home');
  assert.equal(canAccessPage(profile,'AdminDashboard'),false,role);
 }
 assert.equal(JSON.stringify(owner),snapshot);
 assert.equal(workspaceTitle(workspacePreviewProfile(owner,'trainer')),'Trainer workspace');
});
test('every visible preview destination is reachable under actual admin permissions or explicit portal review, without impersonation',()=>{
 for(const actor of [owner]){
  for(const {id} of workspacePreviewOptions(actor)){
   const profile=workspacePreviewProfile(actor,id);
   if(!profile)continue;
   const pages=departmentOperationsModules(profile).flatMap(m=>m.tools.flatMap(t=>[t.targetPage||t.page,...(t.sections||[]).map(s=>s.targetPage||s.page)]));
   const {cad,dispatch}=operationalWorkspaceLaunches(profile);
   for(const page of [...pages,cad,dispatch].filter(Boolean))assert.ok(canAccessPage(actor,page)||portalReviewRole(actor,page)===id,id+' '+page);
  }
 }
 assert.equal(workspacePreviewHref('/Schedule?section=week#today','officer','scheduling'),'/Schedule?section=week&preview_role=officer&preview_module=scheduling#today');
 assert.equal(workspacePreviewHomeHref('officer','scheduling'),'/Home?preview_role=officer&module=scheduling');
 assert.equal(workspacePreviewHomeHref('','overview'),'/Home');
});
test('only Colonel Hiers can preview roles or enter a review route; general administrator access is unchanged',()=>{
 for(const u of [null,admin,{...admin,rank:'Colonel',last_name:'Hiers',additional_roles:['full_access','dispatch']},{role:'officer'},{role:'user',additional_roles:['supervisor']},{...owner,disabled:true},{...owner,portal_approved:false},{...owner,user_type:'student'},{...owner,user_type:'visitor'},{...owner,user_type:'client'}]){
  assert.ok(!canPreviewWorkspace(u));
  assert.deepEqual(workspacePreviewOptions(u),[]);
  assert.equal(workspacePreviewProfile(u,'trainer'),null);
  for(const page of ['StudentPortal','VisitorPortal','ClientDashboard'])assert.equal(portalReviewRole(u,page),'');
 }
 assert.ok(canPreviewWorkspace(owner));
 assert.equal(canPreviewWorkspace(admin),false);
 assert.equal(workspacePreviewProfile(admin,'accounting'),null);
 assert.equal(workspacePreviewProfile(admin,'standards'),null);
 for(const page of ['TimeClock','SupervisorTasks','ManageStudents','HRManageCompanyEmployees'])assert.ok(canAccessPage(admin,page),page);
 for(const page of ['CADCenter','DispatchCenter','AccountingPayroll','ProfessionalStandards'])assert.equal(canAccessPage(admin,page),false,page);
 assert.equal(portalReviewRole(owner,'StudentPortal'),'student');
 assert.equal(portalReviewRole(owner,'VisitorPortal'),'');
 assert.ok(!workspacePreviewOptions(owner).some(o=>o.id==='visitor'));
 assert.equal(workspacePreviewProfile(owner,'visitor'),null);
 assert.equal(portalReviewRole(owner,'ClientDashboard'),'client');
 assert.equal(portalReviewRole(admin,'Home'),'');
 assert.equal(portalReviewRole(admin,'AccountingPayroll'),'');
 assert.ok(canAccessPage(workspacePreviewProfile(owner,'accounting'),'AccountingPayroll'));
});
