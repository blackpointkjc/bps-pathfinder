import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canAccessPage} from '../src/lib/workspaceAccess.js';
import {departmentOperationsModules} from '../src/lib/departmentWorkspace.js';
import {consolidatedFavorites,familyPages} from '../src/lib/operationsToolFamilies.js';
import {PERSONNEL_PAGES,personnelAliasUrl} from '../src/lib/personnelCenter.js';
import {assignmentDraft,changeRegionalAssignment,regionalPlatoons} from '../src/lib/regionalAssignments.js';
const owner={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access','officer']};
test('one personnel center represents all permitted legacy roster and organization links, existing favorites and deep links',()=>{
 for(const user of [owner,{role:'admin'},{role:'user',additional_roles:['officer']},{role:'user',additional_roles:['hr']}]) {
  const tools=departmentOperationsModules(user).flatMap(m=>m.tools);
  const center=tools.find(t=>t.page==='PersonnelCenter');
  assert.ok(center);
  assert.equal(center.sections.length,1);
  for(const page of PERSONNEL_PAGES.filter(p=>canAccessPage(user,p)))assert.ok(familyPages(center).includes(page),page);
  assert.equal(tools.filter(t=>PERSONNEL_PAGES.includes(t.page)).length,0);
  assert.equal(tools.some(t=>familyPages(t).includes('AccountingTaxLiability')||familyPages(t).includes('AccountingW2Generator')),false);
 }
 assert.equal(canAccessPage({role:'user',additional_roles:['student']},'PersonnelCenter'),false);
 assert.equal(canAccessPage({role:'user',additional_roles:['officer']},'AdminPlatoonAssignments'),false);
 const tools=departmentOperationsModules(owner).flatMap(m=>m.tools);
 const pins=consolidatedFavorites(['AdminPlatoonAssignments','RankStructure','ManageCompanyEmployees'],tools);
 assert.equal(pins.length,1);assert.equal(pins[0].targetPage,'PersonnelCenter');assert.equal(pins[0].query,'view=assignments');
 assert.equal(personnelAliasUrl('AdminPromotions','record_id=abc'),' /PersonnelCenter?record_id=abc&view=promotions'.trim());
});
test('regional reassignment clears old platoon and preserves company command',()=>{
 const user={rank:'Lieutenant',division:'Virginia',subdivision:'Richmond',platoon:'A'};
 const platoons=[{name:'A',region:'Virginia'},{name:'C',region:'Maryland'},{name:'D',region:'Maryland',active:false}];
 const draft=assignmentDraft(user);
 const next=changeRegionalAssignment(user,draft,{division:'Maryland',subdivision:'',substation:''});
 assert.equal(next.platoon,'');assert.deepEqual(regionalPlatoons(platoons,next.division,user),['C']);
 assert.equal(changeRegionalAssignment(user,next,{...next,platoon:'C'}).platoon,'C');
 assert.equal(changeRegionalAssignment({rank:'Lt Colonel'},assignmentDraft({rank:'Lt Colonel'}),{division:'Maryland'}).platoon,'Command');
});
