import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {transformSync} from 'esbuild';
import {hasAccountingAccess,hasAccountAdministration,hasLinkedRecordsAccess,hasLinkedRecordsManagement} from '../base44/shared/businessRolePolicy.ts';
const read=p=>fs.readFileSync(p,'utf8');
const staff={id:'new-accounting',role:'user',portal_approved:true,additional_roles:['accounting']};
test('financial authority follows the permission, never a particular employee ID',()=>{
 assert.equal(hasAccountingAccess(staff),true);
 assert.equal(hasAccountingAccess({...staff,id:'6ae7d733d4b1a647cd3e6f38',role:'admin',additional_roles:['full_access']}),false);
 for(const override of [{disabled:true},{portal_approved:false},{user_type:'client'},{employment_status:'terminated'},{additional_roles:['officer']},{additional_roles:['student','accounting']}])assert.equal(hasAccountingAccess({...staff,...override}),false);
 assert.equal(hasAccountAdministration(staff),false);
 assert.equal(hasAccountAdministration({...staff,role:'admin',additional_roles:['full_access']}),true);
 assert.equal(hasLinkedRecordsAccess(staff),false);
 assert.equal(hasLinkedRecordsAccess({...staff,additional_roles:['cad_access']}),true);
 assert.equal(hasLinkedRecordsManagement({...staff,additional_roles:['cad_access']}),false);
});
test('retired unauthenticated checkout and mail endpoints never mutate data or send mail',async()=>{
 for(const name of ['handleStripePaymentSuccess','handleStripeWebhook','createEnrollmentOrder','processEnrollment','createWixCheckout','sendBrandedEmail','convertPPTXToSlides','prepareMediaUpload']){
  const source=read('base44/functions/'+name+'/entry.ts');let handler;
  new Function('Deno',transformSync(source,{loader:'ts'}).code)({serve:fn=>handler=fn});
  const response=await handler(new Request('https://example.test',{method:'POST',body:'{"paid":true}'}));
  assert.equal(response.status,410,name);assert.equal((await response.json()).code,'LEGACY_INTEGRATION_DISABLED');
 }
});
test('private payroll data and personal session proof cannot be obtained via the ordinary user SDK',()=>{
 for(const name of ['Invoice','PayrollEntry','PayrollConfig','CompanyExpense','RecurringCompanyBill','W2Form']){
  const schema=JSON.parse(read('base44/entities/'+name+'.jsonc'));
  for(const operation of ['create','read','update','delete'])assert.equal(schema.rls[operation].user_condition.role,'__service_only__',name+' '+operation);
 }
 const sessions=JSON.parse(read('base44/entities/PortalAuthSession.jsonc'));assert.equal(sessions.rls.read,false);
 const user=JSON.parse(read('base44/entities/User.jsonc'));for(const key of ['portal_approved','additional_roles','ps_role','dispatch_role','hourly_rate'])assert.equal(user.properties[key].rls.update.user_condition.collaborator_role,'editor');
 const source=read('src/lib/app-params.js');for(const key of ['server_url','app_id','functions_version'])assert.doesNotMatch(source,new RegExp('getAppParamValue\\(["\\\']'+key+'["\\\']'));
});
