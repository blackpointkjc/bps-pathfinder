import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {isDispatchDuty,canManageDispatchDuty} from '../src/lib/dispatchDuty.js';
import {noticePage} from '../src/lib/workspaceUnread.js';
const tsModule=async path=>import('data:text/javascript;base64,'+Buffer.from((await transform(await readFile(path,'utf8'),{loader:'ts',format:'esm'})).code).toString('base64'));
test('dispatch duty is independent of field status and does not grant access',async()=>{
 const duty=await tsModule('base44/shared/dispatchDuty.ts');
 const dual={id:'a',status:'Available',additional_roles:['officer','dispatch']};
 for(const fn of [isDispatchDuty,duty.isDispatchDuty]){
  assert.equal(fn(dual),false);
  assert.equal(fn({...dual,dispatch_duty_active:true}),true);
  assert.equal(fn({...dual,additional_roles:['dispatch']}),true);
  assert.equal(fn({...dual,additional_roles:['officer']}),false);
 }
 assert.equal(canManageDispatchDuty({...dual,rank:'Sergeant'}),true);
 assert.equal(duty.canManageDispatchDuty({...dual,rank:'Sergeant'}),true);
 assert.equal(duty.canManageDispatchDuty({...dual,additional_roles:['officer']}),false);
 assert.equal(duty.canManageDispatchDuty({...dual,rank:'Sergeant',disabled:true}),false);
});
test('supervisor can designate a dispatch authorized person, cannot switch a busy field officer, and can release duty',async()=>{
 const duty=await tsModule('base44/shared/dispatchDuty.ts');
 const actor={id:'supervisor',role:'user',additional_roles:['supervisor'],tenant_id:'a'};
 const officer={id:'field',email:'field@example.test',status:'Available',additional_roles:['officer','dispatch'],tenant_id:'a'};
 const other={id:'other',email:'other@example.test',status:'Available',additional_roles:['officer'],tenant_id:'a'};
 const tables={User:[actor,officer,other],Unit:[{id:'unit',user_id:'field',status:'Available'}],ActiveOfficer:[{id:'sess',officer_email:officer.email,status:'Available',session_active:true}],CallAssignment:[],DispatchCall:[],TimeEntry:[{officer_email:officer.email,clock_in:new Date().toISOString()}],OfficerStatusOverride:[],Notification:[]};
 let caller=actor;
 const match=(row,q)=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(part=>match(row,part)):v&&typeof v==='object'&&'$in'in v?(Array.isArray(row[k])?row[k].some(x=>v.$in.includes(x)):v.$in.includes(row[k])):v&&typeof v==='object'?('$ne'in v?row[k]!==v.$ne:'$exists'in v?(row[k]!==undefined)===v.$exists:true):row[k]===v);
 const db=new Proxy({},{get:(_,name)=>({get:async id=>tables[name].find(x=>x.id===id),list:async()=>tables[name],filter:async q=>tables[name].filter(x=>match(x,q)),update:async(id,patch)=>Object.assign(tables[name].find(x=>x.id===id),patch),create:async data=>{tables[name].push(data);return data}})});
 const sdk={auth:{me:async()=>caller},asServiceRole:{entities:db}};
 const source=(await readFile('base44/functions/manageDispatchDuty/entry.ts','utf8')).replace(/^import .*;\n/gm,'');
 const code=(await transform(source,{loader:'ts',format:'esm'})).code;let handler;
 new Function('createClientFromRequest','portalSessionState','canManageDispatchDuty','hasDispatchRole','hasActiveFieldAssignments','linkedDutyRows','isOutOfOffice','Deno',code)(()=>sdk,async()=>({state:'current'}),duty.canManageDispatchDuty,duty.hasDispatchRole,duty.hasActiveFieldAssignments,duty.linkedDutyRows,()=>false,{serve:fn=>handler=fn});
 const invoke=async(action,officer_id)=>{const res=await handler(new Request('https://example.test',{method:'POST',body:JSON.stringify({action,officer_id})}));return [res.status,await res.json()]};
 let result=await invoke('list');assert.equal(result[0],200);assert.deepEqual(result[1].users.map(u=>u.id),['field']);
 caller=other;assert.equal((await invoke('assign','field'))[0],403);caller=actor;
 assert.equal((await invoke('assign','other'))[0],403);
 tables.DispatchCall.push({id:'call',status:'On Scene',assigned_units:['field']});assert.equal((await invoke('assign','field'))[0],409);
 tables.DispatchCall[0].status='Cleared';
 result=await invoke('assign','field');assert.equal(result[0],200,JSON.stringify(result));assert.equal(officer.dispatch_duty_locked,true);assert.equal(tables.ActiveOfficer[0].status,'Dispatch');assert.equal(tables.Unit[0].status,'Dispatch');assert.equal(tables.ActiveOfficer[0].session_active,true);
 result=await invoke('release','field');assert.equal(result[0],200,JSON.stringify(result));assert.equal(officer.dispatch_duty_active,false);assert.equal(officer.status,'Available');assert.equal(tables.ActiveOfficer[0].status,'Available');
});
test('unread notification type maps to its own tool and unknown notices go to the notification center',()=>{
 assert.equal(noticePage({type:'call_assignment'}),'OfficerDispatchQueue');
 assert.equal(noticePage({type:'training_assigned'}),'OfficerTraining');
 assert.equal(noticePage({type:'schedule_changed'}),'Schedule');
 assert.equal(noticePage({type:'system_issue',source_name:'Dispatch Duty'}),'DispatchCenter');
 assert.equal(noticePage({type:'system_issue'}),'NotificationCenter');
});
