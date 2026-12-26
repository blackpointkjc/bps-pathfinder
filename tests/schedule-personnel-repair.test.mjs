import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publishedOfficerShifts,linkedShiftPeers} from '../src/lib/scheduleLinks.js';
import {canBeAssignedSupervisor,compareSupervisorRank,supervisoryRankIndex} from '../src/lib/supervisorAssignmentPolicy.js';
import {validateBatch} from '../base44/functions/manageDutySupervisorSchedule/batchPolicy.ts';
const read=path=>readFileSync(path,'utf8');
const email='management@example.test';
const parent={id:'parent',shift_date:'2027-01-02',start_time:'22:01',end_time:'02:00',officer_email:email};
const child={id:'child',shift_date:'2027-01-03',start_time:'02:00',end_time:'06:00',officer_email:email,linked_shift_id:'parent'};
const published={week_start_date:'2026-12-27',week_end_date:'2027-01-02',is_ready:true};
const draft={week_start_date:'2027-01-03',week_end_date:'2027-01-09',is_ready:false};
const ids=rows=>rows.map(r=>r.id);
test('a published overnight shift carries its explicitly linked morning assignment over a week boundary without publishing other drafts',()=>{
 const unrelated={...child,id:'unrelated',linked_shift_id:'',start_time:'10:00',end_time:'14:00'};
 const otherOfficer={...child,id:'other',officer_email:'someone@example.test'};
 const result=publishedOfficerShifts([parent,child,unrelated,otherOfficer],[published],[email]);
 assert.deepEqual(ids(result),['parent','child']);
 assert.equal(linkedShiftPeers(result).get('parent')[0].id,'child');
 assert.deepEqual(ids(publishedOfficerShifts([parent,child],[published,draft],[email])),['parent','child']);
 assert.deepEqual(ids(publishedOfficerShifts([{...parent,linked_shift_id:'child'},{...child,linked_shift_id:''}],[published],[email])),['parent','child']);
 assert.deepEqual(ids(publishedOfficerShifts([parent,{...child,start_time:'05:00'}],[published],[email])),['parent']);
 assert.deepEqual(ids(publishedOfficerShifts([parent,{...child,archived:true}],[published],[email])),['parent']);
});
test('explicit publication holds are not bypassed by links',()=>{
 assert.deepEqual(ids(publishedOfficerShifts([parent,child],[published,{...draft,unpublished_officer_emails:[email]}],[email])),['parent']);
 assert.deepEqual(ids(publishedOfficerShifts([parent,child],[{...published,unpublished_officer_emails:[email]}],[email])),[]);
 assert.deepEqual(ids(publishedOfficerShifts([parent,child],[published],['other@example.test'])),[]);
});
const person=(rank,extra={})=>({id:rank,email:rank+'@example.test',rank,role:'user',additional_roles:['officer'],...extra});
test('assignment eligibility is rank based, not system tool roles; rank selection starts at corporal',()=>{
 for (const rank of ['Officer','Senior officer','Unarmed Officer','Support Staff','Human Resources'])assert.equal(canBeAssignedSupervisor(person(rank,{role:'admin',is_supervisor:true,additional_roles:['officer','supervisor','full_access']})),false,rank);
 const eligible=['Colonel','Major','First Sergeant','Lt. Colonel','Captain','Lieutenant','Sergeant','Corporal'].map(rank=>person(rank));
 assert.ok(eligible.every(canBeAssignedSupervisor));
 assert.deepEqual(eligible.sort(compareSupervisorRank).map(p=>p.rank),['Corporal','Sergeant','First Sergeant','Lieutenant','Captain','Major','Lt. Colonel','Colonel']);
 assert.equal(supervisoryRankIndex('Cpl.'),0);
 assert.equal(canBeAssignedSupervisor(person('Corporal',{disabled:true})),false);
 assert.equal(canBeAssignedSupervisor(person('Corporal',{additional_roles:['client']})),false);
 for(const bundle of ['manageLocations','manageDutySupervisorSchedule'])assert.equal(read('base44/functions/'+bundle+'/supervisorAssignmentPolicy.ts'),read('src/lib/supervisorAssignmentPolicy.js'));
});
test('server rejects the officer with stale supervisor permission in batch and permits corporal',()=>{
 const william=person('Officer',{role:'admin',is_supervisor:true});
 const corporal=person('Corporal');
 const row={assignment_date:'2027-01-02',start_time:'18:00',end_time:'20:00',location:'ALL'};
 assert.equal(validateBatch([{...row,supervisor_email:william.email}],[william],[]).planned.length,0);
 assert.match(validateBatch([{...row,supervisor_email:william.email}],[william],[]).errors[0],/Corporal or higher/);
 assert.equal(validateBatch([{...row,supervisor_email:corporal.email}],[corporal],[]).planned.length,1);
});
test('timeline can expand and collapse and owner role controls are protected without disabling profile edits',()=>{
 const board=read('src/components/admin/ScheduleBoard.jsx');
 assert.match(board,/aria-expanded=\{timelineExpanded\}/);
 assert.match(board,/timelineExpanded && <CardContent id="schedule-timeline-content"/);
 const profile=read('src/pages/ManageCompanyEmployees.jsx');
 assert.match(profile,/JSON.stringify\(value\)!==JSON.stringify\(initialEditForm\[key\]\)/);
 assert.match(profile,/if \(userData.role !== undefined\) payloadToSave.role/);
 assert.match(profile,/detail\?\.error \|\| detail\?\.details/);
});
