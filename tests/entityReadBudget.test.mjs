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
