import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lookupSummonsAuditIP,saveSummonsRecord} from '../src/lib/summonsSubmission.js';
test('summons can issue without a model, preserving structured legal fields as entered',async()=>{
 const data=Object.freeze({defendant_name_first:'Sample',defendant_name_last:'Person',defendant_address:'123 Test St.',violation_code:'TEST-001',violation_law_section:'TEST § 1',violation_charge_description:'Exact officer-entered wording.',offense_date:'2026-12-28',defendant_height_ft:'6',fine_110_201:'40'});
 let saved;
 await saveSummonsRecord({data,generateNumber:()=> 'TEST-SUMMONS',create:async p=>{saved=p;return {id:'mock'};},update:()=>assert.fail('new summons must create'),getIP:async()=>{throw new Error('network unavailable');}});
 for(const k of ['defendant_name_first','defendant_name_last','defendant_address','violation_code','violation_law_section','violation_charge_description','offense_date'])assert.equal(saved[k],data[k]);
 assert.equal(saved.defendant_height_ft,6);assert.equal(saved.fine_110_201,40);assert.equal(saved.officer_ip_address,'Unknown');assert.equal(saved.summons_number,'TEST-SUMMONS');
});
test('existing summons update retains number and never creates a new record',async()=>{
 let result;
 await saveSummonsRecord({data:{violation_charge_description:'Original wording'},editingSummons:{id:'mock-id',summons_number:'EXISTING'},generateNumber:()=>assert.fail('do not renumber'),create:()=>assert.fail('do not create'),update:async(id,p)=>{result={id,...p};},getIP:async()=> '192.0.2.1'});
 assert.equal(result.id,'mock-id');assert.equal(result.summons_number,'EXISTING');assert.equal(result.violation_charge_description,'Original wording');
});
test('unreachable or stalled IP lookup does not prevent issuance',async()=>{
 assert.equal(await lookupSummonsAuditIP(async()=>({ok:true,json:async()=>({ip:'192.0.2.1'})}),100),'192.0.2.1');
 assert.equal(await lookupSummonsAuditIP(async()=>{throw new Error('offline');},100),'Unknown');
 let signal;assert.equal(await lookupSummonsAuditIP((_url,options)=>{signal=options.signal;return new Promise(()=>{});},10),'Unknown');assert.equal(signal.aborted,true);
});
test('summons form keeps required controls and submits directly with authorized clock-in gate',()=>{
 const source=readFileSync('src/pages/Summons.jsx','utf8');
 assert.doesNotMatch(source,/RequiredAIReportReview|rewriteOnDevice|aiReviewed/);
 assert.match(source,/<form onSubmit=\{handleSubmit\}/);
 assert.match(source,/if \(!canSubmit \|\| createSummonsMutation.isPending\) return;/);
 assert.match(source,/const canSubmit = isAdmin \|\| !!activeEntry/);
 assert.match(source,/createSummonsMutation\.mutate\(formData\)/);
 assert.match(source,/base44\.entities\.Summons\.create\(payload\)/);
 assert.match(source,/updateLegalRecord\('summons', id, payload\)/);
 for(const field of ['defendant_name_last','defendant_name_first','jurisdiction','offense_date','violation_code']){
  assert.match(source,new RegExp('id="'+field+'"[\\s\\S]*?required[\\s\\S]*?/>'));
 }
});
