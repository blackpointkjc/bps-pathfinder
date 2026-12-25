import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router-dom';
import {createRequire} from 'node:module';
import path from 'node:path';
const require=createRequire(import.meta.url);
test('full-page home renders functional cards for combined roles, and the all-tools route renders individual tools',async()=>{
 const result=await build({entryPoints:['src/pages/Home.jsx'],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',external:['react','react/jsx-runtime','react-dom','react-router-dom'],plugins:[{name:'mock-auth',setup(builder){
  builder.onResolve({filter:/^@\/lib\/AuthContext$/},()=>({path:'auth',namespace:'mock'}));
  builder.onLoad({filter:/^auth$/,namespace:'mock'},()=>({contents:'export const useAuth=()=>globalThis.__testOperationsAuth;'}));
  builder.onResolve({filter:/\.css$/},()=>({path:'css',namespace:'mock'}));
  builder.onLoad({filter:/^css$/,namespace:'mock'},()=>({contents:''}));
  builder.onResolve({filter:/^@\//},args=>{const relative=args.path.slice(2);const file=relative==='utils'?'src/utils/index.ts':'src/'+relative+(path.extname(relative)?'':'.js');return {path:path.resolve(file)}});
 }}]});
 const mod={exports:{}};new Function('require','module','exports',result.outputFiles[0].text)(require,mod,mod.exports);
 const render=(user,entry='/Home')=>{globalThis.__testOperationsAuth={user,logout:()=>{}};return renderToStaticMarkup(React.createElement(MemoryRouter,{initialEntries:[entry]},React.createElement(mod.exports.default)))};
 const officer=render({id:'test',rank:'Officer',last_name:'Example',role:'user',additional_roles:['officer']});
 assert.match(officer,/<h1>Officer workspace<\/h1>/);assert.match(officer,/Quick access/);assert.match(officer,/Patrol &amp; site checks/);assert.doesNotMatch(officer,/Open CAD console|Dispatch workstation|Employee records|AccountingPayroll/);
 const combined=render({id:'test',rank:'Sergeant',role:'user',additional_roles:['officer','cad_access','dispatch','hr']});
 assert.match(combined,/Open CAD console/);assert.match(combined,/Dispatch workstation/);assert.match(combined,/Personnel &amp; organization/);assert.match(combined,/Reports &amp; records/);
 const all=render({role:'user',id:'hr',additional_roles:['hr']},'/Home?module=all');
 assert.match(all,/Employee records/);assert.match(all,/Adjust PTO balances/);assert.doesNotMatch(all,/Incident report|Open CAD console|Dispatch workstation/);
 // Seed the actual per-account browser favorites store before rendering.
 const saved=['TimeClock','Schedule','IncidentReports','DailyActivityReports','PostOrders','QRPatrolScan','OfficerDispatchQueue','VirginiaFieldLawAssistant','ParkingRecords','OfficerAvailability','CADCenter'];
 globalThis.localStorage={getItem:key=>key==='pf-workspace-favorites:v1:favorites-user'?JSON.stringify(saved):null};
 const pinnedUser={id:'favorites-user',role:'user',additional_roles:['officer']};
 for(const entry of ['/Home','/Home?module=all','/Home?module=records']){
  const page=render(pinnedUser,entry);
  const favoriteSection=page.slice(page.indexOf('aria-label="Favorites"'),page.indexOf('</section>',page.indexOf('aria-label="Favorites"')));
  assert.match(favoriteSection,/10 saved tools/);
  assert.match(favoriteSection,/Remove Clock in \/ out from favorites/);
  assert.match(favoriteSection,/Remove My availability from favorites/);
  assert.doesNotMatch(favoriteSection,/CAD command console/);
  assert.ok(favoriteSection.indexOf('Clock in / out')<favoriteSection.indexOf('My availability'));
  assert.ok(page.indexOf('aria-label="Favorites"')<page.indexOf(entry==='/Home'?'Department functions':'ops-tool-directory'));
 }
 delete globalThis.localStorage;
 delete globalThis.__testOperationsAuth;
});
