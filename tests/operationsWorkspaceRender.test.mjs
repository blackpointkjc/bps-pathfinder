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
 const admin={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access','accounting','dispatch']};
 for(const mobile of [false,true]){
  globalThis.__testMobileField=mobile;
  const adminHome=render(admin);
  assert.equal((adminHome.match(/class="df-card"/g)||[]).length,14);
  assert.equal((adminHome.match(/class="df-tool"/g)||[]).length,50);
  assert.match(adminHome,/href="\/AdminLocationTracker"/);
  assert.match(adminHome,/href="\/AdminAutoDispatchControls"/);
  assert.doesNotMatch(adminHome,/tools across [0-9]+ functions/);
  assert.doesNotMatch(adminHome,/Filter department functions|Back to workspace/);
  assert.match(adminHome,/class="ops-favorites ops-favorites-band"/);
  assert.ok(adminHome.indexOf('aria-label="Operations dashboard"')<adminHome.indexOf('aria-label="Favorites"'));
  assert.match(adminHome,/HR operations/);
  assert.ok(adminHome.indexOf('data-function="patrol"')<adminHome.indexOf('data-function="records"'));
  assert.doesNotMatch(adminHome,/class="df-card" data-function="response"|class="ops-module-grid"/);
  const selected=render(admin,'/Home?module=personnel');
  assert.equal((selected.match(/class="df-card"/g)||[]).length,1);
  assert.match(selected,/data-function="personnel"/);
  assert.match(selected,/Back to workspace/);
  assert.doesNotMatch(selected,/Filter department functions|tools across [0-9]+ functions/);
  assert.match(selected,/data-focused="true"/);
  assert.doesNotMatch(selected,/data-function="patrol"/);
 }
 delete globalThis.__testMobileField;
 const officer=render({id:'test',rank:'Officer',last_name:'Example',role:'user',additional_roles:['officer']});
 assert.match(officer,/<h1>Officer workspace<\/h1>/);assert.match(officer,/Quick access/);assert.match(officer,/Patrol &amp; site checks/);assert.match(officer,/href="\/OfficerDispatchQueue"[^>]*>[^]*Open CAD/);assert.doesNotMatch(officer,/href="\/CADCenter|Open Dispatch|Employee records|AccountingPayroll/);
 const combined=render({id:'test',rank:'Sergeant',role:'user',additional_roles:['officer','cad_access','dispatch','hr']});
 assert.match(combined,/Open CAD/);assert.match(combined,/Open Dispatch/);assert.match(combined,/Personnel &amp; organization/);assert.match(combined,/Reports &amp; records/);
 const all=render({role:'user',id:'hr',additional_roles:['hr']},'/Home?module=all');
 assert.match(all,/Personnel &amp; organization/);assert.match(all,/Leave &amp; time requests/);assert.doesNotMatch(all,/Incident report|Open CAD|Open Dispatch/);
 // Seed the actual per-account browser favorites store before rendering.
 const saved=['TimeClock','Schedule','IncidentReports','DailyActivityReports','PostOrders','QRPatrolScan','OfficerDispatchQueue','VirginiaFieldLawAssistant','ParkingRecords','OfficerAvailability','CADCenter'];
 globalThis.localStorage={getItem:key=>key==='pf-workspace-favorites:v1:favorites-user'?JSON.stringify(saved):null};
 const pinnedUser={id:'favorites-user',role:'user',additional_roles:['officer']};
 for(const entry of ['/Home','/Home?module=all','/Home?module=records']){
  const page=render(pinnedUser,entry);
  const favoriteSection=page.slice(page.indexOf('aria-label="Favorites"'),page.indexOf('</section>',page.indexOf('aria-label="Favorites"')));
  assert.match(favoriteSection,/8 saved tools/);
  assert.match(favoriteSection,/Remove Clock in \/ out from favorites/);
  assert.match(favoriteSection,/Remove Schedules &amp; coverage from favorites/);
  assert.doesNotMatch(favoriteSection,/CAD command console/);
  assert.ok(favoriteSection.indexOf('Clock in / out')<favoriteSection.indexOf('Schedules &amp; coverage'));
  assert.ok(page.indexOf('aria-label="Favorites"')<page.indexOf(entry==='/Home'?'Department functions':'ops-tool-directory'));
 }
 const ops={id:'favorites-user',role:'admin',additional_roles:['officer','cad_access','dispatch']};
 globalThis.localStorage={getItem:key=>key==='pf-workspace-favorites:v1:favorites-user'?JSON.stringify(['CADCenter','DispatchCenter','OfficerDispatchQueue','Navigation','UnitStatus','BOLOAlerts','DispatcherShiftReports','TimeClock']):null};
 for(const mobile of [false,true])for(const entry of ['/Home','/Home?module=all','/Home?module=response','/Home?module=records']){
  globalThis.__testMobileField=mobile;
  const html=render(ops,entry);
  assert.equal((html.match(/href="\/CADCenter"/g)||[]).length,1,entry);
  assert.equal((html.match(/href="\/DispatchCenter"/g)||[]).length,1,entry);
  assert.doesNotMatch(html,/href="\/(OfficerDispatchQueue|Navigation|UnitStatus|BOLOAlerts|DispatcherShiftReports|CallsForService)(?:[?"\/])/);
  assert.doesNotMatch(html,/CAD &amp; dispatch|Dispatch shift reports|My call assignments/);
  const section=html.slice(html.indexOf('aria-label="Favorites"'),html.indexOf('</section>',html.indexOf('aria-label="Favorites"')));
  assert.match(section,/1 saved tool<\/span>/);
 }
 delete globalThis.__testMobileField;
 globalThis.localStorage={getItem:key=>key==='bps-unread-counts:usage@example.test:visited'?JSON.stringify({Schedule:Date.now()-1000,TimeClock:Date.now()-5000,AdminDashboard:Date.now()}):null};
 const personalized=render({id:'usage',email:'usage@example.test',role:'officer'});
 const auto=personalized.slice(personalized.indexOf('aria-label="Frequently used tools"'),personalized.indexOf('</section>',personalized.indexOf('aria-label="Frequently used tools"')));
 assert.match(auto,/Schedules &amp; coverage/);assert.match(auto,/Clock in \/ out/);assert.doesNotMatch(auto,/Admin Dashboard/);
 assert.ok(personalized.indexOf('Frequently used')<personalized.indexOf('Department functions'));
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
    assert.ok(identity.includes('href="/'+tool+'"'));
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
 assert.match(filtered,/href="\/[^"]+preview_role=trainer&amp;preview_module=training/);
 delete globalThis.__testMobileField;
 delete globalThis.localStorage;
 delete globalThis.__testOperationsAuth;
});
