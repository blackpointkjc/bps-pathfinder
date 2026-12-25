import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recentDepartmentNotices,visibleDepartmentNotices,countDepartmentUnread,applyDepartmentNoticeChange,departmentNotificationKey,DEPARTMENT_NOTICE_PAGE_SIZE} from '../src/lib/departmentNotificationInbox.js';
const email='officer@example.test';
const now=Date.parse('2026-12-24T22:00:00Z');
const notice=(id,is_read,extra={})=>({id:String(id),recipient_email:email,is_read,...extra});

test('a panel with one new item never displays 99+ because of unread records in older history',()=>{
 const rows=[notice('new',false),...Array.from({length:49},(_,i)=>notice('read-'+i,true)),...Array.from({length:200},(_,i)=>notice('old-'+i,false))];
 const recent=recentDepartmentNotices(rows,email,now);
 assert.equal(recent.length,50);
 assert.equal(countDepartmentUnread(recent),1);
 assert.equal(countDepartmentUnread(visibleDepartmentNotices(rows.slice(DEPARTMENT_NOTICE_PAGE_SIZE),email,now)),200);
 const confirmed=applyDepartmentNoticeChange(rows,['new']);
 assert.equal(countDepartmentUnread(recentDepartmentNotices(confirmed,email,now)),0);
 assert.equal(countDepartmentUnread(visibleDepartmentNotices(confirmed.slice(DEPARTMENT_NOTICE_PAGE_SIZE),email,now)),200);
 assert.equal(rows[0].is_read,false);
});
test('only due, unique notifications addressed to the active user contribute to new count',()=>{
 const rows=[notice('a',false),notice('a',false),notice('b',false,{recipient_email:'other@example.test'}),notice('future',false,{scheduled_send_date:'2026-12-25'}),notice('invalid',false,{scheduled_send_date:'not-a-date'}),notice('read',true),notice('due',false,{scheduled_send_date:'2026-12-24'})];
 const recent=recentDepartmentNotices(rows,' OFFICER@EXAMPLE.TEST ',now);
 assert.deepEqual(recent.map(row=>row.id),['a','read','due']);
 assert.equal(countDepartmentUnread(recent),2);
 assert.equal(countDepartmentUnread(applyDepartmentNoticeChange(recent,['a'],{deleted:true})),1);
 assert.notDeepEqual(departmentNotificationKey('one',email),departmentNotificationKey('two',email));
});
test('the bell and panel use one always-shared query result with history separate',()=>{
 const panel=readFileSync('src/components/NotificationCenter.jsx','utf8'),layout=readFileSync('src/Layout.jsx','utf8'),hook=readFileSync('src/hooks/useDepartmentNotificationInbox.js','utf8');
 assert.match(panel,/const unreadCount=inbox\.unreadCount/);
 assert.match(panel,/\{unreadCount\} new/);
 assert.match(panel,/historyPage>0\?visibleDepartmentNotices\(history\.data,inbox\.email\):inbox\.recent/);
 assert.ok(!panel.includes('unreadTotal'));
 assert.ok(!panel.includes("99+"));
 assert.match(layout,/useDepartmentNotificationInbox\(user\)/);
 assert.match(layout,/inbox=\{notificationInbox\}/);
 assert.ok(!layout.includes('Notification.filter({recipient_email:email,is_read:false}'));
 assert.match(hook,/Notification\.filter\(\{recipient_email:email\},'-created_date',DEPARTMENT_NOTICE_PAGE_SIZE\)/);
});
