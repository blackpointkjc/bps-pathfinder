import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dismissInboxBatch} from '../base44/functions/manageDepartmentInbox/inboxActions.ts';
import {dismissDepartmentInbox,recentDepartmentNotices,historicalDepartmentNotices} from '../src/lib/departmentNotificationInbox.js';
const email='recipient@example.test',now=Date.parse('2026-12-25T16:18:00Z');
const notice=(id,more={})=>({id:String(id),recipient_email:email,created_date:'2026-12-24T20:00:00Z',is_read:false,...more});
function matches(row,q){
 return Object.entries(q).every(([key,value])=>{
  if(key==='$and')return value.every(query=>matches(row,query));
  if(key==='$or')return value.some(query=>matches(row,query));
  if(value&&typeof value==='object')return Object.entries(value).every(([op,target])=>op==='$ne'?row[key]!==target:op==='$lte'?row[key]!=null&&row[key]<=target:op==='$exists'?(row[key]!==undefined)===target:op==='$in'?target.includes(row[key]):op==='$nin'?!target.includes(row[key]):false);
  return row[key]===value;
 });
}
const db=(initial,{noOp=false,fail=false}={})=>{
 const rows=initial.map(row=>({...row})),calls=[];
 return {rows,calls,entity:{
  filter:async(q,sort,limit,skip=0)=>{calls.push(['read',limit]);if(q.$and?.some(part=>part.$or))return [];return rows.filter(row=>matches(row,q)).slice(skip,skip+limit).map(row=>({...row}));},
  updateMany:async(q,operation)=>{calls.push(['bulk']);if(fail)throw Object.assign(Error('rate limited'),{status:429});const selected=noOp?[]:rows.filter(row=>matches(row,q));selected.forEach(row=>Object.assign(row,operation.$set));return {success:true,updated:selected.length,has_more:false};},
  update:async(id,patch)=>{calls.push(['single',id]);Object.assign(rows.find(row=>row.id===id),patch);}
 }};
};
test('server clears the first bounded batch without scanning the entire history; client receives progressive verified IDs',async()=>{
 const initial=[...Array.from({length:425},(_,i)=>notice(i,{created_date:i<200?'2026-12-01T12:00:00Z':'2026-12-24T20:00:00Z'})),notice('required',{requires_acknowledgment:true}),notice('foreign',{recipient_email:'other@example.test'}),notice('future',{scheduled_send_date:'2026-12-26'}),notice('dismissed',{is_dismissed:true,is_read:true,dismissed_at:'2026-12-24T21:00:00Z'})];
 const {entity,rows,calls}=db(initial);const batches=[];
 const result=await dismissDepartmentInbox(payload=>dismissInboxBatch(entity,email,payload,now),{onBatch:(ids,total)=>batches.push([ids.length,total]),clock:()=>now});
 assert.deepEqual(batches,[[200,200],[200,400],[25,425]]);
 assert.deepEqual(calls.slice(0,3),[['read',201],['bulk'],['read',200]]);
 assert.equal(result.deleted,425);assert.equal(result.remaining,false);
 assert.deepEqual(recentDepartmentNotices(rows,email,now).map(r=>r.id),['required']);
 assert.equal(historicalDepartmentNotices(rows,email,now).length,0);
 for(const id of ['required','foreign','future'])assert.notEqual(rows.find(row=>row.id===id).is_dismissed,true);
});
test('single scoped delete rejects a foreign or unacknowledged notification; retries are idempotent',async()=>{
 const {entity}=db([notice('own'),notice('foreign',{recipient_email:'other@example.test'}),notice('required',{requires_acknowledgment:true}),notice('future',{scheduled_send_date:'2026-12-26'})]);
 for(const id of ['foreign','required','future'])assert.equal((await dismissInboxBatch(entity,email,{action:'dismiss_one',notification_id:id},now)).success,false);
 const own={action:'dismiss_one',notification_id:'own'};
 assert.deepEqual((await dismissInboxBatch(entity,email,own,now)).confirmed,['own']);
 assert.deepEqual((await dismissInboxBatch(entity,email,own,now)).confirmed,['own']);
});
test('zero-change bulk calls fall back to verified per-record writes, and rate limit ends the run without claiming changes',async()=>{
 const {entity,rows}=db(Array.from({length:51},(_,i)=>notice(i)),{noOp:true});
 let progress=[];
 const result=await dismissDepartmentInbox(payload=>dismissInboxBatch(entity,email,payload,now),{onBatch:(ids,total)=>progress.push(total),clock:()=>now});
 assert.equal(result.deleted,51);assert.deepEqual(progress,[20,40,51]);assert.ok(rows.every(row=>row.is_dismissed));
 const limited=db([notice('a')],{fail:true});
 const failed=await dismissDepartmentInbox(payload=>dismissInboxBatch(limited.entity,email,payload,now),{clock:()=>now});
 assert.equal(failed.deleted,0);assert.equal(failed.remaining,true);assert.ok(!limited.rows[0].is_dismissed);
});
test('server action uses authenticated email, user scoped SDK, and existing portal session checks',()=>{
 const entry=readFileSync('base44/functions/manageDepartmentInbox/entry.ts','utf8');
 assert.ok(entry.includes('base44.auth.me()'));assert.ok(entry.includes('sessionCurrent(req,base44,user)'));
 assert.ok(entry.includes('dismissInboxBatch(base44.entities.Notification,lower(user.email),input)'));
 const panel=readFileSync('src/components/NotificationCenter.jsx','utf8');
 assert.ok(panel.includes("base44.functions.invoke('manageDepartmentInbox',payload)"));
 assert.ok(panel.includes('onBatch:(ids,total)=>'));assert.ok(!panel.includes('Checking all notification history'));
 assert.ok(!panel.includes('toast.'));
 const css=readFileSync('src/components/notification-inbox.css','utf8');
 assert.ok(css.includes('var(--radix-popover-content-available-height'));assert.ok(css.includes('.pf-notice-list{flex:1 1 auto;min-height:0;'));
});

