import assert from 'node:assert/strict';
import fs from 'node:fs';
import {derivePrivateRecordGrants} from '../base44/shared/businessRolePolicy.ts';
import {transformSync} from 'esbuild';
const compile=(s,deps={})=>new Function(...Object.keys(deps),transformSync(s.replace(/^import .*;\n/gm,'').replaceAll('export ',''),{loader:'ts',target:'es2022'}).code)(...Object.values(deps));
const policy=fs.readFileSync('src/lib/portalAccess.js','utf8').replaceAll('export ','');
const {hasIAAccess,hasWholeAppAccess,iaRole}=new Function(policy+';return {hasIAAccess,hasWholeAppAccess,iaRole}')();
const hiers='6ae7d733d4b1a647cd3e6f38';
assert.equal(hasIAAccess({id:'admin',role:'admin',additional_roles:[]}),false);
assert.equal(hasIAAccess({id:'officer',additional_roles:['officer']}),false);
assert.equal(hasIAAccess({id:'staff',additional_roles:['ia']}),true);
assert.equal(iaRole({id:'staff',additional_roles:['ia'],ps_role:'reviewer'}),'reviewer');
assert.equal(hasIAAccess({id:'staff',additional_roles:[],ps_role:'reviewer'}),false);
assert.equal(hasIAAccess({id:'staff',additional_roles:['ia','student']}),false);
assert.equal(hasIAAccess({id:'staff',additional_roles:['ia'],disabled:true}),false);
assert.equal(hasWholeAppAccess({id:'other',additional_roles:['full_access']}),false);
assert.equal(hasWholeAppAccess({id:hiers,additional_roles:['full_access']}),true);
assert.equal(iaRole({id:hiers,additional_roles:['full_access']}),'investigator');assert.equal(iaRole({id:hiers,additional_roles:['full_access'],ps_role:'reviewer'}),'reviewer');
let actor={id:'admin',role:'admin',additional_roles:[]},handler;
const rows=[{id:'staff',role:'user',rank:'Support Staff',additional_roles:['support'],ps_role:'none'},{id:hiers,role:'admin',rank:'Colonel',additional_roles:['full_access']}];
const db=new Proxy({}, {get(_,name){return {
 list:async()=>name==='User'?rows:[],get:async id=>structuredClone(rows.find(v=>v.id===id)),filter:async(q)=>name==='PortalAuthSession'?[{id:'mock-session',user_id:actor.id,token_hash:q.token_hash,started_at:new Date().toISOString(),last_activity_at:new Date().toISOString(),revoked:false}]:[],
 update:async(id,patch)=>{if(id==='6a72bbee2842d6338cbae513'&&'role' in patch)throw Object.assign(new Error('You cannot update the role of the owner of the app'),{status:400});Object.assign(rows.find(v=>v.id===id),patch);return rows.find(v=>v.id===id);},
 create:async v=>({...v,id:'audit'})
};}});
const sdk={auth:{me:async()=>actor},asServiceRole:{entities:db}};
compile(fs.readFileSync('base44/functions/updateUser/entry.ts','utf8'),{
 Deno:{serve:fn=>handler=fn},createClientFromRequest:()=>sdk,derivePrivateRecordGrants,
 notifyPlatoonChange:async()=>{},synchronizeOfficerIdentity:async()=>[],normalizeRank:v=>v,PAY_RANGES:{},RANK_SERIES:{},nextUnitNumber:()=>1,reconcileAbsences:async()=>null,isClientIdentity:()=>false,clientOperationalPatch:()=>({}),autoReportingSelection:()=>({}),reportingFields:()=>({})
});
async function update(userId,updates){sdk.auth.me=async()=>actor;const r=await handler(new Request('https://test.invalid',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer test-current-session'},body:JSON.stringify({userId,updates})}));return {status:r.status,...await r.json()};}
let r=await update('staff',{additional_roles:['support','ia'],ps_role:'reviewer'});assert.equal(r.status,403,'ordinary platform admin cannot change permissions');actor={id:hiers,role:'admin',additional_roles:['full_access']};r=await update('staff',{additional_roles:['support','ia'],ps_role:'reviewer'});assert.equal(r.success,true,JSON.stringify(r));assert.equal(rows[0].ps_role,'reviewer');assert.ok(rows[0].additional_roles.includes('ia'));assert.equal(rows[0].portal_approved,true);
r=await update('staff',{additional_roles:['support']});assert.equal(r.success,true);assert.equal(rows[0].ps_role,'none');assert.equal(hasIAAccess(rows[0]),false);
r=await update('staff',{additional_roles:['support','full_access']});assert.equal(r.status,403);assert.match(r.error,/Colonel Hiers/);assert.equal(rows[0].additional_roles.includes('full_access'),false);
r=await update(hiers,{additional_roles:['full_access']});assert.equal(r.success,true);
const ownerId='6a72bbee2842d6338cbae513';
rows.push({id:ownerId,role:'admin',rank:'Officer',first_name:'William',last_name:'Jones',city:'',additional_roles:['officer']});
r=await update(ownerId,{role:'admin',city:'Richmond'});assert.equal(r.success,true,JSON.stringify(r));assert.equal(rows.at(-1).city,'Richmond');assert.equal(rows.at(-1).role,'admin');
r=await update(ownerId,{role:'user',city:'Another city'});assert.equal(r.status,400);assert.equal(r.code,'OWNER_ROLE_PROTECTED');assert.equal(rows.at(-1).city,'Richmond');

actor={id:'imposter',role:'user',additional_roles:['full_access']};r=await update('staff',{additional_roles:['support','ia']});assert.equal(r.status,403);
actor={id:'hr',role:'user',additional_roles:['hr']};r=await update('staff',{additional_roles:['support','ia']});assert.equal(r.status,403);
actor={id:'admin',role:'admin',additional_roles:[]};r=await update('staff',{additional_roles:['student','ia']});assert.equal(r.status,403);
const {canAccessPage,allowedCenters}=await import('../src/lib/workspaceAccess.js');
assert.equal(canAccessPage({role:'admin'},'ProfessionalStandards'),false);
assert.equal(canAccessPage({additional_roles:['ia']},'ProfessionalStandards'),true);
assert.ok(allowedCenters({additional_roles:['ia']}).includes('standards'));
assert.equal(canAccessPage({id:hiers,additional_roles:['full_access']},'CADCenter'),true);
assert.equal(canAccessPage({id:hiers,additional_roles:['full_access']},'DispatchCenter'),false);
assert.equal(canAccessPage({id:hiers,additional_roles:['full_access']},'UnregisteredPage'),false);
const publicPage=fs.readFileSync('src/pages/PublicProfessionalStandards.jsx','utf8');
assert.equal(publicPage.includes('Staff sign in'),false);assert.equal(publicPage.includes('BlackPoint home'),false);
assert.equal(fs.readFileSync('src/pages/ManageCompanyEmployees.jsx','utf8').includes('Corporate Internet Browser Access'),false);
console.log('PASS: IA grant/review/revoke persist through actual updateUser; non-IA/admin boundaries; stale Full Access cannot authorize; Full Access is Colonel Hiers only; public links and browser copy removed.');
