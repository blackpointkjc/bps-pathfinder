import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildSync, transformSync} from 'esbuild';
const compile=(source,name,deps={})=>new Function(...Object.keys(deps),transformSync(source.replace(/^import .*;\n/gm,'').replaceAll('export ',''),{loader:'ts',target:'es2022'}).code+';return '+name+';')(...Object.values(deps));
for(const folder of ['professionalStandards','professionalStandardsDeadlines']){
 let routed=0,smtp=0;
 const delivery=compile(fs.readFileSync('base44/functions/'+folder+'/delivery.ts','utf8'),'companyDelivery',{
  nodemailer:{createTransport:()=>({sendMail:async()=>{smtp++;return {accepted:['test@example.invalid']};}})},
  sendManagementEmail:async(_sdk,to,subject,body,html)=>{routed++;assert.equal(to,'test@example.invalid');assert.ok(subject);assert.ok(body);return true;}
 });
 const sdk={asServiceRole:{entities:{CompanyImapMailbox:{filter:async()=>[{user_id:'other',mailbox_email:'other@example.invalid',active:true,approved_by_company:true,password:'test-only',smtp_host:'smtp.example.invalid'}]}}}};
 assert.equal(await delivery(sdk,'test@example.invalid','Test subject','Test body',{id:'admin',role:'admin'},true),true);
 assert.equal(routed,1,'administrator invitation must use management Outlook when no owned SMTP sender exists');assert.equal(smtp,0,'never borrow an unrelated employee mailbox');
}
let requests=[];
globalThis.Deno={env:{get:name=>({IA_GRAPH_CLIENT_ID:'test-client',IA_GRAPH_CLIENT_SECRET:'test-secret'}[name]||'')}};
globalThis.fetch=async(url,options)=>{requests.push({url,options});if(String(url).includes('/token')){assert.equal(options.body.get('grant_type'),'client_credentials');assert.equal(options.body.get('refresh_token'),null);return Response.json({access_token:'x.'+Buffer.from(JSON.stringify({roles:['Mail.Send']})).toString('base64url')+'.x',expires_in:3600});}const body=JSON.parse(options.body);assert.equal(body.message.toRecipients[0].emailAddress.address,'test@example.invalid');assert.equal(body.message.replyTo[0].emailAddress.address,'ia@blackpointkjc.com');assert.equal(body.message.from.emailAddress.address,'ia@blackpointkjc.com');assert.ok(String(url).includes('/users/ia%40blackpointkjc.com/sendMail'));return new Response(null,{status:202});};
const graphBundle=buildSync({entryPoints:['base44/shared/companyGraph.ts'],bundle:true,write:false,format:'esm',platform:'neutral'});
const graph=await import('data:text/javascript;base64,'+Buffer.from(graphBundle.outputFiles[0].text).toString('base64'));
const send=compile(fs.readFileSync('base44/functions/professionalStandards/graphDelivery.ts','utf8'),'sendManagementEmail',{sendCompanyEmail:graph.sendCompanyEmail});
assert.equal((await send({},'test@example.invalid','Test subject','Test body')).accepted,true);assert.equal(requests.length,2);
console.log('PASS: IA email uses application credentials and the IA shared mailbox, never a personal refresh token.');
const fullSecurity=fs.readFileSync('base44/functions/professionalStandards/security.ts','utf8');
let notifySource=fullSecurity.slice(fullSecurity.indexOf('export async function notify'),fullSecurity.indexOf('export {createClientFromRequest}'));
notifySource=notifySource.replace("const {companyDelivery}=await import('./delivery.ts');","const companyDelivery=deliver;");
const notifications=[];
const queueSdk={asServiceRole:{entities:{PSNotification:{
 create:async value=>{const row={...value,id:'message-1'};notifications.push(row);return row;},
 update:async(id,patch)=>{const row=notifications.find(v=>v.id===id);Object.assign(row,patch);return row;},
 get:async id=>notifications.find(v=>v.id===id)
}},integrations:{Core:{SendEmail:async()=>{throw Error('unavailable');}}}}};
let connectionRestored=false;
const queue=compile(notifySource,'notify',{deliver:async()=>{if(!connectionRestored)throw Error('Management Microsoft authorization expired');return true;}});
assert.equal(await queue(queueSdk,'test@example.invalid','Test assignment','Test body',{id:'reviewer'}),false);
assert.equal(notifications[0].status,'failed');assert.match(notifications[0].last_error,/authorization expired/);
connectionRestored=true;
assert.equal(await queue(queueSdk,'test@example.invalid','Test assignment','Test body',{id:'reviewer'},notifications[0].id),true);
assert.equal(notifications.length,1);assert.equal(notifications[0].status,'sent');assert.equal(notifications[0].attempts,2);assert.equal(notifications[0].last_error,'');
console.log('PASS: failed email is retained with its connection error and can be retried without duplicating the notification.');

let managementCalls=0;const accountDelivery=compile(fs.readFileSync('base44/functions/createPortalAccount/delivery.ts','utf8'),'companyDelivery',{sendManagementEmail:async(_sdk,to,subject,body,html)=>{managementCalls++;assert.equal(to,'test@example.invalid');assert.ok(subject&&body);return {accepted:true};}});assert.equal((await accountDelivery({},'test@example.invalid','Account invitation','Invitation body')).accepted,true);assert.equal(managementCalls,1);
console.log('PASS: account invitation fallback routes through company Graph; provider failures remain visible.');