test('a full page of protected notices cannot block older deletable notices',async()=>{
 const {entity,rows}=db([...Array.from({length:240},(_,i)=>notice('protected-'+i,{requires_acknowledgment:true})),notice('old',{created_date:'2026-11-01T00:00:00Z'}),notice('future',{scheduled_send_date:'2026-12-26'})]);
 const result=await dismissDepartmentInbox(payload=>dismissInboxBatch(entity,email,payload,now),{clock:()=>now});
 assert.deepEqual(result.confirmed,['old']);
 assert.equal(result.remaining,false);
 assert.equal(rows.filter(row=>row.is_dismissed).length,1);
});

test('automatic property dispatch receipts can be acknowledged by explicit delete, but other required receipts cannot',async()=>{
 const {entity,rows}=db([notice('no-unit',{type:'system_issue',source_name:'Automatic Property Dispatch',requires_acknowledgment:true}),notice('assigned',{type:'call_assignment',source_name:'Automatic Property Dispatch',requires_acknowledgment:true}),notice('welfare',{type:'call_assignment',source_name:'CAD Welfare Monitor',requires_acknowledgment:true}),notice('schedule',{type:'shift_posted',requires_acknowledgment:true})]);
 const single=await dismissInboxBatch(entity,email,{action:'dismiss_one',notification_id:'no-unit'},now);
 assert.deepEqual(single.confirmed,['no-unit']);
 const bulk=await dismissDepartmentInbox(payload=>dismissInboxBatch(entity,email,payload,now),{clock:()=>now});
 assert.deepEqual(bulk.confirmed,['assigned']);
 for(const id of ['no-unit','assigned']){const row=rows.find(r=>r.id===id);assert.ok(row.is_dismissed&&row.acknowledged_at);assert.equal(row.requires_acknowledgment,false);}
 for(const id of ['welfare','schedule']){const row=rows.find(r=>r.id===id);assert.ok(!row.is_dismissed&&!row.acknowledged_at);}
});
