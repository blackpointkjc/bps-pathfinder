import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {buildVirginiaSummonsHtml,getSummonsPlacements,abbreviatedOfficerName} from '../src/utils/virginiaSummonsPrint.js';
import {saveSummonsRecord} from '../src/lib/summonsSubmission.js';

const data={issuing_agency_name:'Example Agency',case_number:'CASE-123',summons_number:'INTERNAL-999',court_name:'Example court',court_address:'123 Example Street',court_type:'traffic',hearing_date:'2026-12-28',hearing_time:'14:05',defendant_name_first:'First',defendant_name_middle:'Middle',defendant_name_last:'Last',defendant_license_no:'DL-123',defendant_license_state:'VA',vehicle_plate:'PLATE-789',vehicle_plate_state:'NC',vehicle_registration_year:'2027',vehicle_type:'Sedan',violation_jurisdiction:'state',state_code_section:'46.2-1000',local_code_section:'LOCAL-2',violation_charge_description:'Test <charge>',hazmat_status:'yes',fatality_status:'no',mailing_address_same_above:false,mailing_address_po_box:'PO Box 31',mailing_city_town:'Test City',offense_date:'2026-12-28',offense_time:'17:34',offense_time_period:'AM',officer_name:'Test Officer',officer_code_badge:'TEST-1',agency_incident_number:'AGENCY-INCIDENT',agency_ucr_code:'RESTRICTED-CODE',fine_110_201:100};
const section=(doc,name)=>doc.match(new RegExp('<main[^>]*data-copy="'+name+'"[^>]*>[\\s\\S]*?<\\/main>'))?.[0]||'';
test('print preview uses supplied court artwork and distinct common art for the other copies',()=>{
 const doc=buildVirginiaSummonsHtml(data);
 for(const copy of ['court front','defendant front','agency front','officer front'])assert.ok(section(doc,copy),copy);
 assert.match(section(doc,'court front'),/vus-2014-court\.png/);
 for(const copy of ['defendant front','agency front','officer front'])assert.match(section(doc,copy),/vus-2014-core\.png/);
 assert.ok(existsSync('public/summons-templates/vus-2014-court.png'));
 assert.ok(existsSync('public/summons-templates/vus-2014-core.png'));
 assert.doesNotMatch(doc,/Draft template|draft-mark|>DRAFT<|Do not serve or file until approved/i);
 assert.doesNotMatch(readFileSync("src/pages/Summons.jsx","utf8"),/Draft template — approval/);
 assert.doesNotMatch(doc,/UNVERIFIED FORM|NOT FOR SERVICE OR FILING|READ THE APPROVED NOTICE ON REVERSE|Current approved waiver language not supplied|This reference does not establish/);
 for(const copy of ['court front','defendant front','agency front','officer front'])assert.doesNotMatch(section(doc,copy),/DRAFT|Unverified form|Not for service or filing|Reference layout from 2014 artwork/i);
 assert.doesNotMatch(doc,/2014 REFERENCE|Reference layout from 2014 artwork/);
 assert.equal((doc.match(/<main class="sheet"/g)||[]).length,4);
 assert.doesNotMatch(doc,/Additional recorded details|Legacy combined|See addendum|data-copy="defendant reverse"|Black Point/i);
 for(const copy of ['court front','defendant front','agency front','officer front']){assert.match(section(doc,copy),/Example Agency/);assert.match(section(doc,copy),/agency-line/);}
 assert.match(doc,/size:letter landscape/);
 assert.match(doc,/Print current copy/);assert.match(doc,/data-select="defendant"/);
 assert.doesNotMatch(doc,/window.onload/);
});
test('copy-specific court and agency info never leaks onto defendant or officer copy',()=>{
 const doc=buildVirginiaSummonsHtml(data);
 for(const copy of ['defendant front','officer front']){
  const content=section(doc,copy);assert.doesNotMatch(content,/AGENCY-INCIDENT|RESTRICTED-CODE|110\/201 Fine/);
 }
 const defendant=section(doc,'defendant front');
 assert.doesNotMatch(defendant,/INTERNAL-999|Court use only|vus-2014-court\.png/);
 assert.match(defendant,/Waiver of trial/);assert.match(defendant,/Pretrial waiver and prepayment instructions/);
 assert.match(section(doc,'agency front'),/AGENCY-INCIDENT/);assert.match(section(doc,'agency front'),/RESTRICTED-CODE/);
 assert.equal(section(doc,'court addendum'),'');
 assert.match(section(doc,'officer front'),/Officer notes/);
});
test('original form coordinate mapping distinguishes case, license/plate, codes, date, and flags',()=>{
 const map=Object.fromEntries(getSummonsPlacements(data).entries.map(f=>[f.key,f.raw]));
 assert.equal(map.case_number,'CASE-123');assert.equal(map.dl,'DL-123');assert.equal(map.vehicle_plate,'PLATE-789');assert.equal(map.plate_state,'NC');assert.equal(map.law_section,'VA: 46.2-1000  /  LOCAL: LOCAL-2');
 assert.equal(map.offense_date,'12/28/2026');assert.equal(map.hearing_time,'2:05');assert.equal(map.hearing_pm,'X');assert.equal(map.offense_time_pm,'5:34');assert.equal(map.offense_time_am,'');
 assert.equal(map.hazmat_yes,'X');assert.equal(map.hazmat_no,'');assert.equal(map.fatality_yes,'');assert.equal(map.fatality_no,'X');assert.equal(map.mail_street,'PO Box 31');assert.equal(map.traffic,'X');
 const doc=buildVirginiaSummonsHtml(data);assert.match(doc,/Test &lt;charge&gt;/);
});
test('historical records keep missing fields blank and long charges remain intact without extra pages',()=>{
 const long='A'.repeat(1000);
 const result=getSummonsPlacements({summons_number:'LEGACY',defendant_name_first:'OnlyFirst',defendant_license_no:'DLONLY',hazmat_resulted_fatality_yes:true,violation_charge_description:long});
 const map=Object.fromEntries(result.entries.map(f=>[f.key,f.value]));
 assert.equal(map.case_number,'');assert.equal(map.last,'');assert.equal(map.first,'OnlyFirst');assert.equal(map.vehicle_plate,'');assert.equal(map.hazmat_yes,'');assert.equal(map.fatality_yes,'');
 assert.equal(map.charge,long);assert.equal(map.agency,'');
 const doc=buildVirginiaSummonsHtml({hazmat_resulted_fatality_yes:true,violation_charge_description:long});
 assert.doesNotMatch(doc,/Legacy combined|Additional recorded details|See addendum/);
 assert.match(doc,/fitVisible/);assert.match(doc,/printButton.disabled = busy \|\| !ready.has\(current\) \|\| !!issues.size/);
 assert.equal((doc.match(/<main class="sheet"/g)||[]).length,4);
 assert.match(buildVirginiaSummonsHtml({violation_charge_description:long}),new RegExp(long));
});
test('supplemental and agency-only reporting fields persist without modifying existing records',async()=>{
 const schema=JSON.parse(readFileSync('base44/entities/Summons.jsonc','utf8'));
 const keys=['issuing_agency_name','court_name','court_address','vehicle_plate','vehicle_plate_state','state_code_section','local_code_section','hazmat_status','fatality_status','appearance_requirement','residential_jurisdiction','cdl_holder','agency_incident_number','agency_ucr_code'];
 for(const k of keys)assert.ok(schema.properties[k],k);
 assert.ok(schema.properties.agency_ucr_code.rls);
 let result;
 for(const record of [null,{id:'existing',summons_number:'EXISTING'}]){
  await saveSummonsRecord({data,editingSummons:record,generateNumber:()=> 'NEW',create:async p=>{result=p},update:async(id,p)=>{result=p},getIP:async()=> 'Unknown'});
  for(const k of ['issuing_agency_name','court_address','vehicle_plate','state_code_section','local_code_section','hazmat_status','fatality_status','agency_incident_number','agency_ucr_code'])assert.equal(result[k],data[k]);
  assert.equal(result.offense_time_period,'PM');
 }
});

test('only issuing officer is abbreviated on external defendant and court copies',()=>{
 const doc=buildVirginiaSummonsHtml({...data,officer_name:'Colonel Kavon Hiers',officer_precinct:'HQ'});
 for(const copy of ['court front','defendant front']){
  const html=section(doc,copy);
  assert.match(html,/K\. Hiers · Precinct HQ/);
  assert.doesNotMatch(html,/Kavon|Colonel/);
  assert.match(html,/>First<\/div>/);
  assert.match(html,/>Middle<\/div>/);
  assert.match(html,/>Last<\/div>/);
  assert.match(html,/TEST-1/);
 }
 for(const copy of ['agency front','officer front'])assert.match(section(doc,copy),/Colonel Kavon Hiers/);
 assert.equal(abbreviatedOfficerName('Lt. Col. Test Officer'),'T. Officer');
 assert.equal(abbreviatedOfficerName('Officer, Test'),'T. Officer');
 assert.equal(abbreviatedOfficerName('Test Officer Jr.'),'T. Officer Jr.');
 assert.equal(abbreviatedOfficerName('K. Hiers'),'K. Hiers');
 assert.equal(abbreviatedOfficerName(''),'');
});
