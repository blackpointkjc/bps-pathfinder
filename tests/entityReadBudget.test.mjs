import {test} from 'node:test';
import assert from 'node:assert/strict';
import {entityListCost,entityBudgetWait,budgetUsed,ENTITY_BUDGET_LIMITS} from '../src/lib/entityReadBudget.js';
test('a backend list-heavy invocation consumes its estimated fanout, not one browser request',()=>{
 assert.equal(entityListCost({kind:'entity',method:'filter'}),1);
 assert.equal(entityListCost({kind:'entity',method:'get'}),0);
 assert.equal(entityListCost({kind:'function',name:'getActiveDispatchCalls'}),6);
 assert.equal(entityListCost({kind:'function',name:'getCallHistoryFeed',action:'recent_property_incidents'}),16);
 assert.equal(entityListCost({kind:'function',name:'logLocation'}),6);
});
test('background work yields before foreground and live CAD; budget opens when the oldest spend expires',()=>{
 const now=100000,history=[[now-59000,40],[now-5000,45],[now-61000,100]];
 assert.equal(budgetUsed(history,now),85);
 assert.equal(entityBudgetWait(history,6,'background',now),1050);
 assert.equal(entityBudgetWait(history,6,'foreground',now),0);
 assert.equal(entityBudgetWait(history,6,'operational',now),0);
 assert.equal(entityBudgetWait([[now-59000,125]],6,'operational',now),1050);
 assert.equal(entityBudgetWait(history,0,'background',now),0);
 assert.ok(ENTITY_BUDGET_LIMITS.operational<140);
});

test('historical property attachment IDs are batched without losing legitimate old local calls, and a throttle stops further batches',async()=>{
 const {readFileSync}=await import('node:fs');
 const {transform}=await import('esbuild');
 const source=readFileSync('base44/functions/getActiveDispatchCalls/entry.ts','utf8').replace(/^import .*;$/gm,'');
 const code=(await transform(source,{loader:'ts',format:'cjs'})).code;
 const ids=Array.from({length:910},(_,i)=>(i+1).toString(16).padStart(24,'0'));
 const alerts=ids.map(id=>({callId:id,propertyId:'property',propertyName:'Test site',callStatus:'New'}));
 const now=new Date().toISOString(), old=new Date(Date.now()-7200000).toISOString();
 const live={id:'a'.repeat(24),incident:'Service',location:'100 Example St',source:'richmond',status:'New',time_received:now};
 const retained={id:ids[900],incident:'Service',location:'101 Example St',source:'dispatch_manual',status:'New',time_received:old};
 let handler,reads=0,throttle=false,batches=[];
 const sdk={auth:{me:async()=>({id:'operator',role:'admin',is_service:true})},asServiceRole:{entities:{
  PropertyAlert:{filter:async()=>alerts},CallAssignment:{filter:async()=>[]},CadCounter:{filter:async()=>[]},
  DispatchCall:{filter:async(query,sort,limit)=>{
    reads++;
    if(query.$or)return [live];
    batches.push(query.id.$in.length);
    if(throttle)throw Object.assign(new Error('Rate limit exceeded; Retry after 2s'),{status:429});
    return query.id.$in.includes(retained.id)?[retained]:[];
  }}
 }}};
 new Function('createClientFromRequest','Deno',code)(()=>sdk,{serve:fn=>handler=fn});
 const invoke=async(scope='normal')=>await (await handler(new Request('https://example.test/cad',{method:'POST',headers:{'X-Data-Env':scope},body:'{}'}))).json();
 const response=await invoke();
 assert.deepEqual(batches,[500,410]);
 assert.equal(reads,3);
 assert.ok(response.calls.some(c=>c.id===retained.id));
 assert.ok(response.calls.some(c=>c.id===live.id));
 await invoke();
 assert.equal(reads,3);
 throttle=true;batches=[];reads=0;
 const degraded=await invoke('rate-limited-test');
 assert.deepEqual(batches,[500]);
 assert.equal(reads,2);
 assert.equal(degraded.stale,true);
 assert.ok(degraded.retry_after_ms>=9000);
 assert.ok(degraded.calls.some(c=>c.id===live.id));
});
