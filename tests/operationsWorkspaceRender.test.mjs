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
  builder.onResolve({filter:/^@\//},args=>{const relative=args.path.slice(2);const file=relative==='utils'?'src/utils/index.ts':'src/'+relative+'.js';return {path:path.resolve(file)}});
 }}]});
 const mod={exports:{}};new Function('require','module','exports',result.outputFiles[0].text)(require,mod,mod.exports);
 const render=(user,entry='/Home')=>{globalThis.__testOperationsAuth={user,logout:()=>{}};return renderToStaticMarkup(React.createElement(MemoryRouter,{initialEntries:[entry]},React.createElement(mod.exports.default)))};
 const officer=render({id:'test',rank:'Officer',last_name:'Example',role:'user',additional_roles:['officer']});
 assert.match(officer,/Department workspace/);assert.match(officer,/Quick access/);assert.match(officer,/Patrol &amp; field operations/);assert.doesNotMatch(officer,/Open CAD console|Dispatch workstation|Employee records|AccountingPayroll/);
 const combined=render({id:'test',rank:'Sergeant',role:'user',additional_roles:['officer','cad_access','dispatch','hr']});
 assert.match(combined,/Open CAD console/);assert.match(combined,/Dispatch workstation/);assert.match(combined,/Personnel &amp; duty management/);assert.match(combined,/Reports &amp; records/);
 const all=render({role:'user',id:'hr',additional_roles:['hr']},'/Home?module=all');
 assert.match(all,/Employee records/);assert.match(all,/Adjust PTO balances/);assert.doesNotMatch(all,/Incident report|Open CAD console|Dispatch workstation/);
 delete globalThis.__testOperationsAuth;
});
