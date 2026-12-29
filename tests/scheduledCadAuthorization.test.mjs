import fs from 'node:fs';import assert from 'node:assert/strict';import{transformSync}from'esbuild';
let handler,actor=null,presenceReads=0;
const sdk={auth:{me:async()=>actor},entities:{PortalAuthSession:{list:async()=>[]}},asServiceRole:{entities:{PortalAuthSession:{filter:async()=>{presenceReads++;return []}},CadCounter:{filter:async()=>[{id:'counter',last_source_poll_at:new Date(Date.now()-1000).toISOString(),last_source_poll_status:'success'}]}}}};
const code=transformSync(fs.readFileSync('base44/functions/ingestGractivecalls/entry.ts','utf8').replace(/^import .*;\n/gm,''),{loader:'ts',format:'esm'}).code;
new Function('createClientFromRequest','Deno',code)(()=>sdk,{serve:fn=>handler=fn,env:{has:()=>false,get:()=>undefined}});
async function call(user){actor=user;sdk.auth.me=async()=>actor;const r=await handler(new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json',...(user?{authorization:'Bearer test-fixture'}:{})},body:JSON.stringify({scheduled:true})}));return{status:r.status,...await r.json()};}
assert.equal((await call(null)).status,403,'A scheduled flag cannot authorize a visitor');
assert.equal((await call({id:'client',role:'client',additional_roles:['client']})).status,401,'A scheduled flag cannot bypass portal authentication');
presenceReads=0; // Count only scheduler checks; ordinary portal authentication still reads sessions.
const service=await call({id:'verified-service',role:'dispatch',is_service:true});
assert.equal(service.status,200,JSON.stringify(service));assert.equal(service.reason,'recent_source_poll');
const admin=await call({id:'6ae7d733d4b1a647cd3e6f38',role:'admin'});
assert.equal(admin.status,200,JSON.stringify(admin));assert.equal(admin.reason,'recent_source_poll');
assert.equal(presenceReads,0,'Authorized server scheduler never depends on staff presence');
console.log('PASS: authorized scheduler reaches shared cadence with no staff connection; unauthorized scheduled flags remain forbidden.');
