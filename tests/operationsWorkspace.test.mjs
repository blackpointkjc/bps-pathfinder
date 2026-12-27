import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {operationsModules,searchOperations,OPERATIONS_MODULES} from '../src/lib/operationsWorkspace.js';
import {canAccessPage} from '../src/lib/workspaceAccess.js';
const staff=(...additional_roles)=>({role:'user',additional_roles});
const owner={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access','accounting','dispatch']};
const pages=u=>operationsModules(u).flatMap(m=>m.tools).map(t=>t.page);
test('one function-based directory composes tools from assigned roles and permitted rank',()=>{
 const officer=pages(staff('officer')),cad=pages(staff('cad_access')),dispatch=pages(staff('dispatch')),hr=pages(staff('hr'));
 assert.ok(officer.includes('TimeClock')&&officer.includes('IncidentReports')&&officer.includes('OfficerDispatchQueue'));
 assert.ok(!officer.includes('CADCenter')&&!officer.includes('DispatchCenter')&&!officer.includes('HRManageCompanyEmployees'));
 assert.ok(cad.includes('CADCenter')&&cad.includes('Navigation')&&cad.includes('UnitStatus'));
 assert.ok(!cad.includes('DispatchCenter')&&!cad.includes('HRManageCompanyEmployees'));
 assert.ok(dispatch.includes('DispatchCenter')&&dispatch.includes('DispatcherShiftReports')&&!dispatch.includes('CADCenter'));
 assert.ok(hr.includes('HRManageCompanyEmployees')&&hr.includes('AdminManualPTO')&&!hr.includes('CADCenter'));
 const multi=pages(staff('officer','hr','dispatch'));assert.ok(multi.includes('TimeClock')&&multi.includes('HRManageCompanyEmployees')&&multi.includes('DispatchCenter'));
 const rank=pages({...staff('officer'),rank:'Sergeant'});assert.ok(rank.includes('SupervisorTasks')&&!rank.includes('CADCenter'));
 assert.ok(pages(owner).includes('AccountingPayroll'));
 assert.ok(!pages(staff('accounting','full_access')).includes('AccountingPayroll'));
 assert.ok(!pages({...owner,additional_roles:['full_access']}).includes('DispatchCenter'));
 assert.ok(!OPERATIONS_MODULES.some(m=>['Officer Tools','Human Resources','Supervision','Administration'].includes(m.title)));
});
test('every advertised tool and target resolves to a registered authorized page, including restricted identity',()=>{
 const source=readFileSync('src/pages.config.js','utf8').match(/^export const PAGES\s*=\s*\{([\s\S]*?)\n\}/m)[1];
 const names=new Set([...source.matchAll(/["']([^"']+)["']\s*:/g)].map(m=>m[1]));
 const supplemental=readFileSync('src/lib/lazyPages.js','utf8').split('\n').find(x=>x.startsWith('const routes ='));
 for(const match of supplemental.matchAll(/\['([^']+)',\s*'[^']+\.jsx'\]/g))names.add(match[1]);
 for(const u of [owner,...['officer','cad_access','dispatch','hr','trainer','support','ia','client','student','visitor'].map(r=>staff(r)),{role:'admin'},staff('officer','hr'),{...owner,user_type:'client'},{...owner,disabled:true}]){
  const modules=operationsModules(u),tools=modules.flatMap(m=>m.tools);
  assert.equal(new Set(tools.map(t=>t.page)).size,tools.length);
  for(const t of tools){assert.ok(names.has(t.page),t.page);assert.ok(canAccessPage(u,t.page),t.page);if(t.targetPage){assert.ok(names.has(t.targetPage));assert.ok(canAccessPage(u,t.targetPage));}}
 }
 assert.equal(operationsModules({...owner,disabled:true}).length,0);
 assert.ok(pages({...owner,user_type:'client'}).every(p=>p.startsWith('Client')));
});
test('search respects authorized scope, phrases and tool names',()=>{
 const modules=operationsModules(staff('officer'));
 assert.ok(searchOperations(modules,'patrol checkpoint').flatMap(m=>m.tools).some(t=>t.page==='QRPatrolScan'));
 assert.equal(searchOperations(modules,'payroll invoices').length,0);
 assert.equal(searchOperations(modules,'computer-aided dispatch').length,0);
 assert.ok(searchOperations(operationsModules(owner),'auto-dispatch').flatMap(m=>m.tools).some(t=>t.page==='AdminAutoDispatchControls'));
});
test('single rank-aware workspace navigation replaces the former departmental drawer',()=>{
 const layout=readFileSync('src/Layout.jsx','utf8'),home=readFileSync('src/pages/Home.jsx','utf8');
 assert.ok(!layout.includes('pathfinder-mobile-drawer'));
 assert.ok(!layout.includes('<Sidebar'));
 assert.ok(layout.includes('workspaceTitle(user)'));
 assert.ok(!layout.includes('Open Pathfinder tools')&&!layout.includes('Open all allowed tools'));
 const directory=readFileSync('src/components/workspace/DepartmentFunctionDirectory.jsx','utf8');
 assert.ok(directory.includes('Department functions')&&home.includes('DepartmentFunctionDirectory')&&home.includes('Quick access')&&home.includes('ops-command-launch'));
 assert.ok(!home.includes('workspaceSections'));
});

test('tools are classified by actual functions rather than rank or access group',()=>{
 const categoryByPage=new Map(OPERATIONS_MODULES.flatMap(m=>m.tools.map(t=>[t.page,m.id])));
 assert.equal(categoryByPage.size,OPERATIONS_MODULES.flatMap(m=>m.tools).length);
 const expected={
  CADCenter:'response',DispatchCenter:'response',AdminAutoDispatchControls:'sites',AdminLocationTracker:'sites',ActiveTracker:'command',CallsForService:'patrol',
  TimeClock:'scheduling',Schedule:'scheduling',AdminPTOApproval:'scheduling',DutySupervisorScheduling:'scheduling',ManageTimeEntries:'scheduling',
  VATrespassNotices:'enforcement',VACriminalComplaints:'enforcement',ParkingRecords:'enforcement',Summons:'enforcement',
  SupervisorFieldOversight:'command',SupervisorTasks:'command',AdminDashboard:'command',
  RankStructure:'personnel',RankDuties:'personnel',AdminPromotions:'personnel',HRManageCompanyEmployees:'personnel',
  AdminSupervisorCodes:'patrol',AdminQRCenter:'patrol',QRPatrolScan:'patrol',
  DispatcherShiftReports:'records',AdminQRReports:'records',IncidentReports:'records',
  AdminLocations:'sites',AdminPropertyDutyRules:'sites',AdminEquipment:'fleet',FleetVehicleAssignments:'fleet',
  ManageClients:'client',AdminSpecialRequests:'client',AdminClientFeedback:'client',AdminUsers:'management',SystemStatus:'management',
 };
 for(const [page,category] of Object.entries(expected))assert.equal(categoryByPage.get(page),category,page);
});
