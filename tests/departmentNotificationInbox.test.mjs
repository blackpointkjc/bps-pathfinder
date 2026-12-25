import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recentDepartmentNotices,historicalDepartmentNotices,countDepartmentUnread,applyDepartmentNoticeChange,departmentNotificationKey,DEPARTMENT_NOTICE_RECENT_MS,departmentNoticeCutoff,recentDepartmentNoticeQuery,historyDepartmentNoticeQuery,loadRecentDepartmentNotices} from '../src/lib/departmentNotificationInbox.js';
const email='officer@example.test';
const now=Date.parse('2026-12-24T22:00:00Z');
const aged=ms=>new Date(now-ms).toISOString();
const notice=(id,is_read,extra={})=>({id:String(id),recipient_email:email,is_read,created_date:aged(1000),...extra});

test('a panel with one new item never displays 99+ because of unread records in older history',()=>{
 const rows=[notice('new',false),...Array.from({length:49},(_,i)=>notice('read-'+i,true)),...Array.from({length:200},(_,i)=>notice('old-'+i,false,{created_date:aged(DEPARTMENT_NOTICE_RECENT_MS+i)}))];
 const recent=recentDepartmentNotices(rows,email,now);
 assert.equal(recent.length,50);
 assert.equal(countDepartmentUnread(recent),1);
 assert.equal(countDepartmentUnread(historicalDepartmentNotices(rows,email,now)),200);
 const confirmed=applyDepartmentNoticeChange(rows,['new']);
 assert.equal(countDepartmentUnread(recentDepartmentNotices(confirmed,email,now)),0);
 assert.equal(countDepartmentUnread(historicalDepartmentNotices(confirmed,email,now)),200);
 assert.equal(rows[0].is_read,false);
});
test('seven Eastern calendar days: Dec 18 belongs to History on Dec 25 even before 1:21 PM',()=>{
 const current=Date.parse('2026-12-25T16:18:00Z');
 const boundary=Date.parse(departmentNoticeCutoff(current));
 assert.equal(new Date(boundary).toISOString(),'2026-12-19T05:00:00.000Z');
 const rows=[notice('recent',false,{created_date:new Date(boundary).toISOString()}),notice('dec18',false,{created_date:'2026-12-18T18:21:00Z'}),notice('last-second',false,{created_date:new Date(boundary-1).toISOString(),requires_acknowledgment:true}),notice('future',false,{created_date:new Date(current+1).toISOString()}),notice('invalid',false,{created_date:'not-a-date'})];
 assert.deepEqual(recentDepartmentNotices(rows,email,current).map(r=>r.id),['recent']);
 assert.deepEqual(historicalDepartmentNotices(rows,email,current).map(r=>r.id),['dec18','last-second']);
 assert.equal(historicalDepartmentNotices(rows,email,current)[1].requires_acknowledgment,true);
 const nextMidnight=Date.parse('2026-12-26T05:00:00Z');
 assert.deepEqual(recentDepartmentNotices(rows.slice(0,3),email,nextMidnight),[]);
 assert.deepEqual(historicalDepartmentNotices(rows.slice(0,3),email,nextMidnight).map(r=>r.id),['recent','dec18','last-second']);
 assert.deepEqual(recentDepartmentNoticeQuery(email,current),{recipient_email:email,is_dismissed:{$ne:true},created_date:{$gte:departmentNoticeCutoff(current),$lte:new Date(current).toISOString()}});
 assert.deepEqual(historyDepartmentNoticeQuery(email,current),{recipient_email:email,is_dismissed:{$ne:true},created_date:{$lt:departmentNoticeCutoff(current)}});
});
test('calendar cutoff uses Eastern midnight across both daylight-saving transitions',()=>{
 assert.equal(departmentNoticeCutoff(Date.parse('2027-03-20T16:00:00Z')),'2027-03-14T05:00:00.000Z');
 assert.equal(departmentNoticeCutoff(Date.parse('2027-11-13T16:00:00Z')),'2027-11-07T04:00:00.000Z');
});
test('only due, unique notifications addressed to the active user contribute to new count',()=>{
 const rows=[notice('a',false),notice('a',false),notice('b',false,{recipient_email:'other@example.test'}),notice('future',false,{scheduled_send_date:'2026-12-25'}),notice('invalid',false,{scheduled_send_date:'not-a-date'}),notice('read',true),notice('due',false,{scheduled_send_date:'2026-12-24'})];
 const recent=recentDepartmentNotices(rows,' OFFICER@EXAMPLE.TEST ',now);
 assert.deepEqual(recent.map(row=>row.id),['a','read','due']);
 assert.equal(countDepartmentUnread(recent),2);
 assert.equal(countDepartmentUnread(applyDepartmentNoticeChange(recent,['a'],{deleted:true})),1);
 assert.notDeepEqual(departmentNotificationKey('one',email),departmentNotificationKey('two',email));
});
test('more than 50 recent notifications are all reachable and counted across API pages',async()=>{
 const records=Array.from({length:235},(_,i)=>notice(i,false,{created_date:aged(i+1)}));
 const calls=[];
 const entity={filter:async(query,options)=>{
  calls.push({query,options});
  return options.cursor?{items:records.slice(200),has_more:false,next_cursor:null}:{items:records.slice(0,200),has_more:true,next_cursor:'page-2'};
 }};
 const loaded=await loadRecentDepartmentNotices(entity,email,now);
 assert.equal(loaded.length,235);
 assert.equal(countDepartmentUnread(recentDepartmentNotices(loaded,email,now)),235);
 assert.equal(calls.length,2);
 assert.deepEqual(calls[0].query,recentDepartmentNoticeQuery(email,now));
 assert.deepEqual(calls[1].query,calls[0].query);
 assert.equal(calls[1].options.cursor,'page-2');
});
test('a scheduled record can become visible when its due time arrives without refetching',async()=>{
 const scheduled=notice('scheduled',false,{scheduled_send_date:new Date(now+60000).toISOString()});
 const loaded=await loadRecentDepartmentNotices({filter:async()=>({items:[scheduled],has_more:false})},email,now);
 assert.equal(recentDepartmentNotices(loaded,email,now).length,0);
 assert.equal(recentDepartmentNotices(loaded,email,now+60000).length,1);
});
test('the bell and panel use one always-shared query result with history separate',()=>{
 const panel=readFileSync('src/components/NotificationCenter.jsx','utf8'),layout=readFileSync('src/Layout.jsx','utf8'),hook=readFileSync('src/hooks/useDepartmentNotificationInbox.js','utf8');
 assert.match(panel,/const unreadCount=inbox\.unreadCount/);
 assert.match(panel,/\{unreadCount\} new/);
 assert.ok(panel.includes('historyPage>0?historicalDepartmentNotices('));
 assert.ok(panel.includes('historyDepartmentNoticeQuery(inbox.email,inbox.now)'));
 assert.ok(panel.includes('(historyPage-1)*DEPARTMENT_NOTICE_PAGE_SIZE'));
 assert.ok(panel.includes('inbox.recent.slice(0,recentLimit)'));
 assert.ok(!panel.includes('unreadTotal'));
 assert.ok(!panel.includes("99+"));
 assert.match(layout,/useDepartmentNotificationInbox\(user\)/);
 assert.match(layout,/inbox=\{notificationInbox\}/);
 assert.ok(!layout.includes('Notification.filter({recipient_email:email,is_read:false}'));
 assert.ok(hook.includes('loadRecentDepartmentNotices(base44.entities.Notification,email,nowRef.current)'));
 assert.ok(hook.includes('setInterval(advanceClock,60000)'));
});
