import assert from 'node:assert/strict';
import {test} from 'node:test';
import {workspacePreviewOptions,workspacePreviewProfile,canPreviewWorkspace} from '../src/lib/workspaceRolePreview.js';
import {allowedCenters,canAccessPage,workspaceHome,workspaceTitle} from '../src/lib/workspaceAccess.js';
const owner={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access','dispatch'],first_name:'Real',email:'real@example.test'};
test('preview profiles mirror role-based route policy and do not impersonate other accounts',()=>{
 const snapshot=JSON.stringify(owner);
 for(const [role,centers,permitted] of [
  ['officer',['officer'],'TimeClock'],
  ['supervisor',['supervisor','officer'],'SupervisorTasks'],
  ['admin',['admin','hr'],'AdminDashboard'],
  ['trainer',['training'],'ManageStudents'],
  ['student',['student'],'StudentPortal'],
  ['cad',['cad'],'CADCenter'],
  ['dispatch',['dispatch'],'DispatchCenter'],
  ['hr',['hr'],'ManageTimeEntries'],
  ['client',['client'],'ClientDashboard'],
  ['visitor',['visitor'],'VisitorPortal']
 ]){
  const profile=workspacePreviewProfile(owner,role);
  assert.deepEqual(allowedCenters(profile).sort(),centers.sort(),role);
  assert.ok(canAccessPage(profile,permitted),role);
  assert.equal(profile.email,undefined);
  assert.equal(profile.first_name,'Role');
  assert.equal(workspaceHome(profile),'Home');
  if(role!=='admin')assert.equal(canAccessPage(profile,'AdminDashboard'),false,role);
  if(role==='student'||role==='visitor'){
   assert.ok(canAccessPage(profile,'Home'));
   assert.equal(canAccessPage(profile,'OfficerInbox'),false);
   assert.equal(canAccessPage(profile,'CADCenter'),false);
   assert.equal(canAccessPage(profile,'DispatchCenter'),false);
  }
 }
 assert.equal(JSON.stringify(owner),snapshot);
 assert.equal(workspacePreviewProfile(owner,'unknown'),null);
 assert.equal(workspaceTitle(workspacePreviewProfile(owner,'trainer')),'Trainer workspace');
});
test('preview controls reject unauthorized, restricted or inactive actors and keep special roles owner-only',()=>{
 for(const u of [null,{role:'officer'},{role:'user',additional_roles:['supervisor']},{...owner,disabled:true},{...owner,portal_approved:false},{...owner,user_type:'student'},{...owner,user_type:'visitor'},{...owner,user_type:'client'}]){
  assert.ok(!canPreviewWorkspace(u));
  assert.deepEqual(workspacePreviewOptions(u),[]);
  assert.equal(workspacePreviewProfile(u,'admin'),null);
 }
 const admin={id:'ordinary',role:'admin'};
 assert.ok(canPreviewWorkspace(admin));
 assert.equal(workspacePreviewProfile(admin,'full-admin'),null);
 assert.equal(workspacePreviewProfile(admin,'accounting'),null);
 assert.ok(canAccessPage(workspacePreviewProfile(owner,'full-admin'),'CADCenter'));
 assert.ok(canAccessPage(workspacePreviewProfile(owner,'accounting'),'AccountingPayroll'));
 assert.ok(!canAccessPage(workspacePreviewProfile(owner,'admin'),'CADCenter'));
});
