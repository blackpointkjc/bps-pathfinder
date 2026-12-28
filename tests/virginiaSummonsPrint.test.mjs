import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildVirginiaSummonsHtml} from '../src/utils/virginiaSummonsPrint.js';
import {saveSummonsRecord} from '../src/lib/summonsSubmission.js';

const data={case_number:'CASE-123',summons_number:'INTERNAL-999',court_name:'Example court',court_address:'123 Example Street',court_type:'traffic',hearing_date:'2026-12-28',hearing_time:'14:05',defendant_name_first:'First',defendant_name_middle:'Middle',defendant_name_last:'Last',defendant_license_no:'DL-123',defendant_license_state:'VA',vehicle_plate:'PLATE-789',vehicle_plate_state:'NC',vehicle_registration_year:'2027',vehicle_type:'Sedan',violation_jurisdiction:'state',state_code_section:'46.2-1000',local_code_section:'LOCAL-2',violation_charge_description:'Test <charge>',hazmat_status:'yes',fatality_status:'no',mailing_address_same_above:false,mailing_address_po_box:'PO Box 31',mailing_city_town:'Test City',offense_date:'2026-12-28',offense_time:'17:34',offense_time_period:'AM',officer_name:'Test Officer',officer_code_badge:'TEST-1'};
test('all review copies and reverse are generated; approved form is not implied',()=>{
 const doc=buildVirginiaSummonsHtml(data);
 for(const copy of ['Court copy review','Defendant copy review','Defendant reverse','Agency copy review','Officer copy review'])assert.ok(doc.includes('data-copy="'+copy+'"'));
 assert.match(doc,/NOT FOR SERVICE OR FILING/);assert.match(doc,/approved defendant reverse/);
 assert.doesNotMatch(doc,/window.onload/);
});
test('record mapping distinguishes case, related ID, plates, DL and law sections; dates are stable',()=>{
 const doc=buildVirginiaSummonsHtml(data);
 for(const value of ['CASE-123','INTERNAL-999','DL-123','PLATE-789','NC','123 Example Street','46.2-1000','LOCAL-2','PO Box 31','12/28/2026','2:05 PM','5:34 PM','Test &lt;charge&gt;'])assert.ok(doc.includes(value),value);
 assert.match(doc,/General district — traffic/);
 assert.match(doc,/Hazardous materials<\/span><span><span class="check"><span class="square">X<\/span> Yes/);
 assert.match(doc,/Resulted in fatality<\/span><span><span class="check"><span class="square"><\/span> Yes<\/span><span class="check"><span class="square">X<\/span> No/);
});
test('legacy fields do not guess missing case, names, plates, or separate fatality',()=>{
 const doc=buildVirginiaSummonsHtml({summons_number:'LEGACY',defendant_name_first:'OnlyFirst',defendant_license_no:'DLONLY',hazmat_resulted_fatality_yes:true});
 assert.match(doc,/Stamped case number<\/div><div class="value"><\/div>/);
 assert.match(doc,/Last<\/div><div class="value"><\/div>/);
 assert.match(doc,/Plate no\.<\/div><div class="value"><\/div>/);
 assert.match(doc,/Legacy combined classification/);
 assert.match(doc,/Hazardous materials<\/span><span><span class="check"><span class="square"><\/span> Yes/);
});
test('new form fields have persistent schema and survive create and update payloads',async()=>{
 const schema=JSON.parse(readFileSync('base44/entities/Summons.jsonc','utf8'));
 for(const k of ['court_name','court_address','vehicle_plate','vehicle_plate_state','state_code_section','local_code_section','hazmat_status','fatality_status','appearance_requirement','residential_jurisdiction','cdl_holder'])assert.ok(schema.properties[k],k);
 let result;
 for(const record of [null,{id:'existing',summons_number:'EXISTING'}]){
  await saveSummonsRecord({data,editingSummons:record,generateNumber:()=> 'NEW',create:async p=>{result=p},update:async(id,p)=>{result=p},getIP:async()=> 'Unknown'});
  for(const k of ['court_address','vehicle_plate','state_code_section','local_code_section','hazmat_status','fatality_status'])assert.equal(result[k],data[k]);
  assert.equal(result.offense_time_period,'PM');
 }
});
