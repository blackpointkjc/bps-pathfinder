import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const load=async path=>import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText).toString('base64'));
const {resolveDutyStatus}=await load('base44/functions/getOnDutyUnits/dutyStatus.ts');
const old='2026-12-03T05:00:00Z',now='2026-12-03T06:00:00Z',later='2026-12-03T06:10:00Z';
test('all six explicit duty choices survive a later stale GPS heartbeat and older assignment',()=>{
 for(const status of ['Available','Enroute','On Scene','Busy','Out of Service','Dispatch']){
  const user={status,status_since:now,last_updated:now};
  const active={status:'Available',last_update:later,session_active:true};
  assert.equal(resolveDutyStatus(user,active,null,'Dispatched',null).status,status);
  assert.equal(resolveDutyStatus(user,active,{assigned_at:old},'Dispatched',null).status,status);
 }
});
test('a genuinely newer assignment or verified call action can advance status, but not OOS or distress',()=>{
 const assignment={assigned_at:later};
 for(const status of ['Out of Service','Distress'])assert.equal(resolveDutyStatus({status,status_since:now},{},assignment,'Dispatched',null).status,status);
 assert.equal(resolveDutyStatus({status:'Available',status_since:now},{},assignment,'Dispatched',null).status,'Dispatched');
 assert.equal(resolveDutyStatus({status:'Busy',status_since:now},{},{assigned_at:old},'On Scene',{created_date:later}).status,'On Scene');
 assert.equal(resolveDutyStatus({status:'Busy',status_since:now},{},assignment,'Dispatched',null,true).status,'Out of Service');
});
test('realtime updates reject older status versions and keep GPS presence separate',()=>{
 const source=readFileSync('src/lib/officerLocationHub.js','utf8');
 const fn=source.slice(source.indexOf('function realtimeOfficerRecord'),source.indexOf('function applyRealtimeEventToSnapshotCache')).replace('export function','function');
 const apply=new Function('scrubUnitLocation',fn+';return applyOfficerLocationEvent;')(x=>x);
 const rows=[{id:'u',active_officer_id:'a',email:'x@test.invalid',status:'On Scene',status_source:'user_duty_status',status_since:now,session_active:true}];
 assert.equal(apply(rows,{type:'update',id:'a',data:{status:'Available',last_update:later,session_active:true}})[0].status,'On Scene');
 assert.equal(apply(rows,{type:'update',id:'u',directory_profile:true,data:{status:'Available',status_since:old}})[0].status,'On Scene');
 assert.equal(apply(rows,{type:'update',id:'u',directory_profile:true,data:{status:'Busy',status_since:later}})[0].status,'Busy');
});
