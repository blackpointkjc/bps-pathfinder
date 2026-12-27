import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';
import {canAccessPage} from '../src/lib/workspaceAccess.js';
import {searchAuthorizedPages} from '../src/lib/pageSearch.js';
import {cadAdditionalTools,departmentOperationsModules,operationalRouteLinks} from '../src/lib/departmentWorkspace.js';
const read=f=>readFileSync(f,'utf8');
const roleModule={exports:{}};
new Function('module','exports',(await transform(read('base44/shared/locationHistoryAccess.ts'),{loader:'ts',format:'cjs'})).code)(roleModule,roleModule.exports);
const {canReadOfficerLocationHistory}=roleModule.exports;
const owner={id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access','cad_access','dispatch']};
const identities=[{id:'u',role:'user',additional_roles:['officer','supervisor','cad_access','dispatch','admin']},{...owner,role:'user'}, {id:'s',role:'supervisor',rank:'Colonel'}, {...owner,disabled:true},{...owner,user_type:'client'}];
test('only actual administrators see historical movement in routes, admin directory, and page search',()=>{
 for(const u of identities){
  assert.equal(canAccessPage(u,'AdminLocationTracker'),false);
  assert.ok(!searchAuthorizedPages(u,'historical movement').flatMap(m=>m.tools).some(t=>t.page==='AdminLocationTracker'));
  assert.ok(!departmentOperationsModules(u).flatMap(m=>m.tools).some(t=>t.page==='AdminLocationTracker'));
 }
 assert.equal(canAccessPage(owner,'AdminLocationTracker'),true);
 assert.equal(searchAuthorizedPages(owner,'historical movement').flatMap(m=>m.tools)[0].query,'view=history');
 assert.ok(departmentOperationsModules(owner).find(m=>m.id==='sites').tools.some(t=>t.page==='AdminLocationTracker'));
 assert.equal(operationalRouteLinks(owner,'AdminLocationTracker').length,0);
 assert.ok(!cadAdditionalTools(owner).some(t=>['AdminLocationTracker','AdminAutoDispatchControls'].includes(t.page)));
});
test('legacy history API and audit API enforce current administrator role and fail closed',async()=>{
 const sdk=current=>({asServiceRole:{entities:{User:{get:async()=>current}}}});
 for(const u of identities)assert.equal(await canReadOfficerLocationHistory(sdk(u),u),false);
 assert.equal(await canReadOfficerLocationHistory(sdk(owner),owner),true);
 assert.equal(await canReadOfficerLocationHistory(sdk({...owner,role:'user'}),owner),false);
 assert.equal(await canReadOfficerLocationHistory(sdk({...owner,disabled:true}),owner),false);
 assert.equal(await canReadOfficerLocationHistory({asServiceRole:{entities:{User:{get:async()=>{throw Error('offline')}}}}},owner),false);
 for(const f of ['getOnDutyUnits','getLocationAuditReport'])assert.match(read('base44/functions/'+f+'/entry.ts'),/!await canReadOfficerLocationHistory\(base44, (me|user)\)/);
});
test('history entity role rules deny ordinary client reads and mutations without affecting backend GPS writer',()=>{
 const schema=JSON.parse(read('base44/entities/LocationHistory.jsonc'));
 for(const op of ['create','read','update','delete'])assert.deepEqual(schema.rls[op],{user_condition:{role:'admin'}});
 assert.match(read('base44/functions/logLocation/entry.ts'),/asServiceRole.entities.LocationHistory.create/);
 assert.doesNotMatch(read('src/pages/CADCenter.jsx'),/More CAD|Additional CAD tools|extraCommands|HISTORY_TRACKER/);
});
