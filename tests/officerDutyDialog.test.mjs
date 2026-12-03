import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('officer status selection closes the duty dialog before the async save starts',()=>{
 const workspace=readFileSync('src/components/dispatch/LiveCommandWorkspace.jsx','utf8');
 const dashboard=readFileSync('src/pages/CommandDashboard.jsx','utf8');
 assert.ok(workspace.includes("settings(()=>setUtilityPanel(null))"));
 const match=dashboard.match(/onChange=\{newStatus=>(\{closeDutyPanel\(\);void handleStatusChange\(newStatus\);\})\}/);
 assert.ok(match,'Status buttons must use the dialog close callback');
 const calls=[];
 let complete;
 const pending=new Promise(resolve=>{complete=resolve;});
 const handler=new Function('closeDutyPanel','handleStatusChange','return newStatus=>'+match[1])(
   ()=>calls.push('close'),status=>{calls.push(status);return pending;});
 for(const status of ['Available','Enroute','On Scene','Busy','Out of Service','Dispatch']){
   calls.length=0;
   handler(status);
   assert.deepEqual(calls,['close',status]);
 }
 complete();
 assert.ok(dashboard.includes('status: previousStatus'));
 assert.ok(dashboard.includes('window.alert(message)'));
 assert.ok(dashboard.includes('setStatusSaving(false)'));
});
