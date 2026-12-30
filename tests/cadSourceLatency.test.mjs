import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile('base44/functions/ingestGractivecalls/entry.ts','utf8');
const mergeSource = source.slice(source.indexOf('function liveMergeKey('), source.indexOf('async function fastGeocodeWebsiteCall('));
const js = ts.transpileModule(mergeSource,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const context = {Date,Map,Set,Math,Number,String,cleanMatchText:value=>String(value||'').trim().toUpperCase()};
vm.createContext(context);vm.runInContext(js,context);
const merge = context.mergeLiveWebsiteAndApi;
const now=Date.now(), iso=minutes=>new Date(now-minutes*60000).toISOString();
const row=(id,minutes,incident='Service Call')=>({external_call_id:id,agency:'RFD',incident,location:id==='fire'?'1300 COALTER ST':'10 MAIN ST',time_received:iso(minutes),status:'Dispatched'});
const web=row('web',8), fire=row('fire',6,'# STRUCTURE FIRE , BUILDING FIRE');
let merged=merge([web],[fire]);
assert(merged.some(call=>call.external_call_id==='fire')); // Regression: stale website used to discard it.
assert(merge([web],[row('older-active',12)]).some(call=>call.external_call_id==='older-active')); // Active API rows remain authoritative regardless of age.
assert(merge([row('newer-web',1)],[fire],208).some(call=>call.external_call_id==='fire')); // Cached HTML is not authoritative.
assert(merge([web],[row('older-active',90)],208).some(call=>call.external_call_id==='older-active')); // Long-running incidents are still active.
// Source parsing validates statuses and timestamps before this identity merge.

merged=merge([fire],[{...fire,latitude:37.5,longitude:-77.4}]);
assert.equal(merged.length,1);
assert.equal(merged[0].latitude,37.5);
assert.equal(merged[0].source_channel,'grac_api_live+website');
assert.equal(merge([], [fire]).length,1);

// Real source-fetch helper, with injected network failures: one bounded retry.
const fetchSource=ts.transpileModule(await readFile('base44/functions/ingestGractivecalls/sourceFetch.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {fetchCadSource}=await import('data:text/javascript;base64,'+Buffer.from(fetchSource).toString('base64'));
const originalFetch=globalThis.fetch;
const calls=[];
globalThis.fetch=async(url,options)=>{
 calls.push({url,options});
 if(calls.length===1)throw new DOMException('timed out','TimeoutError');
 return new Response('[]',{headers:{Age:'208'}});
};
let response=await fetchCadSource('fresh-url','canonical-url','application/json');
assert.equal(calls.length,2);
assert.equal(calls[1].url,'canonical-url');
assert.equal(response.cacheAgeSeconds,208);
assert(calls.every(call=>call.options.cache==='no-store'));
calls.length=0;
globalThis.fetch=async()=>{calls.push(1);return new Response('',{status:503});};
await assert.rejects(fetchCadSource('primary','fallback','text/html'));
assert.equal(calls.length,2);
calls.length=0;
globalThis.fetch=async()=>{calls.push(1);return new Response('',{status:403});};
await assert.rejects(fetchCadSource('primary','fallback','text/html'));
assert.equal(calls.length,1);
globalThis.fetch=originalFetch;
if(process.argv.includes('--live')){
 const began=Date.now();
 response=await fetchCadSource('https://gractivecalls.com/api/active','https://gractivecalls.com/api/active','application/json');
 const rows=JSON.parse(response.text);
 assert(Array.isArray(rows)&&rows.length>0);
 console.log('LIVE SOURCE OK:',rows.length,'calls;',Date.now()-began,'ms;', 'cache age',response.cacheAgeSeconds);
}
console.log('PASS: newer API calls bypass stale HTML, cached-page fallback, duplicate merge, older active call retention, timeout retry, failed-source bounds.');

// Both source entry points must execute byte-identical ingestion logic.
const scheduled=await readFile('base44/functions/scheduledGracSync/entry.ts','utf8');
const mainCore=source.split('var entry_default = handleGracIngestion;')[0].trim();
const scheduledCore=scheduled.slice(scheduled.indexOf('// base44/functions/ingestGractivecalls/entry.ts'),scheduled.indexOf('// base44/functions/scheduledGracSync/entry.ts\nasync function entry_default(req)')).trim();
assert.equal(scheduledCore,mainCore,'scheduled ingestion drifted from interactive ingestion');
const identitySource=source.slice(source.indexOf('function externalKey(record)'),source.indexOf('function normalizeCall(row)'));
const closureSource=source.slice(source.indexOf('function canCloseMissingAgencyCall('),source.indexOf('async function ingestFastPublishedCalls('));
const identityContext={Date,Map,Set,String,Number,ALLOWED_AGENCIES:new Set(['RFD'])};
vm.createContext(identityContext);vm.runInContext(identitySource+'\n'+closureSource,identityContext);
const a={...row('id-one',1),source:'richmond',source_channel:'grac_api_live'};
const b={...a,external_call_id:'id-two',location:'200 Different St'};
assert.notEqual(identityContext.legacyKey(a),identityContext.legacyKey(b));
assert.equal(identityContext.matchAgencyRecord(b,new Map(),new Map([[identityContext.legacyKey(a),a]])),null);
assert.equal(identityContext.matchAgencyRecord({...a,external_call_id:'different-api'},new Map(),new Map([[identityContext.legacyKey(a),a]])),null);
assert.equal(identityContext.canCloseMissingAgencyCall(a,new Set()),false);
assert.equal(identityContext.canCloseMissingAgencyCall({...a,source:'dispatch_manual'},new Set(['RFD'])),false);
assert.equal(identityContext.canCloseMissingAgencyCall(a,new Set(['RFD'])),true);
assert.equal(merge([], [a,{...a,external_call_id:'id-two'}]).length,2);

assert.match(source,/GLOBAL_SOURCE_POLL_MIN_GAP_MS = 30e3/);
const fast=source.slice(source.indexOf('async function ingestFastPublishedCalls('),source.indexOf('async function handleGracIngestion('));
assert.match(fast,/closeIds.length\?await Promise.all/);
assert.match(fast,/recentSaved.length>=500/);
assert.match(fast,/const \[recentSaved, history, locations, alerts, cachedAssignments\]/);

// Browser recovery is driven by the actual completed source check, not a stale
// server finish timestamp, and cannot bypass a live ingestion lease.
const leaseSource=source.slice(source.indexOf('var GLOBAL_SOURCE_POLL_MIN_GAP_MS'),source.indexOf('async function recordSourcePoll'));
const utcSource=source.slice(source.indexOf('function gracUtc('),source.indexOf('function isTimelyPropertyDetection('));
const leaseContext={Date,Number,String,crypto:{randomUUID:()=> 'recovery-token'},wait:async()=>{}};
vm.createContext(leaseContext);vm.runInContext(utcSource+'\n'+leaseSource,leaseContext);
let counter,writes;
const sdk={asServiceRole:{entities:{CadCounter:{
 filter:async()=>[counter],update:async(id,patch)=>{writes++;Object.assign(counter,patch);}
}}}};
const setup=(age,lockAge=-1)=>{writes=0;counter={id:'counter',last_source_poll_at:new Date(Date.now()-age).toISOString(),last_source_poll_status:'success',last_server_poll_at:new Date().toISOString(),ingestion_locked_until:new Date(Date.now()+lockAge).toISOString()};};
setup(20_000);let lease=await leaseContext.acquireIngestionLease(sdk,false);assert.equal(lease.reason,'server_source_sync_active');assert.equal(writes,0);assert.equal(lease.source_health.poll_at,counter.last_source_poll_at);
setup(44_000);lease=await leaseContext.acquireIngestionLease(sdk,false);assert.equal(lease.reason,'server_source_sync_active');assert.equal(writes,0);
setup(46_000);lease=await leaseContext.acquireIngestionLease(sdk,false);assert.equal(lease.token,'recovery-token');assert.equal(writes,1,'recent server finish must not prevent recovery of a stale source check');
setup(46_000,30_000);lease=await leaseContext.acquireIngestionLease(sdk,false);assert.equal(lease,null);assert.equal(writes,0,'another in-flight poll still owns the lease');
setup(20_000);lease=await leaseContext.acquireIngestionLease(sdk,true);assert.equal(lease.reason,'recent_source_poll');assert.equal(writes,0);
const workflow=JSON.parse(await readFile('base44/workflows/Ingest gractivecalls.com.jsonc','utf8'));
assert.equal(workflow.trigger.config.interval_value,5);
const waits=workflow.definition.do.map(step=>Object.values(step)[0].wait).filter(Boolean);
assert.equal(waits.length,6);assert.ok(waits.every(wait=>wait==='PT30S'));
assert.equal(workflow.definition.do.filter(step=>Object.values(step)[0].call==='invoke_backend_function').length,7);
assert.equal(waits.length*30,180,'120 seconds of cycle budget remain for function calls and scheduling overhead');
console.log('PASS: missed-cycle recovery, shared lease, fresh heartbeat skip, shortened workflow cadence');
