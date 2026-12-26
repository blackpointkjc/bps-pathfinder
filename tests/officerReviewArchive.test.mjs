import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';

const source=readFileSync('base44/functions/getCompanyAnalyticsSegment/entry.ts','utf8').replace(/^import .*from ["']npm:@base44\/sdk["'];?$/m,'const createClientFromRequest=()=>globalThis.__reviewSdk;');
const payload=await transform(source,{loader:'ts',format:'esm'});
let handler;globalThis.Deno={serve:fn=>{handler=fn;}};
const token='review-test-token',hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
const created='2026-12-12T15:00:00Z', stamp='2026-12-12T14:00:00Z';
const caller={id:'admin-review',role:'admin',email:'admin@test.invalid'};
let actor=caller,failArchive=false;
const assigned={id:'archive-assigned',original_call_id:'assigned',created_date:created,time_received:stamp,assigned_units:['unit-id'],incident:'Property incident',location:'Test site'};
const linked={id:'archive-later',original_call_id:'linked',created_date:'2027-01-02T03:00:00Z',time_received:stamp,assigned_units:['unit-id'],incident:'Property incident',location:'Test site'};
const tables={
 PortalAuthSession:[{user_id:caller.id,token_hash:hash,started_at:new Date().toISOString(),last_activity_at:new Date().toISOString()}],
 DispatchCall:[],
 CallHistory:[assigned,linked,...Array.from({length:1205},(_,i)=>({id:'public-'+i,original_call_id:'public-'+i,created_date:created,time_received:stamp,assigned_units:[],source:'richmond'}))],
 PropertyAlert:[{id:'alert',callId:'assigned',propertyName:'Test site',created_date:created}],
 CallAssignment:[{id:'assignment',call_id:'linked',unit_id:'unit-id',assigned_at:stamp}],
 CallPerformanceDecision:[],
};
const matches=(row,query)=>Object.entries(query||{}).every(([key,value])=>{
 if(key==='$or')return value.some(q=>matches(row,q));
 const actual=row[key];
 if(value&&typeof value==='object')return Object.entries(value).every(([op,v])=>{
  if(op==='$gte')return actual>=v;
  if(op==='$lt')return actual<v;
  if(op==='$in')return v.includes(actual);
  if(op==='$exists')return (actual!==undefined)===v;
  if(op==='$ne')return JSON.stringify(actual)!==JSON.stringify(v);
  throw Error('unexpected operator '+op);
 });
 return actual===value;
});
const reads=[], cursors=new Map();let serial=0;
const entities=new Proxy({}, {get(_t,name){
 const result=(rows,options)=>{const limit=options.limit;const items=rows.slice(0,limit);let next_cursor=null;if(rows.length>limit){next_cursor='cursor-'+(++serial);cursors.set(next_cursor,rows.slice(limit));}return {items,next_cursor};};
 return {
  filter:async(query,sort,limit=500,skip=0)=>{
   reads.push({entity:name,query,sort,skip});
   if(name==='CallHistory'&&(failArchive||query.archived_date))throw Error('archive source offline');
   const rows=(tables[name]||[]).filter(row=>matches(row,query));
   return typeof sort==='object'?result(rows,sort):rows.slice(skip,skip+limit);
  },
  list:async(sort,limit=500,skip=0)=>{
   if(typeof sort==='object'&&sort.cursor){reads.push({entity:name,cursor:sort.cursor});if(failArchive&&name==='CallHistory')throw Error('archive continuation offline');return result(cursors.get(sort.cursor)||[],sort);}
   return (tables[name]||[]).slice(skip,skip+limit);
  },
 };
}});
globalThis.__reviewSdk={auth:{me:async()=>actor},entities,asServiceRole:{entities}};
await import('data:text/javascript;base64,'+Buffer.from(payload.code).toString('base64'));
const run=async(segment,start_date='2026-12-01',end_date='2026-12-31')=>{
 globalThis.__reviewSdk.auth.me=async()=>actor;
 const response=await handler(new Request('https://unit.invalid',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({segment,start_date,end_date})}));
 return {status:response.status,...await response.json()};
};
test('duty review retrieves assigned indexed archive rows and assignments archived later, not public feed',async()=>{
 const result=await run('duty_calls');assert.equal(result.status,200);assert.deepEqual(result.service_errors,{});
 assert.deepEqual(result.dispatchCalls.map(row=>row.id).sort(),['assigned','linked']);
 assert.equal(result.dispatchCalls.find(row=>row.id==='assigned').property_site,'Test site');
 assert.ok(reads.some(r=>r.entity==='CallHistory'&&r.query?.created_date&&r.query.assigned_units));
 assert.ok(reads.some(r=>r.entity==='CallHistory'&&r.query?.$or));
 assert.ok(reads.every(r=>!r.query?.archived_date));
});
test('regular analytics still receives every page, independently of duty-only cache',async()=>{
 const result=await run('calls');assert.equal(result.status,200);assert.deepEqual(result.service_errors,{});
 assert.equal(result.dispatchCalls.length,1207);
 assert.ok(reads.some(r=>r.entity==='CallHistory'&&r.cursor));
});
test('genuine archive errors are reported and officer cannot invoke company review',async()=>{
 failArchive=true;const result=await run('duty_calls','2026-12-02','2026-12-31');assert.ok(result.service_errors.CallHistory);
 failArchive=false;actor={...caller,role:'user',additional_roles:['officer']};assert.equal((await run('duty_calls')).status,403);
});
test('review does not score or generate follow-ups with partial sources',()=>{
 const page=readFileSync('src/pages/AdminDutyAttendance.jsx','utf8');
 assert.match(page,/verifiedReady = segmentsReady && !serviceErrors.length/);
 assert.match(page,/verifiedReady \? buildDutyAttendanceRows/);
 assert.match(page,/!isAdmin \|\| !verifiedReady \|\| reviewLoading/);
 assert.match(page,/!queueTask \|\| !verifiedReady \|\| reviewLoading/);
 assert.doesNotMatch(page,/Scores below may be incomplete/);
});
