import {hasAccountingAccess} from '../base44/shared/businessRolePolicy.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import {canAccessPage,allowedCenters,canManageEmployeeTime,hasFullHrWorkspace} from '../src/lib/workspaceAccess.js';
import {operationsModules} from '../src/lib/operationsWorkspace.js';
import {legacyHrTimeDestination} from '../src/lib/hrWorkspaceNavigation.js';
const admin={id:'lt-col-admin-test',role:'admin',rank:'Lt Colonel',additional_roles:['officer','supervisor'],portal_approved:true};
const hr={id:'hr-test',role:'user',rank:'Human Resources',additional_roles:['hr'],portal_approved:true};
const ordinary={id:'lt-col-supervisor-test',role:'user',rank:'Lt Colonel',additional_roles:['supervisor','officer'],portal_approved:true};
const owner={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',rank:'Colonel',additional_roles:['full_access'],portal_approved:true};
test('lieutenant colonel with actual admin grant can open HR and edit time entries and open general HR tools without accounting or IA escalation',()=>{
 assert.ok(allowedCenters(admin).includes('hr'));
 assert.equal(canManageEmployeeTime(admin),true);
 assert.equal(canAccessPage(admin,'HRCenter'),true);
 assert.equal(canAccessPage(admin,'ManageTimeEntries'),true);
 assert.equal(hasFullHrWorkspace(admin),true);
 for(const p of ['HRManageCompanyEmployees','AdminManualPTO','AdminPTOLossReport'])assert.equal(canAccessPage(admin,p),true,p);
 for(const p of ['AccountingPayroll','ProfessionalStandards'])assert.equal(canAccessPage(admin,p),false,p);
 assert.ok(operationsModules(admin).flatMap(m=>m.tools).some(tool=>tool.page==='ManageTimeEntries'));
 assert.ok(operationsModules(admin).flatMap(m=>m.tools).some(tool=>tool.page==='HRCenter'));
 for(const u of [hr,owner,{...admin,additional_roles:['hr']},{...hr,role:'hr',additional_roles:[]}]){
  assert.equal(canAccessPage(u,'HRCenter'),true);
  assert.equal(canAccessPage(u,'ManageTimeEntries'),true);
  assert.equal(canAccessPage(u,'HRManageCompanyEmployees'),true);
 }
 for(const u of [ordinary,{...admin,disabled:true},{...admin,portal_approved:false},{...admin,user_type:'client'},{...admin,additional_roles:['student']},{...ordinary,additional_roles:['full_access']}]){
  assert.equal(canAccessPage(u,'HRCenter'),false);
  assert.equal(canManageEmployeeTime(u),false);
 }
});
test('HR center binds every embedded tool to route permissions, and editing stays on the active time page',()=>{
 const center=readFileSync('src/pages/HRCenter.jsx','utf8'),time=readFileSync('src/pages/ManageTimeEntries.jsx','utf8');
 assert.match(center,/tools\.filter\(tool=>canAccessPage\(user,tool\.pageName\)\)/);
 assert.match(center,/component: ManageTimeEntries, pageName: 'ManageTimeEntries'/);
 assert.match(center,/defaultSection=\{sections\.some\(section=>section\.id==='overview'\)\?'overview':'support'\}/);
 assert.match(time,/const hasTimeAccess=canManageEmployeeTime\(user\)/);
 assert.match(time,/const finishEntryAction = \(\) => \{\s*clearTaskDeepLink\(\)/);
 assert.ok(!time.includes('returnToRoleCenter'));
 assert.ok(!time.includes("createPageUrl('AdminCenter')"));
 assert.match(time,/else handleStartEdit\(entry\)/);
 assert.match(time,/expandedEntryIds\.has\(String\(entry\.id\)\)/);
});
test('real time-entry handler permits authorized admin edits but rejects rank-only access, private identities and payroll overrides',async()=>{
 const source=readFileSync('base44/functions/manageHRTimeEntries/entry.ts','utf8').replace(/^import .*;\s*$/gm,'');
 const compiled=transformSync(source,{loader:'ts',target:'es2022'}).code;
 let handler,actor=admin,writes=0;
 let entry={id:'test-entry',officer_email:'officer@example.test',clock_in:'2026-12-24T12:00:00Z',clock_out:'2026-12-24T18:00:00Z',location:'Training site',notes:''};
 const serviceEntities={
  PortalAuthSession:{filter:async()=>[{id:'session',user_id:actor.id,started_at:new Date().toISOString(),last_activity_at:new Date().toISOString(),revoked:false}]},
  TimeEntry:{list:async()=>[entry],get:async()=>({...entry}),update:async(_id,data)=>{writes++;entry={...entry,...data};return entry;}},
  CallOut:{list:async()=>[]},
  PayrollPeriod:{list:async()=>[]},
 };
 const sdk={auth:{me:async()=>actor},asServiceRole:{entities:serviceEntities}};
 new Function('Deno','createClientFromRequest','hasAccountingAccess',compiled)({serve:fn=>handler=fn},()=>sdk,hasAccountingAccess);
 const call=async(user,body)=>{actor=user;sdk.auth.me=async()=>actor;const response=await handler(new Request('https://test.invalid/',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer mock-session'},body:JSON.stringify(body)}));return {status:response.status,...await response.json()};};
 const list=await call(admin,{action:'list'});assert.equal(list.status,200);assert.equal(list.entries[0].id,entry.id);
 const edit=await call(admin,{action:'update',id:entry.id,data:{notes:'Verified mock correction'}});assert.equal(edit.status,200);assert.equal(edit.entry.notes,'Verified mock correction');assert.equal(writes,1);
 const payroll=await call(admin,{action:'payroll_decision',id:entry.id});assert.equal(payroll.status,403);
 const fieldOverride=await call(admin,{action:'update',id:entry.id,data:{payroll_hours_override:0}});assert.equal(fieldOverride.status,400);
 for(const u of [ordinary,{...admin,user_type:'client'},{...admin,portal_approved:false},{...ordinary,additional_roles:['full_access']}]){
  const denied=await call(u,{action:'update',id:entry.id,data:{notes:'unauthorized'}});assert.equal(denied.status,403,JSON.stringify(denied));
 }
 assert.equal(writes,1);
 const hrList=await call(hr,{action:'list'});assert.equal(hrList.status,200);
});

test('older HR shortcuts resolve to the authorized workspace, retain the requested entry and never send admins back to Admin',()=>{
 assert.equal(legacyHrTimeDestination('/AdminCenter','?admin_center=hr&hr_section=support&hr_tool=timeentries&entry_id=123&queue_kind=late_clock_out',admin),'/HRCenter?section=support&tool=timeentries&entry_id=123&queue_kind=late_clock_out');
 assert.equal(legacyHrTimeDestination('/HRCenter','?hr_tool=timeentries&entry_id=123',hr),'/HRCenter?section=support&tool=timeentries&entry_id=123');
 assert.equal(legacyHrTimeDestination('/AdminCenter','?admin_center=admin',admin),null);
 assert.equal(legacyHrTimeDestination('/HRCenter','?section=support&tool=timeentries',admin),null);
 assert.equal(legacyHrTimeDestination('/AdminCenter','?admin_center=hr',ordinary),null);
 const app=readFileSync('src/App.jsx','utf8');assert.match(app,/if\(hrDestination\)return <Navigate replace to=\{hrDestination\}/);
});
