import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {allowedCenters,canAccessPage,workspaceHome,hasCadAccess} from '../src/lib/workspaceAccess.js';
import {workspaceSections} from '../src/lib/workspaceCatalog.js';
import {buildSync} from 'esbuild';
const role=(...additional_roles)=>({role:'user',additional_roles});
const owner={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access','accounting']};
const base=[['officer','TimeClock'],['supervisor','SupervisorTasks'],['cad_access','CADCenter'],['dispatch','DispatchCenter'],['hr','HRCenter'],['trainer','TrainerCenter'],['support','AdminSupportStaffClock'],['ia','ProfessionalStandards']];
test('each assigned role gets its own functions and not unrelated department workspaces',()=>{
 for(const [grant,route] of base){
  const u=role(grant);
  assert.ok(canAccessPage(u,route),grant+' must access '+route);
  for(const [other,target] of base){
   if(other===grant||(grant==='supervisor'&&other==='officer')||(grant==='hr'&&other==='support'))continue;
   assert.equal(canAccessPage(u,target),false,grant+' must not access '+target);
  }
  assert.equal(workspaceHome(u),'Home');
 }
 assert.equal(canAccessPage(role('officer'),'OfficerDispatchQueue'),true);
 assert.equal(hasCadAccess(role('officer')),false);
 assert.equal(canAccessPage(role('dispatch'),'DispatcherShiftReports'),true);
 assert.equal(hasCadAccess(role('dispatch')),false);
 assert.equal(canAccessPage(role('cad_access'),'CommandDashboard'),true);
 assert.equal(canAccessPage(role('cad_access'),'DispatchCenter'),false);
 assert.equal(canAccessPage(role('cad_access'),'CallHistory'),false);
});
test('combined roles compose without granting unrelated privileges; unknown routes deny',()=>{
 const u=role('officer','hr','cad_access');
 for(const p of ['Home','TimeClock','OfficerDispatchQueue','HRCenter','CADCenter','Navigation','Announcements'])assert.equal(canAccessPage(u,p),true,p);
 for(const p of ['DispatchCenter','AdminCenter','AccountingCenter','TrainerCenter','ProfessionalStandards','FutureUnmappedPage'])assert.equal(canAccessPage(u,p),false,p);
 assert.equal(canAccessPage(role(),'Home'),false);
 assert.equal(canAccessPage({role:'admin'},'CADCenter'),false);
 assert.equal(canAccessPage({role:'admin'},'AdminCenter'),true);
});
test('owner accounting and IA permissions, explicit dispatch, denied stale full access',()=>{
 for(const p of ['AccountingCenter','ProfessionalStandards','CADCenter','CallHistory','AdminCenter','Personnel'])assert.equal(canAccessPage(owner,p),true,p);
 assert.equal(canAccessPage(owner,'DispatchCenter'),false);
 assert.equal(canAccessPage({...owner,additional_roles:['full_access','dispatch']},'DispatchCenter'),true);
 assert.equal(canAccessPage(role('full_access','accounting'),'AccountingCenter'),false);
 assert.equal(canAccessPage(role('full_access'),'AdminCenter'),false);
 assert.equal(canAccessPage(role('ia'),'AdminCenter'),false);
});
test('client student visitor identities stay exclusive, disabled and pending accounts deny',()=>{
 for(const [identity,page] of [['client','ClientCenter'],['student','StudentPortal'],['visitor','VisitorPortal']]){
  const u={...owner,user_type:identity,additional_roles:['full_access','dispatch','officer','hr']};
  assert.deepEqual(allowedCenters(u),[identity]);
  assert.ok(canAccessPage(u,page));
  assert.ok(canAccessPage(u,'Home'));
  for(const p of ['CADCenter','OfficerCenter','DispatchCenter','HRCenter','AdminCenter','AccountingCenter'])assert.equal(canAccessPage(u,p),false,identity+' '+p);
 }
 for(const patch of [{disabled:true},{portal_approved:false},{account_status:'pending'},{account_status:'suspended'},{employment_status:'terminated'},{termination_date:'2025-01-01'}])
  assert.equal(canAccessPage({...owner,...patch},'Home'),false);
});
test('authorized menu links are registered, unique and role-filtered',()=>{
 const config=readFileSync('src/pages.config.js','utf8');
 const registry=config.match(/^export const PAGES\s*=\s*\{([\s\S]*?)\n\}/m)[1];
 const names=new Set([...registry.matchAll(/["']([^"']+)["']\s*:/g)].map(m=>m[1]));
 const supplemental=readFileSync('src/lib/lazyPages.js','utf8').split('\n').find(x=>x.startsWith('const routes ='));
 for(const match of supplemental.matchAll(/\['([^']+)',\s*'[^']+\.jsx'\]/g))names.add(match[1]);
 for(const u of [...base.map(([r])=>role(r)),role('dispatch','officer','cad_access','hr'),owner,{...owner,dispatch_role:true},role('client'),role('student'),role('visitor')]){
  const links=workspaceSections(u).flatMap(s=>s.links.map(l=>l[1]));
  assert.equal(new Set(links).size,links.length);
  for(const page of links){assert.ok(names.has(page),'unregistered '+page);assert.ok(canAccessPage(u,page),'inaccessible '+page);}
  assert.equal(links.includes('DispatchCenter'),canAccessPage(u,'DispatchCenter'));
 }
});
test('alert deep links follow the authorized work surface',()=>{
 const output=buildSync({entryPoints:['src/lib/cadNavigation.js'],bundle:true,write:false,format:'cjs',platform:'node'}).outputFiles[0].text;
 const mod={exports:{}};new Function('module','exports','require',output)(mod,mod.exports,()=>{throw Error('unexpected dependency')});
 const {roleCallDestination,cadDestination}=mod.exports;
 assert.equal(roleCallDestination(role('officer'),'Navigation'),'OfficerDispatchQueue');
 assert.equal(roleCallDestination(role('dispatch'),'Navigation'),'DispatchCenter');
 assert.equal(roleCallDestination(role('cad_access'),'Navigation'),'Navigation');
 assert.equal(roleCallDestination(role('hr'),'Navigation'),null);
 const loc={search:'',pathname:'/Home'};
 assert.equal(cadDestination('OfficerDispatchQueue',new URLSearchParams({call_id:'x'}),loc),'/OfficerDispatchQueue?call_id=x');
 assert.equal(cadDestination('DispatchCenter','call_id=x',loc),'/DispatchCenter?call_id=x');
 assert.match(cadDestination('Navigation','call_id=x',loc),/^\/CADCenter\?call_id=x&section=live&tool=map$/);
});
