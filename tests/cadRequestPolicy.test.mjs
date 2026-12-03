import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cadReadAction,isCriticalCadRead,isCadWorkspace,retryDeadline,cadConnectionProblem} from '../src/lib/cadRequestPolicy.js';
test('CAD history and timeline reads use the queue rather than fake mutations',()=>{
 assert.equal(cadReadAction('getCallHistoryFeed','recent_property_incidents'),true);
 assert.equal(cadReadAction('getCallHistoryFeed','call_details'),true);
 assert.equal(cadReadAction('sharedCadTimeline','read'),true);
 assert.equal(cadReadAction('sharedCadTimeline','post'),false);
 assert.equal(cadReadAction('getCallHistoryFeed','delete'),false);
 assert.equal(isCriticalCadRead({kind:'function',name:'getMyDispatchQueue',action:''}),true);
 assert.equal(isCriticalCadRead({kind:'function',name:'getCallHistoryFeed',action:'recent_property_incidents'}),false);
 assert.equal(isCadWorkspace('CADCenter'),true);
 const sdk=readFileSync('src/api/base44Client.js','utf8');
 assert.ok(sdk.includes('if(cadReadAction(functionName,action))return true'));
 assert.ok(sdk.includes('sharedCriticalRetryAt()-Date.now()'));
});
test('provider Retry-After is honored without artificial minute-long CAD holds',()=>{
 const now=Date.now();
 assert.equal(retryDeadline(now,'2',''),now+2000);
 assert.equal(retryDeadline(now,null,'Rate limit; retry after 3s'),now+3000);
 assert.equal(retryDeadline(now,null,'rate limit'),now+8000);
 assert.equal(retryDeadline(now,'60',''),now+60000);
});
test('CAD banner distinguishes unrelated throttling from an unconfirmed or stale live read',()=>{
 const now=Date.now(),base={now,confirmedAt:now-1000,failure:'',criticalQueued:0,criticalWait:0,criticalRetryAt:now+60000};
 assert.equal(cadConnectionProblem(base),false);
 assert.equal(cadConnectionProblem({...base,confirmedAt:0,criticalQueued:1}),true);
 assert.equal(cadConnectionProblem({...base,confirmedAt:now-40000,failure:'429'}),true);
 assert.equal(cadConnectionProblem({...base,officerError:true}),true);
});

test('critical CAD reads can wait out a known provider cooldown without extending ordinary reads', async () => {
 const { cadQueueTimeout } = await import('../src/lib/cadRequestPolicy.js');
 assert.equal(cadQueueTimeout(15000, 1000, 31000, true), 45000);
 assert.equal(cadQueueTimeout(15000, 1000, 31000, false), 15000);
 assert.equal(cadQueueTimeout(15000, 31000, 1000, true), 15000);
 assert.equal(cadQueueTimeout(15000, 1000, 120000, true), 75000);
});

test('a failed heartbeat or metadata lookup does not stop fresh verified call rows', async () => {
 const { transform } = await import('esbuild');
 const source = readFileSync('base44/functions/getActiveDispatchCalls/entry.ts', 'utf8').replace(/^import .*;$/gm, '');
 const compiled = (await transform(source, {loader:'ts', format:'cjs'})).code;
 const stamp = new Date().toISOString();
 const row = {id:'1234567890abcdef12345678', incident:'Service call', location:'100 Example St', status:'New', source:'richmond',time_received:stamp};
 const unavailable = async () => {throw new Error('Support lookup unavailable');};
 const sdk = {
  auth:{me:async()=>({id:'operator',role:'admin',is_service:true})},
  asServiceRole:{entities:{
   CadCounter:{filter:unavailable},PropertyAlert:{filter:unavailable},CallAssignment:{filter:unavailable},
   DispatchCall:{filter:async()=>[row]},
  }},
 };
 let handler;
 new Function('createClientFromRequest','Deno',compiled)(()=>sdk,{serve:fn=>{handler=fn;}});
 const response = await handler(new Request('https://example.test/cad',{method:'POST',body:'{}'}));
 assert.equal(response.status,200);
 const body = await response.json();
 assert.equal(body.stale,false);
 assert.equal(body.calls[0].id,row.id);
 assert.equal(body.calls[0].pathfinder_property_alert,false);
 assert.deepEqual(body.calls[0].pathfinder_assignment_unit_ids,[]);
 assert.ok(body.warnings.includes('GRAC heartbeat temporarily unavailable'));
});

test('the browser status separates an actual provider pause, background cooldown and queued reads', async () => {
 const { apiConnectionPressure, isBackgroundApiRead } = await import('../src/lib/apiConnectionPressure.js');
 const now = Date.parse('2026-12-03T19:00:00Z');
 const next = new Date(now + 30000).toISOString();
 assert.equal(apiConnectionPressure({criticalRetryAt:next,rateLimitedUntil:next,queuedReads:2}, now).kind, 'provider');
 assert.equal(apiConnectionPressure({rateLimitedUntil:next,queuedReads:2}, now).kind, 'background');
 assert.equal(apiConnectionPressure({queuedReads:2,oldestQueuedReadMs:15000}, now).kind, 'queue');
 assert.equal(apiConnectionPressure({rateLimitedUntil:next,queuedReads:0}, now), null);
 assert.equal(isBackgroundApiRead(72), false);
 assert.equal(isBackgroundApiRead(40), true);
});
