import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readLocalToolUsage,recordToolVisit,mergeAccountToolUsage,frequentTools,usageStorageKey} from '../src/lib/workspaceToolUsage.js';
import {deleteAllDepartmentNotices,deleteDepartmentNotice,deletableDepartmentNotice,recentDepartmentNotices,historicalDepartmentNotices,excludeConfirmedDismissals,countDepartmentUnread,dismissOneWithFallback,rememberSavedDismissals,readSavedDismissals} from '../src/lib/departmentNotificationInbox.js';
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
 for(const verb of ['read','update','delete'])assert.ok(schema.rls[verb].$and.some(rule=>rule.created_by_id==='{{user.id}}'));
 assert.ok(schema.rls.create.$and.some(rule=>rule.created_by_id==='{{user.id}}'));assert.ok(schema.rls.create.$and.some(rule=>rule['data.owner_user_id']==='{{user.id}}'));
 assert.match(readFileSync('src/pages/Home.jsx','utf8'),/frequentTools\(usage,tools,\[\.\.\.starred\]\)/);
 assert.match(readFileSync('src/Layout.jsx','utf8'),/canAccessPage\(user,page\)\)recordToolVisit/);
});
const notice=(id,extra={})=>({id:String(id),recipient_email:user.email,created_date:new Date(now-10000).toISOString(),...extra});
// Model the persisted server state, not just a successful HTTP response.
const fakeNotificationEntity=(initial,{bulkBehavior}={})=>{
 const rows=initial.map(row=>({...row})),writes=[],reads=[];
 const match=(row,query)=>{
  if(row.recipient_email!==query.recipient_email)return false;
  if(query.id&&!(query.id.$in||[query.id]).includes(row.id))return false;
  if(query.is_dismissed===true&&row.is_dismissed!==true)return false;
  if(query.is_dismissed?.$ne===true&&row.is_dismissed===true)return false;
  if(query.created_date?.$lte&&row.created_date>query.created_date.$lte)return false;
  if(query.$or&&row.requires_acknowledgment===true&&!row.acknowledged_at)return false;
  if(query.source_name&&query.source_name!==row.source_name)return false;
  if(query.type?.$in&&!query.type.$in.includes(row.type))return false;
  return true;
 };
 const filter=async(query,options,limit)=>{
  reads.push(query);
  const matching=rows.filter(row=>match(row,query));
  if(typeof options==='object'){
   const start=Number(options.cursor||0),end=start+options.limit;
   return {items:matching.slice(start,end).map(row=>({...row})),has_more:end<matching.length,next_cursor:String(end)};
  }
  return matching.slice(0,limit).map(row=>({...row}));
 };
 const entity={filter,update:async(id,patch)=>{
  const row=rows.find(row=>row.id===id);
  writes.push(id);Object.assign(row,patch);return {...row};
 },updateMany:async(query,operation)=>{
  if(bulkBehavior){const override=bulkBehavior(query,operation,rows);if(override!==undefined)return override;}
  const matching=rows.filter(row=>match(row,query));
  for(const row of matching){writes.push(row.id);Object.assign(row,operation.$set);}
  return {success:true,updated:matching.length,has_more:false};
 }};
 return {entity,rows,writes,reads};
};
test('delete all snapshots every page and persists dismissal of only the recipient’s eligible notices',async()=>{
 const existing=Array.from({length:235},(_,i)=>notice(i));
 const protectedNotice=notice('protected',{requires_acknowledgment:true});
 const acknowledged=notice('acknowledged',{requires_acknowledgment:true,acknowledged_at:'2026-12-24T00:00:00Z'});
 const foreign=notice('foreign',{recipient_email:other.email});
 const future=notice('future',{scheduled_send_date:'2026-12-26'});
 const arrivedLater=notice('later',{created_date:new Date(now+1000).toISOString()});
 const all=[...existing,protectedNotice,acknowledged,foreign,future,arrivedLater];
 const {entity,rows,writes,reads}=fakeNotificationEntity(all);
 const result=await deleteAllDepartmentNotices(entity,user.email,{now});
 assert.equal(result.deleted,236);assert.equal(result.failed,0);assert.equal(result.protectedCount,1);
 assert.equal(writes.length,236);assert.equal(reads.filter(q=>q.created_date?.$lte).length,3);
 for(const row of [protectedNotice,foreign,future,arrivedLater])assert.ok(!writes.includes(row.id));
 assert.ok(writes.includes(acknowledged.id));
 assert.equal(deletableDepartmentNotice(protectedNotice,user.email,now),false);
 assert.equal(rows.length,all.length);
 assert.ok(rows.filter(r=>writes.includes(r.id)).every(r=>r.is_dismissed&&r.dismissed_at&&r.is_read));
 assert.deepEqual(recentDepartmentNotices(rows,user.email,now).map(r=>r.id),['protected']);
 assert.equal(countDepartmentUnread(recentDepartmentNotices(rows,user.email,now)),1);
 assert.equal((await deleteAllDepartmentNotices(entity,user.email,{now})).deleted,0);
});
test('single delete persists, stays hidden after reload and rejects cross-recipient or required notice',async()=>{
 const recent=notice('recent'),old=notice('old',{created_date:'2026-12-01T00:00:00Z',event_key:'keep-this-event'});
 const protectedNotice=notice('required',{requires_acknowledgment:true}),foreign=notice('foreign',{recipient_email:other.email});
 const {entity,rows,writes}=fakeNotificationEntity([recent,old,protectedNotice,foreign]);
 assert.deepEqual(await deleteDepartmentNotice(entity,user.email,recent,{now}),['recent']);
 assert.deepEqual(await deleteDepartmentNotice(entity,user.email,old,{now}),['old']);
 assert.deepEqual(recentDepartmentNotices(rows,user.email,now).map(r=>r.id),['required']);
 assert.deepEqual(historicalDepartmentNotices(rows,user.email,now),[]);
 assert.equal(rows.find(r=>r.id==='old').event_key,'keep-this-event');
 assert.deepEqual(excludeConfirmedDismissals([recent,protectedNotice],new Set(['recent'])),[protectedNotice]);
 await assert.rejects(deleteDepartmentNotice(entity,user.email,protectedNotice,{now}));
 await assert.rejects(deleteDepartmentNotice(entity,user.email,foreign,{now}));
 assert.deepEqual(writes,['recent','old']);
});
test('bulk success without persisted changes falls back to verified individual updates',async()=>{
 const original=[notice('a'),notice('b')];
 const {entity,writes,rows}=fakeNotificationEntity(original,{bulkBehavior:()=>({success:true,updated:0})});
 const result=await deleteAllDepartmentNotices(entity,user.email,{now});
 assert.equal(result.deleted,2);assert.deepEqual(writes,['a','b']);assert.ok(rows.every(r=>r.is_dismissed));
});
test('failed pagination makes no write and rate-limit stops subsequent batches',async()=>{
 let writes=0;
 await assert.rejects(deleteAllDepartmentNotices({filter:async()=>({items:[notice('1')],has_more:true,next_cursor:'same'}),updateMany:async()=>{writes++}},user.email,{now}));
 assert.equal(writes,0);
 const rows=Array.from({length:150},(_,i)=>notice(i));
 let calls=0;
 const {entity}=fakeNotificationEntity(rows,{bulkBehavior:()=>{if(++calls===2)throw Object.assign(Error('rate limited'),{status:429});}});
 const result=await deleteAllDepartmentNotices(entity,user.email,{now});
 assert.equal(result.deleted,100);assert.equal(result.failed,50);assert.equal(result.confirmed.length,100);
});
test('single no-op update never reports deletion and bulk confirmation is in-app',async()=>{
 const n=notice('no-op');
 const {entity}=fakeNotificationEntity([n]);
 entity.update=async()=>({success:true});
 await assert.rejects(deleteDepartmentNotice(entity,user.email,n,{now}),/not saved/);
 const panel=readFileSync('src/components/NotificationCenter.jsx','utf8');
 assert.ok(!panel.includes('window.confirm('));
 assert.ok(panel.includes('Confirm deletion'));
 const schema=JSON.parse(readFileSync('base44/entities/Notification.jsonc','utf8'));
 assert.equal(schema.properties.is_dismissed.default,false);
 assert.equal(schema.properties.dismissed_at.format,'date-time');
});

