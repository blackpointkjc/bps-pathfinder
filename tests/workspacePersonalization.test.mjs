import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readLocalToolUsage,recordToolVisit,mergeAccountToolUsage,frequentTools,usageStorageKey} from '../src/lib/workspaceToolUsage.js';
import {deleteAllDepartmentNotices,deletableDepartmentNotice} from '../src/lib/departmentNotificationInbox.js';
const now=Date.parse('2026-12-25T09:00:00Z');
const user={id:'a',email:'a@example.test'};
const other={id:'b',email:'b@example.test'};
const storage=()=>{const map=new Map();return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value)}};
test('automatically imports the signed-in user’s existing tool visits and records repeat usage without duplicates',()=>{
 const s=storage();
 s.setItem('bps-unread-counts:a@example.test:visited',JSON.stringify({TimeClock:now-100000,Schedule:now-300000,Home:now-1000}));
 s.setItem('bps-unread-counts:b@example.test:visited',JSON.stringify({AdminDashboard:now}));
 assert.deepEqual(Object.keys(readLocalToolUsage(s,user)),['TimeClock','Schedule']);
 assert.deepEqual(Object.keys(readLocalToolUsage(s,other)),['AdminDashboard']);
 assert.equal(recordToolVisit(s,user,'TimeClock',now),true);
 assert.equal(recordToolVisit(s,user,'TimeClock',now+1000),false);
 assert.equal(recordToolVisit(s,user,'TimeClock',now+61000),true);
 assert.equal(recordToolVisit(s,user,'Home',now+62000),false);
 assert.equal(readLocalToolUsage(s,user).TimeClock.count,3);
 assert.ok(!readLocalToolUsage(s,other).TimeClock);
 assert.ok(s.getItem(usageStorageKey('a')));
});
test('cloud snapshots aggregate per account and do not double-count repeated device rows',()=>{
 const row=(owner,device,count,lastAt)=>({owner_user_id:owner,device_id:device,usage_json:JSON.stringify({TimeClock:{count,lastAt}})});
 const rows=[row('a','d1',4,now-1000),row('a','d1',3,now-2000),row('a','d2',2,now-1000),row('b','d3',999,now)];
 const merged=mergeAccountToolUsage(rows,'a','d1',{TimeClock:{count:5,lastAt:now},Schedule:{count:1,lastAt:now}});
 assert.equal(merged.TimeClock.count,7);
 assert.equal(merged.Schedule.count,1);
 const tools=[{page:'TimeClock'},{page:'Schedule'},{page:'CADCenter'}];
 assert.deepEqual(frequentTools(merged,tools,[],now).map(x=>x.page),['TimeClock','Schedule']);
 assert.deepEqual(frequentTools({...merged,AdminDashboard:{count:400,lastAt:now}},tools,['TimeClock'],now).map(x=>x.page),['Schedule']);
});
test('private usage entity is creator scoped; personalized section and manual pins are independent',()=>{
 const schema=JSON.parse(readFileSync('base44/entities/WorkspaceToolUsage.jsonc','utf8'));
 for(const verb of ['read','update','delete'])assert.deepEqual(schema.rls[verb],{created_by_id:'{{user.id}}'});
 assert.deepEqual(schema.rls.create.$and,[{created_by_id:'{{user.id}}'},{'data.owner_user_id':'{{user.id}}'}]);
 assert.match(readFileSync('src/pages/Home.jsx','utf8'),/frequentTools\(usage,tools,pins\)/);
 assert.match(readFileSync('src/Layout.jsx','utf8'),/canAccessPage\(user,page\)\)recordToolVisit/);
});
const notice=(id,extra={})=>({id:String(id),recipient_email:user.email,created_date:new Date(now-10000).toISOString(),...extra});
test('delete all snapshots every page before deleting only the current recipient’s eligible history',async()=>{
 const existing=Array.from({length:235},(_,i)=>notice(i));
 const protectedNotice=notice('protected',{requires_acknowledgment:true});
 const acknowledged=notice('acknowledged',{requires_acknowledgment:true,acknowledged_at:'2026-12-24T00:00:00Z'});
 const foreign=notice('foreign',{recipient_email:other.email});
 const future=notice('future',{scheduled_send_date:'2026-12-26'});
 const arrivedLater=notice('later',{created_date:new Date(now+1000).toISOString()});
 const rows=[...existing,protectedNotice,acknowledged,foreign,future,arrivedLater];
 const requests=[];let reads=0;
 const entity={filter:async(query,{limit,cursor})=>{
  assert.equal(query.recipient_email,user.email);assert.equal(query.created_date.$lte,new Date(now).toISOString());assert.equal(limit,100);
  const start=Number(cursor||0);reads++;
  return {items:rows.slice(start,start+limit),has_more:start+limit<rows.length,next_cursor:String(start+limit)};
 },deleteMany:async(query)=>{
  assert.equal(reads,3);assert.equal(query.recipient_email,user.email);assert.ok(query.id.$in.length<=100);
  requests.push(...query.id.$in);return {success:true,deleted:query.id.$in.length};
 }};
 const result=await deleteAllDepartmentNotices(entity,user.email,{now});
 assert.equal(result.deleted,236);assert.equal(result.failed,0);assert.equal(result.protectedCount,1);
 assert.equal(requests.length,236);
 for(const row of [protectedNotice,foreign,future,arrivedLater])assert.ok(!requests.includes(row.id));
 assert.ok(requests.includes(acknowledged.id));
 assert.equal(deletableDepartmentNotice(protectedNotice,user.email,now),false);
});
test('failed pagination makes no destructive request; partial failure reports confirmed deletions and stops',async()=>{
 let deletes=0;
 await assert.rejects(deleteAllDepartmentNotices({filter:async()=>({items:[notice('1')],has_more:true,next_cursor:'same'}),deleteMany:async()=>{deletes++}},user.email,{now}));
 assert.equal(deletes,0);
 const rows=Array.from({length:150},(_,i)=>notice(i));
 const result=await deleteAllDepartmentNotices({filter:async(_,opts)=>({items:opts.cursor?rows.slice(100):rows.slice(0,100),has_more:!opts.cursor,next_cursor:'next'}),deleteMany:async q=>{deletes++;if(deletes===2)throw Error('offline');return {success:true,deleted:q.id.$in.length}}},user.email,{now});
 assert.equal(result.deleted,100);assert.equal(result.failed,50);assert.equal(result.confirmed.length,100);
});
