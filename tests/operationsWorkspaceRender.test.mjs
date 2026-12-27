import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router-dom';
import {createRequire} from 'node:module';
import path from 'node:path';
const require=createRequire(import.meta.url);
test('full-page home renders functional cards for combined roles, and the all-tools route renders consolidated tools',async()=>{
 const result=await build({entryPoints:['src/pages/Home.jsx'],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',external:['react','react/jsx-runtime','react-dom','react-router-dom'],plugins:[{name:'mock-auth',setup(builder){
  builder.onResolve({filter:/^@\/api\/base44Client$/},()=>({path:'base44',namespace:'mock'}));
  builder.onLoad({filter:/^base44$/,namespace:'mock'},()=>({contents:'export const base44={functions:{invoke:async()=>({data:{success:true,tasks:[]}})}};'}));
  builder.onResolve({filter:/^@tanstack\/react-query$/},()=>({path:'query',namespace:'mock'}));
  builder.onLoad({filter:/^query$/,namespace:'mock'},()=>({contents:'export const useQuery=()=>({isPending:true,isError:false,isSuccess:false,refetch:()=>{}});'}));
  builder.onResolve({filter:/^@\/hooks\/useMobileFieldLayout$/},()=>({path:'field-layout',namespace:'mock'}));
  builder.onLoad({filter:/^field-layout$/,namespace:'mock'},()=>({contents:'export const useMobileFieldLayout=()=>Boolean(globalThis.__testMobileField);'}));
  builder.onResolve({filter:/^@\/lib\/AuthContext$/},()=>({path:'auth',namespace:'mock'}));
  builder.onLoad({filter:/^auth$/,namespace:'mock'},()=>({contents:'export const useAuth=()=>globalThis.__testOperationsAuth;'}));
  builder.onResolve({filter:/\.css$/},()=>({path:'css',namespace:'mock'}));
  builder.onLoad({filter:/^css$/,namespace:'mock'},()=>({contents:''}));
  builder.onResolve({filter:/^@\//},args=>{const relative=args.path.slice(2);const file=relative==='utils'?'src/utils/index.ts':'src/'+relative+(path.extname(relative)?'':'.js');return {path:path.resolve(file)}});
 }}]});
 const mod={exports:{}};new Function('require','module','exports',result.outputFiles[0].text)(require,mod,mod.exports);
 const render=(user,entry='/Home')=>{globalThis.__testOperationsAuth={user,logout:()=>{}};return renderToStaticMarkup(React.createElement(MemoryRouter,{initialEntries:[entry]},React.createElement(mod.exports.default)))};
 const hasRoute=(html,tool)=>html.includes('href="/'+tool+'"')||html.includes('href="/'+tool+'?');
 const admin={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access','accounting','dispatch']};
 for(const mobile of [false,true]){
  globalThis.__testMobileField=mobile;
  const adminHome=render(admin);
  assert.ok(adminHome.includes('aria-label="Authorized workspaces"'));
  for(const label of ['Administration','Supervisor tools','Officer tools','Human Resources'])assert.ok(adminHome.includes(label),label);
  for(const tool of ['AdminLocationTracker','AdminAutoDispatchControls','AdminQRCheckpoints','AdminPropertyDutyRules'])assert.ok(hasRoute(adminHome,tool),tool);
  for(const tool of ['SupervisorPerformanceReview','IncidentReports','CallsForService','ActiveTracker'])assert.ok(!hasRoute(adminHome,tool),tool);
  const sup=render(admin,'/Home?area=supervisor');
  for(const tool of ['SupervisorPerformanceReview','SupervisorDailyCode','ActiveTracker','DutySupervisorScheduling'])assert.ok(hasRoute(sup,tool),tool);
  assert.ok(sup.includes('source_page=OfficerRoster'));
  assert.ok(!hasRoute(sup,'AdminLocationTracker'));
  const field=render(admin,'/Home?area=officer');
  for(const tool of ['IncidentReports','CallsForService','OfficerPerformanceReviews'])assert.ok(hasRoute(field,tool),tool);
  for(const tool of ['AdminQRCheckpoints','SupervisorPerformanceReview','AdminLocationTracker'])assert.ok(!hasRoute(field,tool),tool);
  const hr=render(admin,'/Home?area=hr');
  assert.ok(hr.includes('source_page=HRManageCompanyEmployees'));
  assert.ok(hasRoute(hr,'ManageTimeEntries'));
  assert.ok(!hasRoute(hr,'AdminLocationTracker'));
  const cad=render(admin,'/Home?area=cad');
  assert.ok(hasRoute(cad,'CADCenter'));
  for(const tool of ['AdminLocationTracker','CallsForService','ActiveTracker','SupervisorDailyCode'])assert.ok(!hasRoute(cad,tool),tool);
 }
 delete globalThis.__testMobileField;
 const officer=render({id:'test',rank:'Officer',last_name:'Example',role:'user',additional_roles:['officer']});
 assert.ok(officer.includes('<h1>Officer workspace</h1>'));
 assert.ok(hasRoute(officer,'CallsForService'));
 assert.ok(!officer.includes('>Administration</button>'));
 assert.ok(!officer.includes('>Supervisor tools</button>'));
 const combined=render({id:'test',rank:'Sergeant',role:'user',additional_roles:['officer','cad_access','dispatch','hr']});
 assert.ok(combined.includes('Open CAD')&&combined.includes('Open Dispatch'));
 assert.ok(combined.includes('>Human Resources</button>'));
 const saved=['TimeClock','Schedule','IncidentReports','DailyActivityReports','PostOrders','QRPatrolScan','OfficerDispatchQueue','VirginiaFieldLawAssistant','ParkingRecords','OfficerAvailability','CADCenter'];
 globalThis.localStorage={getItem:key=>key==='pf-workspace-favorites:v1:favorites-user'?JSON.stringify(saved):null};
 const pinnedUser={id:'favorites-user',role:'user',additional_roles:['officer']};
 const page=render(pinnedUser);
 const favoriteSection=page.slice(page.indexOf('aria-label="Favorites"'),page.indexOf('</section>',page.indexOf('aria-label="Favorites"')));
 for(const path of ['TimeClock','Schedule','IncidentReports','OfficerAvailability'])assert.ok(hasRoute(favoriteSection,path),path);
 assert.ok(!hasRoute(favoriteSection,'CADCenter'));
 const adminFavorites=render({...admin,id:'favorites-user'},'/Home?area=admin');
 const adminSection=adminFavorites.slice(adminFavorites.indexOf('aria-label="Favorites"'),adminFavorites.indexOf('</section>',adminFavorites.indexOf('aria-label="Favorites"')));
 assert.ok(!hasRoute(adminSection,'IncidentReports'));
 const adminField=render({...admin,id:'favorites-user'},'/Home?area=officer');
 assert.ok(hasRoute(adminField.slice(adminField.indexOf('aria-label="Favorites"'),adminField.indexOf('</section>',adminField.indexOf('aria-label="Favorites"'))),'IncidentReports'));
 // Preview tiles are live links with return context rather than inspection buttons.
 const roleChecks=[
  ['officer','Officer workspace','TimeClock'],
  ['supervisor','Supervisor workspace','SupervisorOverview'],
  ['trainer','Trainer workspace','TrainerCenter'],
  ['student','Student workspace','StudentPortal'],
  ['visitor','Visitor workspace','VisitorPortal'],
  ['hr','Human Resources workspace','PersonnelCenter'],
  ['client','Client workspace','ClientDashboard'],
 ];
 for(const mobile of [false,true]){
  globalThis.__testMobileField=mobile;
  for(const [role,title,tool] of roleChecks){
   const html=render({...admin,email:'private-admin@example.test',last_name:'Private Admin'},'/Home?preview_role='+role);
   assert.ok(html.includes('<h1>'+title+'</h1>'),role);
   assert.ok(html.includes('data-preview-tool="'+tool+'"'),role+' '+tool);
   assert.ok(html.includes('href="/'+tool+'?preview_role='+role),role+' live route');
   assert.match(html,/Return to admin/);
   assert.match(html,/0 preview tools/);
   assert.doesNotMatch(html,/private-admin@example.test|Private Admin|<select aria-label="Preview workspace role"/);
   if(role==='student'||role==='visitor'){
    assert.doesNotMatch(html,/Open CAD|Open Dispatch|data-preview-tool="AdminDashboard"|data-preview-tool="TimeClock"/);
    const identity=render({id:'actual-'+role,role:'user',additional_roles:[role]});
    assert.ok(identity.includes('<h1>'+title+'</h1>'));
    assert.ok(hasRoute(identity,tool));
    assert.doesNotMatch(identity,/Workspace roles|data-preview-tool=|Open CAD|Open Dispatch/);
   }
  }
 }
 const unauthorized=render({role:'user',id:'restricted',additional_roles:['officer']},'/Home?preview_role=trainer');
 assert.match(unauthorized,/<h1>Officer workspace<\/h1>/);
 assert.doesNotMatch(unauthorized,/Workspace roles|data-preview-tool=|AdminDashboard/);
 const normalOwner=render(admin);
 assert.match(normalOwner,/aria-label="Open private workspace preview" aria-expanded="false"/);
 assert.doesNotMatch(normalOwner,/View workspace as|data-role="officer"|Workspace roles/);
 const available=render(admin,'/Home?preview_role=officer');
 for(const [role] of roleChecks)assert.ok(available.includes('data-role="'+role+'"'));
 assert.match(available,/data-role="officer" aria-pressed="true"/);
 assert.match(available,/aria-label="Hide private workspace preview" aria-expanded="true"/);
 for(const entry of ['/Home','/Home?preview_role=officer','/Home?preview_role=student']){
  const ordinary=render({id:'ordinary-colonel',role:'admin',rank:'Colonel',last_name:'Hiers',additional_roles:['full_access']},entry);
  assert.match(ordinary,/<h1>Admin workspace<\/h1>/);
  assert.doesNotMatch(ordinary,/private workspace preview|View workspace as|Workspace roles|data-preview-tool=/);
 }
 for(const removed of ['cad','dispatch','support','full-admin']){
  assert.ok(!available.includes('data-role="'+removed+'"'));
  const old=render(admin,'/Home?preview_role='+removed);
  assert.match(old,/<h1>Admin workspace<\/h1>/);
  assert.doesNotMatch(old,/data-preview-tool=/);
 }
 const filtered=render(admin,'/Home?preview_role=trainer&module=training');
 assert.match(filtered,/<h1>Trainer workspace<\/h1>/);
 assert.ok(filtered.includes('preview_role=trainer'));
 delete globalThis.__testMobileField;
 delete globalThis.localStorage;
 delete globalThis.__testOperationsAuth;
});