test('endpoint failure falls back to recipient-scoped persistence and confirmed IDs survive reload, without leaking to another account',async()=>{
 const n=notice('recent'),{entity,rows}=fakeNotificationEntity([n]);
 let invalidations=0;
 const ids=await dismissOneWithFallback(async()=>({data:{success:true,confirmed:[]}}),entity,user.email,n,{now,invalidateReads:()=>invalidations++});
 assert.deepEqual(ids,['recent']);assert.equal(invalidations,2);
 assert.ok(rows[0].is_dismissed);
 const entries=new Map(),store={getItem:key=>entries.get(key),setItem:(key,value)=>entries.set(key,value)};
 rememberSavedDismissals(user.email,ids,store);
 assert.deepEqual([...readSavedDismissals(user.email,store)],ids);
 assert.deepEqual([...readSavedDismissals(other.email,store)],[]);
 const blocked=fakeNotificationEntity([notice('blocked')]);
 await assert.rejects(dismissOneWithFallback(async()=>{throw Object.assign(Error('Sign in'),{status:401});},blocked.entity,user.email,notice('blocked'),{now}));
 assert.equal(blocked.writes.length,0);
});

test('fallback bulk deletes automatic-dispatch receipts, leaving schedule or welfare receipts intact',async()=>{
 const {entity,rows}=fakeNotificationEntity([notice('no-unit',{type:'system_issue',source_name:'Automatic Property Dispatch',requires_acknowledgment:true}),notice('assigned',{type:'call_assignment',source_name:'Automatic Property Dispatch',requires_acknowledgment:true}),notice('schedule',{type:'schedule_changed',requires_acknowledgment:true}),notice('welfare',{type:'call_assignment',source_name:'CAD Welfare Monitor',requires_acknowledgment:true})]);
 const result=await deleteAllDepartmentNotices(entity,user.email,{now});
 assert.equal(result.deleted,2);assert.equal(result.protectedCount,2);
 assert.ok(rows.slice(0,2).every(n=>n.is_dismissed&&n.acknowledged_at&&!n.requires_acknowledgment));
 assert.ok(rows.slice(2).every(n=>!n.is_dismissed&&!n.acknowledged_at));
});
