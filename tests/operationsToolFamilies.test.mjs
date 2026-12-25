import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operationsModules} from '../src/lib/operationsWorkspace.js';
import {consolidatedOperationsModules,consolidatedFavorites,consolidatedUsage,familyForRoute,familyPages,searchConsolidatedOperations} from '../src/lib/operationsToolFamilies.js';
import {canAccessPage} from '../src/lib/workspaceAccess.js';
const owner={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access','dispatch']};
const flat=user=>consolidatedOperationsModules(user).flatMap(m=>m.tools);
const staff=(...additional_roles)=>({role:'user',additional_roles});
test('every authorized original tool remains represented exactly once for every role',()=>{
 for(const u of [owner,{role:'admin'},...['officer','cad_access','dispatch','hr','trainer','support','ia','client','student','visitor'].map(r=>staff(r)),staff('officer','dispatch','hr'),{...owner,disabled:true},{...owner,user_type:'client'}]){
  const tools=flat(u),members=tools.flatMap(familyPages);
  assert.equal(new Set(members).size,members.length);
  for(const t of operationsModules(u).flatMap(m=>m.tools))assert.ok(members.includes(t.page),t.page);
  for(const t of tools){
   assert.ok(canAccessPage(u,t.page),t.page);
   for(const page of familyPages(t))assert.ok(canAccessPage(u,page),page);
   for(const section of t.sections||[])assert.ok(canAccessPage(u,section.targetPage||section.page),section.page);
  }
 }
 assert.ok(flat(owner).length<operationsModules(owner).flatMap(m=>m.tools).length/2);
});
test('communications has one messages workspace and one announcements workspace; admin and command tabs are authorized',()=>{
 const admin=consolidatedOperationsModules(owner).find(m=>m.id==='communications');
 assert.deepEqual(admin.tools.map(t=>t.label),['Messages','Outlook mail','Announcements','Manage notifications']);
 const messages=familyForRoute(owner,'OfficerInbox');
 assert.deepEqual(messages.sections.map(t=>t.page),['OfficerInbox','OfficerChat','SupervisorChat','AdminMessages']);
 const officer=staff('officer'),officerMessages=familyForRoute(officer,'OfficerInbox');
 assert.deepEqual(officerMessages.sections.map(t=>t.page),['OfficerInbox','OfficerChat']);
 assert.equal(familyForRoute(officer,'SupervisorChat'),undefined);
 assert.equal(familyForRoute(officer,'AdminAnnouncements'),undefined);
 assert.equal(familyForRoute(officer,'TeamChat').page,'OfficerInbox');
});
test('CAD stays native and dispatch stays independently accessible',()=>{
 const cad=familyForRoute(owner,'Navigation');
 assert.equal(cad.page,'CADCenter');assert.equal(cad.native,true);
 assert.equal(familyForRoute(owner,'DispatchCenter').page,'DispatchCenter');
 assert.equal(familyForRoute(staff('dispatch'),'BOLOAlerts').page,'BOLOAlerts');
 assert.equal(familyForRoute(staff('dispatch'),'CADCenter'),undefined);
});
test('old favorites and usage consolidate without removing personal permissions, exact search links directly',()=>{
 const u=staff('officer','hr'),tools=flat(u);
 const pins=consolidatedFavorites(['OfficerAvailability','Schedule','TeamChat','OfficerInbox','AdminUsers','ManageTimeEntries'],tools);
 assert.deepEqual(pins.map(t=>t.page),['Schedule','OfficerInbox','ManageTimeEntries']);
 assert.equal(pins[0].targetPage,'OfficerAvailability');
 assert.equal(pins[1].targetPage,'OfficerChat');
 assert.deepEqual(consolidatedUsage({TeamChat:{count:2,lastAt:100},OfficerInbox:{count:3,lastAt:200},AdminUsers:{count:50,lastAt:300}},tools),{OfficerInbox:{count:5,lastAt:200}});
 const found=searchConsolidatedOperations(consolidatedOperationsModules(u),'employee time records').flatMap(m=>m.tools);
 assert.equal(found[0].targetPage,'ManageTimeEntries');
 assert.equal(familyForRoute(u,'AdminUsers'),undefined);
});
