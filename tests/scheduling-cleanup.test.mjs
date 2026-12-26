import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {isOvernightShift, linkedShiftPeers} from '../src/lib/scheduleLinks.js';
import {canAccessPage, allowedCenters} from '../src/lib/workspaceAccess.js';
import {operationsModules} from '../src/lib/operationsWorkspace.js';
const read=path=>readFileSync(path,'utf8');

test('overnight and stale legacy flags do not make ordinary shifts into linked split assignments',()=>{
 const shifts=[
  {id:'night',officer_email:'officer@test.example',shift_date:'2026-12-27',start_time:'20:00',end_time:'03:00',is_split_shift:true},
  {id:'day',officer_email:'officer@test.example',shift_date:'2026-12-28',start_time:'09:00',end_time:'14:00',is_split_shift:true},
  {id:'late',officer_email:'officer@test.example',shift_date:'2026-12-28',start_time:'20:00',end_time:'03:00',is_split_shift:false}
 ];
 assert.deepEqual(shifts.map(isOvernightShift),[true,false,true]);
 assert.equal(linkedShiftPeers(shifts).size,0);
 assert.equal(linkedShiftPeers([shifts[0],{...shifts[1],linked_shift_id:'night'},shifts[2]]).size,2);
 const board=read('src/components/admin/ScheduleBoard.jsx');
 assert.doesNotMatch(board,/\b(?:schedule|s|a|b)\.is_split_shift/);
 assert.match(board,/if \(linkedPeers\.has\(String\(schedule\.id\)\)\) \{/);
 assert.doesNotMatch(board,/Split Shifts \(Overnight\)/);
 assert.match(read('src/pages/Schedule.jsx'),/const isSplitShift = related.length > 0;/);
});

test('retired AI generator is not accessible, old bookmark returns to authorized manual scheduler',()=>{
 const admin={role:'admin'};
 assert.equal(canAccessPage(admin,'AdminAIScheduling'),false);
 assert.ok(canAccessPage(admin,'AdminScheduling'));
 assert.ok(!operationsModules(admin).flatMap(m=>m.tools).some(t=>t.page==='AdminAIScheduling'));
 assert.equal(existsSync('src/pages/AdminAIScheduling.jsx'),false);
 assert.equal(existsSync('src/components/scheduling/AISchedulingAssistant.jsx'),false);
 assert.doesNotMatch(read('src/components/admin/workspaces/SchedulingWorkspace.jsx'),/AdminAIScheduling|assistant:/);
 assert.match(read('src/App.jsx'),/path="\/AdminAIScheduling".*canAccessPage\(user,'AdminScheduling'\)/);
});

test('only client workspace excludes the staff operations dashboard',()=>{
 const client={role:'admin',user_type:'client'};
 assert.deepEqual(allowedCenters(client),['client']);
 for(const user of [{role:'admin'},{role:'user',additional_roles:['officer']},{role:'user',additional_roles:['hr']},{role:'user',additional_roles:['trainer']}])assert.ok(!allowedCenters(user).includes('client'));
 assert.match(read('src/components/workspace/WorkspaceActionDashboard.jsx'),/if\(centers\.includes\('client'\)\)return null;/);
 assert.ok(canAccessPage(client,'ClientDashboard'));
});

test('announcement close removes banner and stores local read before network receipt resolves',async()=>{
 const source=read('src/components/GlobalMessageBanner.jsx');
 const start=source.indexOf('  const dismiss = async id => {');
 const end=source.indexOf('\n  };',start)+5;
 const code=source.slice(start,end).replace('const dismiss = ','');
 let banners=[{id:'Announcement:1',kind:'announcement',recordId:'1'},{id:'keep',kind:'announcement',recordId:'2'}];
 let release, receiptCount=0, refreshCount=0;
 const readIds=[];
 const base44={entities:{AnnouncementReceipt:{filter:()=>new Promise(resolve=>{release=resolve;}),create:async()=>{receiptCount++;}}}};
 const dismiss=Function('banners','timers','setBanners','user','markAnnouncementsReadLocally','window','CustomEvent','base44','normalized','return '+code)(banners,{current:new Map()},fn=>{banners=fn(banners);},{email:'officer@test.example'},(email,ids)=>readIds.push(...ids),{clearTimeout(){},dispatchEvent(){refreshCount++;}},class{constructor(type){this.type=type}},base44,String);
 const saving=dismiss('Announcement:1');
 assert.deepEqual(banners.map(b=>b.id),['keep']);
 assert.deepEqual(readIds,['1']);
 assert.ok(refreshCount>0);
 release([]);
 await saving;
 assert.equal(receiptCount,1);
 assert.match(source,/source\.kind === 'announcement' && getLocalReadAnnouncementIds\(user\.email\)\.has\(String\(record\.id\)\)/);
 assert.match(source,/<button[\s\S]*?onClick=\{event => \{ event\.preventDefault\(\); event\.stopPropagation\(\); void dismiss\(banner\.id\); \}\}[\s\S]*?aria-label="Dismiss alert"/);
 assert.doesNotMatch(source,/<motion\.button/);
});
