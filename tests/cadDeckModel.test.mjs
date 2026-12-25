import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCadDeck,deckQueue,deckAssignedUnits} from '../src/lib/cadDeckModel.js';
const at=new Date().toISOString();
const row=(id,priority,status='New',extra={})=>({id,incident:id,priority,status,time_received:at,...extra});
const priority=call=>call.priority;
test('live incident deck separates verified property pending, active agency calls and history, prioritizes P1',()=>{
 const pending1=row('property-p1','critical'),pending2=row('property-p2','high'),agency=row('agency','critical'),assigned=row('assigned','medium','Dispatched',{assigned_units:['u1']}),old=row('closed','low','Cleared'),stale=row('closed','medium');
 const units=[{id:'u1',unit_number:'101',session_active:true,status:'Available'}, {id:'u2',unit_number:'102',session_active:false,status:'Available'}, {id:'u3',unit_number:'103',session_active:true,status:'Busy'}];
 const deck=buildCadDeck([pending2,agency,assigned,pending1,stale],[old],new Set(['property-p1','property-p2','assigned','closed']),units,priority);
 assert.deepEqual(deck.pending.map(c=>c.id),['property-p1','property-p2']);
 assert.deepEqual(deck.agency.map(c=>c.id),['agency']);
 assert.equal(deck.live.length,4);assert.equal(deck.urgent.length,3);
 assert.deepEqual(deck.roster.map(u=>u.id),['u1','u3']);assert.equal(deck.unitSummary.ready,1);
 const property=deckQueue(deck,'property','all','',priority);
 assert.deepEqual(property.map(g=>g.rows.map(c=>c.id)),[['property-p1','property-p2'],['assigned'],['closed']]);
 assert.equal(deckQueue(deck,'all','urgent','',priority).flatMap(g=>g.rows).length,3);
 assert.equal(deckQueue(deck,'agency','pending','',priority).flatMap(g=>g.rows).length,0);
 assert.equal(deckQueue(deck,'property','all','closed',priority).flatMap(g=>g.rows)[0].id,'closed');
 assert.deepEqual(deckAssignedUnits(assigned,units),[{id:'u1',label:'Unit 101'}]);
});
test('a property history error or empty live feed cannot manufacture incidents or unit identities',()=>{
 const deck=buildCadDeck([],[],new Set(),[],priority);
 assert.equal(deck.live.length,0);assert.equal(deck.pending.length,0);assert.equal(deck.roster.length,0);
 assert.match(deckAssignedUnits({assigned_units:['missing']},[])[0].label,/identity unavailable/);
});
