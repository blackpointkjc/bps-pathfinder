import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {planPreviousWeekCopy,scheduleCopyWindow} from '../src/lib/scheduleCopy.js';
const hiers={email:'hiers@example.test',work_email:'alias@example.test',rank:'Colonel',portal_approved:true};
const sherrill={email:'sherrill@example.test',rank:'Lt Colonel',portal_approved:true};
const people=[hiers,sherrill];
const shift=(id,shift_date,start_time,end_time,extra={})=>({id,shift_date,start_time,end_time,location:'Oliver Crossing',officer_email:hiers.email,...extra});
const parent=shift('p','2027-01-02','22:00','02:00',{location:'Creighton',attendance_status:'late',partner_officer_email:sherrill.email});
const child=shift('c','2027-01-03','02:00','06:00',{linked_shift_id:'p'});
const regular=shift('r','2026-12-29','08:00','12:00',{officer_email:hiers.work_email,site_details:'Post A',special_instructions:'Patrol',is_split_shift:true});
const other=shift('s','2026-12-29','08:00','12:00',{officer_email:sherrill.email});
const prev=shift('previous','2026-12-26','22:00','02:00');
const archived=shift('archive','2026-12-31','03:00','07:00',{archived:true});
const open=shift('open','2026-12-31','07:00','11:00',{officer_email:'OPEN',is_open:true});
const rows=[parent,child,regular,other,prev,archived,open];
test('copy a single officer across all sites, with exact dates and no unrelated shifts or attendance history',()=>{
 const plan=planPreviousWeekCopy(rows,'2027-01-03',[hiers.email],people);
 assert.equal(plan.sourceCount,3);
 assert.deepEqual(plan.toCreate.map(r=>[r._copy_source_id,r.shift_date,r.location]),[['r','2027-01-05','Oliver Crossing'],['p','2027-01-09','Creighton'],['c','2027-01-10','Oliver Crossing']]);
 assert.ok(plan.toCreate.every(r=>r.officer_email===hiers.email));
 const [r,p,c]=plan.toCreate;
 assert.equal(r.is_split_shift,false); assert.equal(p.is_split_shift,true); assert.equal(c.is_split_shift,false);
 assert.equal(r.site_details,'Post A'); assert.equal(r.special_instructions,'Patrol');
 assert.equal(p.attendance_status,undefined);assert.equal(p.partner_officer_email,undefined);
 assert.equal(p._copy_link_source_id,'c');assert.equal(c._copy_link_source_id,'p');
});
test('existing exact matches are skipped and cross-midnight overlaps are blocked',()=>{
 const existing=shift('existing','2027-01-05','08:00','12:00');
 const conflict=shift('overlap','2027-01-10','00:00','03:00');
 const plan=planPreviousWeekCopy([...rows,existing,conflict],'2027-01-03',[hiers.email],people);
 assert.equal(plan.duplicates.length,1);assert.equal(plan.conflicts.length,2);assert.equal(plan.toCreate.length,0);
 assert.doesNotThrow(()=>scheduleCopyWindow('2027-01-03'));
 assert.throws(()=>scheduleCopyWindow('2027-02-30'));
});
test('open shifts are opt-in and disabled users cannot be copied',()=>{
 const p=planPreviousWeekCopy(rows,'2027-01-03',[hiers.email],[{...hiers,disabled:true},sherrill],{includeOpen:true});
 assert.deepEqual(p.toCreate.map(r=>r.officer_email),['OPEN']);
});
test('copy control is accessible from the main board and each officer, and rereads before creating',()=>{
 const board=readFileSync('src/components/admin/ScheduleBoard.jsx','utf8');
 assert.match(board,/Copy officer schedule/);assert.match(board,/Copy last week for/);
 assert.match(board,/await readScheduleCopyRows\(copyTargetStart\)/);
 assert.match(board,/await bulkCreateShiftsMutation\.mutateAsync\(verified\.toCreate\)/);
 assert.match(board,/shift_date:\{\$gte:window\.readStart,\$lte:window\.readEnd\}/);
});
