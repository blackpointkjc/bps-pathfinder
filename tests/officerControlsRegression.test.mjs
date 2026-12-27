import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {dutyEventPatch,mergeDutyState,resolveRosterDuty} from '../src/lib/officerDutyState.js';
const statuses=['Available','Enroute','On Scene','Busy','Out of Service','Dispatch'];
const before='2026-12-26T22:00:00Z',after='2026-12-26T23:00:00Z';
test('every confirmed status and both dispatch flags survive stale events and aliases',()=>{
 const original={id:'u',email:'work@example.test',auth_email:'auth@example.test',status:'Dispatch',dispatch_duty_active:true,dispatch_duty_locked:false,status_since:before};
 for(const status of statuses){
  const d={officer_id:'u',email:'auth@example.test',status,dispatch_duty_active:status==='Dispatch',dispatch_duty_locked:false,last_updated:after};
  const user=mergeDutyState(original,dutyEventPatch(original,d));
  assert.equal(user.status,status);
  assert.equal(user.dispatch_duty_active,status==='Dispatch');
  assert.equal(mergeDutyState(user,original).status,status);
  assert.equal(mergeDutyState(user,original).dispatch_duty_active,status==='Dispatch');
  assert.equal(resolveRosterDuty(original,user).status,status);
  assert.equal(resolveRosterDuty(user,original).dispatch_duty_active,status==='Dispatch');
 }
 assert.equal(dutyEventPatch(original,{officer_id:'other',email:original.email,status:'Busy'}),null);
});
const source=async p=>(await transform((await readFile(p,'utf8')).replace(/^import .*;\n/gm,''),{loader:'ts',format:'esm'})).code;
test('six backend transitions persist to all existing mirrors, leave sessions and records intact, preserve supervisor locks',async()=>{
 let handler;
 const u={id:'u',email:'u@test',role:'admin',additional_roles:['officer','dispatch'],status:'Dispatch',dispatch_duty_active:true,dispatch_duty_locked:false};
 const units=[{id:'a',status:'Dispatch'},{id:'b',status:'Dispatch'}],live=[{id:'c',status:'Dispatch',session_active:true}];
 const entity=(rows)=>({filter:async()=>rows,update:async(id,patch)=>Object.assign(rows.find(r=>r.id===id),patch)});
 const db={User:{get:async()=>u,update:async(id,patch)=>Object.assign(u,patch)},Unit:entity(units),ActiveOfficer:entity(live),TimeEntry:entity([]),OfficerStatusOverride:entity([]),CallStatusLog:{create:async()=>{}}};
 const sdk={auth:{me:async()=>u},asServiceRole:{entities:db}};
 new Function('createClientFromRequest','portalSessionState','hasDispatchRole','hasActiveFieldAssignments','isOutOfOffice','Deno',await source('base44/functions/updateOfficerStatus/entry.ts'))(()=>sdk,async()=>({state:'current'}),()=>true,async()=>false,()=>false,{serve:fn=>handler=fn});
 const call=async status=>handler(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({status})}));
 for(const status of statuses){
  const res=await call(status);const p=await res.json();assert.equal(res.status,200,JSON.stringify(p));
  assert.equal(p.status,status);assert.equal(u.status,status);assert.equal(u.dispatch_duty_active,status==='Dispatch');assert.equal(p.sync_pending,false);
  assert.ok(units.every(x=>x.status===status));assert.equal(live[0].status,status);assert.equal(live[0].session_active,true);assert.equal(units.length,2);
 }
 u.dispatch_duty_locked=true;assert.equal((await call('Available')).status,403);
 u.dispatch_duty_locked=false;db.TimeEntry=entity([{id:'open'}]);assert.equal((await call('Out of Service')).status,409);
 db.TimeEntry=entity([]);db.Unit.update=async()=>{throw Error('temporarily unavailable')};const res=await call('Busy');assert.equal((await res.json()).sync_pending,true);assert.equal(u.status,'Busy');
});
test('privacy get/set uses shared session verification, saves both choices, never rewrites duty status',async()=>{
 let handler,state='current',hidden=false;
 const u={id:'u',email:'u@test',role:'admin',rank:'Colonel',status:'Available',dispatch_duty_active:false};
 const rows=[{id:'p',hidden:false,officer_email:u.email}];
 const live=[{id:'l',status:'Available',live_location_hidden:false,latitude:1}];
 const entity=arr=>({filter:async()=>arr,update:async(id,patch)=>Object.assign(arr.find(x=>x.id===id),patch)});
 const db={User:{get:async()=>u},LiveLocationPrivacy:entity(rows),ActiveOfficer:entity(live),OfficerDistress:entity([]),Unit:entity([])};
 const sdk={auth:{me:async()=>u},asServiceRole:{entities:db}};
 new Function('createClientFromRequest','portalSessionState','canHideLiveLocation','isLiveLocationHidden','clearedLivePosition','Deno',await source('base44/functions/manageLiveLocationPrivacy/entry.ts'))(()=>sdk,async()=>({state}),()=>true,async()=>rows[0].hidden,{live_location_hidden:true,latitude:null},{serve:fn=>handler=fn});
 const invoke=async data=>handler(new Request('https://test.invalid',{method:'POST',body:JSON.stringify(data)}));
 for(const hidden of [true,false]){
  let res=await invoke({action:'set',hidden});let p=await res.json();assert.equal(res.status,200,JSON.stringify(p));assert.equal(p.hidden,hidden);assert.equal(rows[0].hidden,hidden);
  assert.equal(live[0].live_location_hidden,hidden);assert.equal(u.status,'Available');assert.equal(live[0].status,'Available');assert.equal('status' in p,false);
  res=await invoke({action:'get'});assert.equal((await res.json()).hidden,hidden);
 }
 state='unknown';assert.equal((await invoke({action:'get'})).status,503);
 state='invalid';assert.equal((await invoke({action:'get'})).status,401);
});
