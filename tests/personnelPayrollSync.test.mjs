import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {groupPayrollPeriods,payrollPeriodStatus,payrollToday} from '../src/lib/payrollPeriodArchive.js';
import {autoReportingSelection,reportingRepairPlan,reportingFields,eligibleReportingSupervisors,syncPersonnelReporting} from '../base44/functions/updateUser/autoReporting.ts';
const p=(id,rank,unit,extra={})=>({id,rank,unit_number:unit,last_name:id,email:id+'@example.test',additional_roles:['officer'],role:'user',division:'Virginia',platoon:'A',...extra});
test('closed payroll periods automatically archive on the Eastern calendar, newest first, including stale current flags',()=>{
 const today=payrollToday(new Date('2026-12-26T02:00:00Z'));assert.equal(today,'2026-12-25');
 const periods=[{id:'old',status:'current',start_date:'2026-11-01',end_date:'2026-11-14'},{id:'closed',status:'closed',start_date:'2026-12-01',end_date:'2026-12-15'},{id:'current',status:'upcoming',start_date:'2026-12-16',end_date:'2026-12-29'},{id:'future',status:'current',start_date:'2026-12-30',end_date:'2027-01-12'}];
 const groups=groupPayrollPeriods(periods,today);assert.deepEqual(groups.archive.map(p=>p.id),['closed','old']);assert.deepEqual(groups.active.map(p=>p.id),['current','future']);assert.equal(payrollPeriodStatus(periods[2],today),'current');assert.equal(payrollPeriodStatus(periods[3],today),'upcoming');
});
test('Cook retains approved company commander and Robinson reports to Cook after promotion; next level follows actual chain',async()=>{
 const colonel=p('Hiers','Colonel','101',{platoon:'Command'}),jones=p('Jones','Lt Colonel','103',{platoon:'Command',supervisor_id:colonel.id}),cook=p('Cook','Captain','350',{supervisor_id:jones.id}),robinson=p('Robinson','Lieutenant','401',{supervisor_id:cook.id,next_level_supervisor_id:''}),officer=p('Field','Officer','650',{supervisor_id:robinson.id,supervisor_name:'First Sergeant Robinson'}),other=p('Other','Captain','351',{division:'Maryland'}),inactive=p('Inactive','Major','200',{employment_status:'suspended',platoon:'Command'});
 const rows=[colonel,jones,cook,robinson,officer,other,inactive];
 assert.equal(autoReportingSelection(cook,rows).supervisor.id,jones.id);
 assert.equal(autoReportingSelection(robinson,rows).next.id,jones.id);
 assert.deepEqual(eligibleReportingSupervisors(officer,rows).map(p=>p.id),[robinson.id]);
 const changes=reportingRepairPlan(rows).changes;
 const patch=changes.find(p=>p.id===robinson.id).patch;
 assert.equal(patch.supervisor_id,cook.id);assert.equal(patch.next_level_supervisor_id,jones.id);
 assert.equal(changes.find(p=>p.id===officer.id).patch.supervisor_name,'Lieutenant Robinson · Unit 401');
 const updates=[];await syncPersonnelReporting({User:{list:async()=>rows,update:async(id,patch)=>updates.push({id,patch})}},{...cook,rank:'Lieutenant'},cook);
 assert.ok(updates.some(x=>x.id===robinson.id&&x.patch.next_level_supervisor_id===jones.id));
 const source=readFileSync('base44/functions/updateUser/autoReporting.ts','utf8');
 for(const bundle of ['managePromotions','applyScheduledPromotions','reconcilePlatoonReporting'])assert.equal(readFileSync('base44/functions/'+bundle+'/autoReporting.ts','utf8'),source);
 assert.ok(readFileSync('src/utils/automaticReporting.js','utf8').startsWith(source));
});
