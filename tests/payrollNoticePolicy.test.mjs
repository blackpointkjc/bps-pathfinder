import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
const policyBuild=await build({entryPoints:['base44/shared/operationalNoticePolicy.ts'],bundle:true,write:false,format:'esm',platform:'neutral'});
const {commandDispatchNoticeRecipient}=await import('data:text/javascript;base64,'+Buffer.from(policyBuild.outputFiles[0].text).toString('base64'));
test('command alerts require explicit approved operational authority, not admin or CAD-view access',()=>{
 const officer={id:'o',email:'officer@example.test',portal_approved:true,role:'admin',rank:'Officer',additional_roles:['officer'],dispatch_role:false};
 assert.equal(commandDispatchNoticeRecipient(officer),false);
 assert.equal(commandDispatchNoticeRecipient({...officer,is_supervisor:true}),false);
 assert.equal(commandDispatchNoticeRecipient({...officer,additional_roles:['officer','cad_access']}),false);
 assert.equal(commandDispatchNoticeRecipient({...officer,additional_roles:['supervisor']}),true);
 assert.equal(commandDispatchNoticeRecipient({...officer,dispatch_role:true}),true);
 assert.equal(commandDispatchNoticeRecipient({...officer,dispatch_role:'none'}),false);
 assert.equal(commandDispatchNoticeRecipient({...officer,additional_roles:['supervisor'],disabled:true}),false);
 assert.equal(commandDispatchNoticeRecipient({...officer,additional_roles:['supervisor'],portal_approved:false}),false);
});
test('payroll scheduler does no work for already-generated periods and no-op finalized records send no notification',async()=>{
 const RealDate=Date;const fixed=RealDate.parse('2026-12-31T18:00:00Z');
 globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[fixed]));}static now(){return fixed;}};
 const user={id:'acct',email:'acct@example.test',role:'admin',portal_approved:true,additional_roles:['accounting'],hourly_rate:20};
 let periods=[{id:'old',start_date:'2026-11-29',end_date:'2026-12-12',period_name:'Old',status:'closed'},{id:'latest',start_date:'2026-12-13',end_date:'2026-12-26',period_name:'Latest',status:'closed'}];
 const payroll=[{id:'paid',officer_email:user.email,pay_period_start:'2026-12-13',pay_period_end:'2026-12-26',status:'paid',last_recalculated_at:'2026-12-27T14:00:00Z'}];
 const time=[{officer_email:user.email,clock_in:'2026-12-20T15:00:00Z',clock_out:'2026-12-20T17:00:00Z',updated_date:'2026-12-30T12:00:00Z'}];
 const notices=[],reads=[];
 let handler;
 const data={PayrollPeriod:periods,User:[user],PayrollEntry:payroll,PayrollConfig:[],PTOUsage:[],ExpenseReport:[],TimeEntry:time,Notification:notices};
 const entities=new Proxy({}, {get(_,name){return {list:async()=>{reads.push(name);return data[name]||[];},filter:async()=>[],update:async(id,patch)=>{const row=data[name].find(r=>r.id===id);Object.assign(row,patch);return row;},create:async patch=>{data[name].push(patch);return patch;}};}});
 globalThis.__payrollTestSdk={auth:{me:async()=>({id:'service',is_service:true})},entities,asServiceRole:{entities}};
 globalThis.Deno={serve:fn=>handler=fn};
 try{
  const result=await build({entryPoints:['base44/functions/generateScheduledPayroll/entry.ts'],bundle:true,write:false,format:'esm',platform:'neutral',plugins:[{name:'sdk',setup(b){b.onResolve({filter:/^npm:@base44\/sdk$/},()=>({path:'sdk',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const createClientFromRequest=()=>globalThis.__payrollTestSdk;',loader:'js'}));}}]});
  await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
  const invoke=async()=>{const res=await handler(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({scheduled:true})}));assert.equal(res.status,200);return res.json();};
  const first=await invoke();assert.equal(first.created,0);assert.equal(first.updated,0);assert.equal(first.adjustment_required,1);assert.equal(notices.length,0);assert.ok(periods[1].automatic_generation_completed_at);assert.equal(periods[0].automatic_generation_completed_at,undefined);assert.equal(payroll[0].status,'paid');
  reads.length=0;const second=await invoke();assert.equal(second.skipped,true);assert.deepEqual(reads,['PayrollPeriod']);assert.equal(notices.length,0);
 }finally{globalThis.Date=RealDate;}
});
test('one daily schedule, no browser payroll loop, command notices are informational while actual assignment remains mandatory',()=>{
 const schedule=JSON.parse(readFileSync('base44/workflows/Generate payroll after configured period end.jsonc','utf8'));assert.equal(schedule.trigger.config.cron_expression,'0 8 * * *');
 assert.doesNotMatch(readFileSync('src/components/system/OperationalReliabilityRunner.jsx','utf8'),/generateScheduledPayroll|runPayrollIfDue/);
 const geo=readFileSync('base44/functions/geofenceDispatchAssignment/entry.ts','utf8');
 assert.match(geo,/filter\(commandDispatchNoticeRecipient\)/);
 assert.match(geo,/title: `Automatic Dispatch · \$\{cadNumber\}`[\s\S]*?requires_acknowledgment: true/);
 assert.match(geo,/title: notificationTitle,[\s\S]*?requires_acknowledgment: false/);
 const monitor=readFileSync('base44/functions/monitorAutoDispatchAssignments/entry.ts','utf8');
 assert.match(monitor,/filter\(commandDispatchNoticeRecipient\)/);
 assert.match(monitor,/title,\n            message,[\s\S]*?requires_acknowledgment: false/);
});
