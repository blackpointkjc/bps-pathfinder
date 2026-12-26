import {canBeAssignedSupervisor} from '../base44/functions/getSupervisorWorkspaceRecords/supervisorAssignmentPolicy.ts';
import {canOverseeDuty} from '../base44/functions/getSupervisorWorkspaceRecords/dutyScope.ts';
import assert from 'node:assert/strict';import fs from 'node:fs';import{transform}from'esbuild';import{webcrypto}from'node:crypto';if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto});
let actor={id:'officer-a',email:'a@example.test',rank:'Officer',role:'user',additional_roles:['officer'],platoon:'A',division:'Virginia',subdivision:'Richmond'};
const other={id:'officer-b',email:'b@example.test',rank:'Officer',role:'user',additional_roles:['officer'],platoon:'B',division:'Virginia',subdivision:'Richmond'};
const lieutenant={id:'lt-robinson',email:'lieutenant@example.test',rank:'Lieutenant',unit_number:'401',role:'user',additional_roles:['officer','supervisor'],platoon:'A',division:'Virginia',subdivision:'Richmond',supervisor_id:'captain-cook'};
const captain={id:'captain-cook',email:'captain@example.test',rank:'Captain',unit_number:'350',role:'user',additional_roles:['officer','supervisor'],platoon:'A',division:'Virginia',subdivision:'Richmond'};
const tables={User:[actor,other,lieutenant,captain],CompanyPlatoon:[{name:'A',region:'Virginia',active:true},{name:'B',region:'Virginia',active:true}]};
const token='test-session';const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
const db=new Proxy({},{get:(_,name)=>({list:async()=>tables[name]||[],filter:async()=>name==='PortalAuthSession'?[{user_id:actor.id,started_at:new Date().toISOString(),last_activity_at:new Date().toISOString(),token_hash:hash}]:[],create:async x=>x})});
const sdk={auth:{me:async()=>actor},asServiceRole:{entities:db}};
let handler;const source=fs.readFileSync('base44/functions/getSupervisorWorkspaceRecords/entry.ts','utf8').replace(/^import .*;\n/gm,'');
const code=(await transform(source,{loader:'ts',format:'esm'})).code;
new Function('createClientFromRequest','Deno','verifiedPS','linkSubmittedReport','canBeAssignedSupervisor','canOverseeDuty',code)(()=>sdk,{serve:fn=>handler=fn},async()=>true,async()=>null,canBeAssignedSupervisor,canOverseeDuty);
async function call(kind){sdk.auth.me=async()=>actor;const r=await handler(new Request('https://example.test',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({kind})}));return{status:r.status,...await r.json()};}
let r=await call('personnel');assert.equal(r.status,200);assert.ok(r.officers.some(p=>p.id===actor.id));assert.ok(!r.officers.some(p=>p.id===other.id));const renderedLieutenant=r.officers.find(p=>p.id==='lt-robinson');assert.ok(renderedLieutenant.additional_roles.includes('officer'));assert.equal(renderedLieutenant.rank,'Lieutenant');assert.equal(renderedLieutenant.unit_number,'401');assert.equal(renderedLieutenant.supervisor_id,'captain-cook');assert.equal(r.platoon_commands[0].id,'captain-cook');assert.equal((await call('writeups')).status,403);
actor={...actor,additional_roles:['client'],rank:'Client'};assert.equal((await call('personnel')).status,403);
actor={...actor,additional_roles:[],rank:'Pending Assignment'};assert.equal((await call('personnel')).status,403);
actor={id:'6a72bbee2842d6338cbae513',rank:'Support Staff',role:'admin',additional_roles:['support']};assert.equal((await call('personnel')).status,403,'Platform ownership must not grant the retired account supervisor tools');
console.log('PASS: officers can read their Rank Structure without supervisor permission; other platoons and supervisor records remain restricted.');

// Duty-supervisor scheduling must not inherit the report roster's strict
// lower-rank / Officer-role filter.
const hiers={id:'colonel-test',email:'colonel@example.test',first_name:'Kavon',last_name:'Hiers',rank:'Colonel',role:'admin',additional_roles:['officer','supervisor'],employment_status:'on_leave',portal_approved:true,account_status:'approved',platoon:'Command',division:'Virginia',subdivision:'Richmond'};
const sherrill={...hiers,id:'lt-col-test',email:'lt-col@example.test',rank:'Lt. Colonel',last_name:'Sherrill',additional_roles:['supervisor'],employment_status:'active'};
const corporal={...lieutenant,id:'cpl-test',email:'cpl@example.test',rank:'Corporal',additional_roles:['supervisor'],substation:'East'};
const williams={...other,id:'williams-test',email:'williams@example.test',role:'admin',is_supervisor:true,additional_roles:['officer','supervisor']};
const disabled={...corporal,id:'disabled-test',email:'disabled@example.test',disabled:true};
const client={...corporal,id:'client-test',email:'client@example.test',additional_roles:['client']};
tables.User=[hiers,sherrill,lieutenant,corporal,williams,disabled,client];
tables.DutySupervisorAssignment=[{id:'existing-duty',supervisor_email:hiers.email},{id:'cpl-duty',supervisor_email:corporal.email}];
actor=hiers;
r=await call('duty');
assert.equal(r.status,200);
assert.deepEqual(r.officers.map(p=>p.id).sort(),[hiers.id,sherrill.id,lieutenant.id,corporal.id].sort());
assert.ok(r.rows.some(row=>row.id==='existing-duty'));
assert.equal(r.officers.find(p=>p.id===hiers.id).employment_status,'on_leave');
actor=sherrill;
r=await call('duty');assert.equal(r.status,200);assert.ok(r.officers.some(p=>p.id===hiers.id),'Lt Colonel admin must be able to select Colonel Hiers');
actor=lieutenant;
r=await call('duty');assert.equal(r.status,200);assert.deepEqual(r.officers.map(p=>p.id),[corporal.id]);
assert.ok(!r.rows.some(row=>row.id==='existing-duty'),'subordinate supervisor scope must still be enforced');
assert.ok(r.rows.some(row=>row.id==='cpl-duty'),'an authorized duty assignment remains visible even without an Officer tool role');
console.log('PASS: duty scheduling includes eligible command staff, keeps Corporal minimum, and preserves non-admin scope.');
