import {test} from 'node:test';
import assert from 'node:assert/strict';
import {roleWorkspaceDirectories,roleDirectoryForPage} from '../src/lib/roleWorkspaceDirectory.js';
import {canAccessPage} from '../src/lib/workspaceAccess.js';
import registered from '../src/lib/registeredPages.generated.js';
const admin={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access','accounting','dispatch']};
const staff=(...roles)=>({role:'user',additional_roles:roles});
const tools=(user,area)=>roleWorkspaceDirectories(user).find(a=>a.id===area)?.modules.flatMap(m=>m.tools)||[];
test('every granted standalone route is discoverable without exposing unauthorized routes or duplicate destinations',()=>{
 for(const user of [admin,{role:'admin'},...['officer','supervisor','cad_access','dispatch','hr','trainer','ia','support','client','student','visitor','accounting','admin'].map(r=>staff(r)),staff('officer','supervisor','cad_access','dispatch','hr'),{...admin,disabled:true}]){
  const found=new Set();
  for(const d of roleWorkspaceDirectories(user)){
   const signatures=new Set();
   for(const t of tools(user,d.id)){
    const q=new URLSearchParams(t.query);q.sort();
    const signature=t.targetPage+'?'+q.toString();
    assert.ok(!signatures.has(signature),d.id+': '+signature);signatures.add(signature);
    for(const p of [...t.memberPages,t.targetPage]){
     assert.ok(registered.includes(p),p);assert.ok(canAccessPage(user,p),p);found.add(p);
    }
   }
  }
  const missing=registered.filter(p=>canAccessPage(user,p)&&!found.has(p)&&!['Home','RecordViewer','OAuthConsent'].includes(p));
  assert.deepEqual(missing,[],JSON.stringify(user));
 }
});
test('admin, supervisor, and officer destinations stay distinct; CAD contains only operational tools',()=>{
 const a=tools(admin,'admin'),s=tools(admin,'supervisor'),o=tools(admin,'officer'),c=tools(admin,'cad');
 for(const p of ['AdminLocationTracker','AdminQRCheckpoints','AdminPropertyDutyRules','AdminOfficerRoster','AdminSupervisorCodes'])assert.ok(a.some(t=>t.page===p),p);
 assert.ok(a.some(t=>t.page==='AdminQRCheckpoints'&&t.targetPage==='AdminQRCheckpoints'));
 assert.ok(a.some(t=>t.page==='AdminPropertyDutyRules'&&t.targetPage==='AdminPropertyDutyRules'));
 for(const p of ['SupervisorPerformanceReview','SupervisorDailyCode','OfficerRoster','ActiveTracker'])assert.ok(s.some(t=>t.page===p),p);
 for(const p of ['CallsForService','OfficerPerformanceReviews','IncidentReports'])assert.ok(o.some(t=>t.page===p),p);
 for(const t of [...s,...o,...c])assert.notEqual(t.page,'AdminLocationTracker');
 for(const t of c)assert.ok(!['CallsForService','ActiveTracker','AdminAutoDispatchControls'].includes(t.page));
 assert.equal(roleDirectoryForPage(admin,'AdminLocationTracker'),'admin');
 assert.equal(roleDirectoryForPage(admin,'ActiveTracker'),'supervisor');
 assert.equal(roleDirectoryForPage(admin,'CallsForService'),'officer');
 assert.ok(!roleWorkspaceDirectories(staff('officer')).some(a=>['admin','supervisor'].includes(a.id)));
 assert.ok(!roleWorkspaceDirectories(staff('supervisor')).some(a=>a.id==='admin'));
 assert.ok(!canAccessPage(staff('admin'),'AdminLocationTracker'));
});

test('one highest-role home covers all functional route grants without alternate center landings',async()=>{
 const {unifiedWorkspace,isWorkspaceContainer}=await import('../src/lib/roleWorkspaceDirectory.js');
 const {primaryWorkspaceCenter}=await import('../src/lib/workspaceAccess.js');
 const {isOperationalWorkspacePage}=await import('../src/lib/departmentWorkspace.js');
 const users=[admin,{role:'admin'},...['officer','supervisor','cad_access','dispatch','hr','trainer','ia','support','client','student','visitor','accounting'].map(r=>({...staff(r),portal_approved:true})),staff('officer','supervisor','cad_access','dispatch','hr'),{...admin,disabled:true}];
 for(const user of users){
  const home=unifiedWorkspace(user);
  assert.equal(home.primary,primaryWorkspaceCenter(user));
  const pages=home.modules.flatMap(m=>m.tools);
  const all=pages;
  const signatures=new Set();
  const found=new Set();
  for(const t of all){
   const q=new URLSearchParams(t.query);q.sort();
   const signature=t.targetPage+'?'+q.toString();
   assert.ok(!signatures.has(signature),signature);signatures.add(signature);
   for(const p of [...t.memberPages,t.targetPage]){assert.ok(canAccessPage(user,p),p);found.add(p);}
  }
  // Home and contextual record routes are not standalone destinations; CAD and
  // Dispatch have dedicated native launch links above the directory.
  assert.deepEqual(registered.filter(p=>canAccessPage(user,p)&&!found.has(p)&&!isWorkspaceContainer(p)&&!isOperationalWorkspacePage(p)&&!['Home','RecordViewer','OAuthConsent'].includes(p)),[]);
  assert.ok(pages.every(t=>!isWorkspaceContainer(t.page)&&!isOperationalWorkspacePage(t.page)&&!isOperationalWorkspacePage(t.targetPage)&&t.memberPages.every(p=>!isOperationalWorkspacePage(p))));
  assert.equal(new Set(home.modules.map(m=>m.title)).size,home.modules.length);
  assert.ok(home.modules.every(m=>!m.title.includes(' · ')));
  assert.ok(!Object.hasOwn(home,"centers"));
 }
 const home=unifiedWorkspace(admin);
 assert.equal(home.primary,'admin');
 for(const p of ['OfficerCenter','SupervisorCenter','HRCenter','TrainerCenter','AccountingCenter','AdminCenter'])assert.ok(!home.modules.flatMap(m=>m.tools).some(t=>t.page===p));
 assert.equal(unifiedWorkspace(staff('hr','supervisor','officer')).primary,'hr');
 assert.equal(unifiedWorkspace(staff('supervisor','officer')).primary,'supervisor');
 assert.equal(unifiedWorkspace(staff('officer')).primary,'officer');
});

test('admin and supervisor classify pages by work rather than inherited role, with no native CAD tools',async()=>{
 const {unifiedWorkspace}=await import('../src/lib/roleWorkspaceDirectory.js');
 const {isOperationalWorkspacePage,operationalWorkspaceLaunches}=await import('../src/lib/departmentWorkspace.js');
 const {searchAuthorizedPages}=await import('../src/lib/pageSearch.js');
 const a=unifiedWorkspace(admin);
 const group=p=>a.modules.find(m=>m.tools.some(t=>t.page===p))?.id;
 for(const [p,key] of Object.entries({AdminDashboard:'command',SupervisorFieldOversight:'command',SupervisorTasks:'command',AdminOfficerManagement:'personnel',OfficerRoster:'personnel',AdminScheduling:'scheduling',SupervisorDutyTimeline:'scheduling',Schedule:'scheduling',SupervisorPerformanceReview:'accountability',AdminPerformanceReviews:'accountability',OfficerPerformanceReviews:'accountability',AdminQRCheckpoints:'patrol',SupervisorDailyCode:'patrol',QRPatrolScan:'patrol',AdminAutoDispatchControls:'sites',AdminLocationTracker:'sites'}))assert.equal(group(p),key,p);
 for(const u of [admin,staff('supervisor','cad_access','dispatch'),staff('officer'),staff('cad_access'),staff('dispatch')]){
  const m=unifiedWorkspace(u).modules;assert.ok(m.every(g=>g.id!=='response'&&!g.title.includes(' · ')));
  for(const q of ['command board','navigation','bolo','call history','unit board','dispatch shift reports','assigned calls']){
   for(const t of searchAuthorizedPages(u,q).flatMap(g=>g.tools))assert.ok(!isOperationalWorkspacePage(t.page)&&!isOperationalWorkspacePage(t.targetPage),q+' '+t.page);
  }
  if(operationalWorkspaceLaunches(u).cad)assert.ok(canAccessPage(u,operationalWorkspaceLaunches(u).cad));
 }
});
