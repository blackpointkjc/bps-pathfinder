import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isVisibleActiveCall} from '../base44/functions/_shared/callFeedPolicy.js';
import {buildCadDeck} from '../src/lib/cadDeckModel.js';
const now=Date.now();
const stale={id:'stale',agency:'RPD',source:'richmond',incident:'Service call',location:'100 EXAMPLE ST',status:'On Scene',time_received:new Date(now-277*3600000).toISOString(),pathfinder_property_alert:true};
test('old imported property alert is not proof of an open agency incident, even while a poll has incomplete agency coverage',()=>{
 assert.equal(isVisibleActiveCall(stale,now),false);
 assert.equal(isVisibleActiveCall({...stale,pathfinder_source_active:true},now),true);
 assert.equal(isVisibleActiveCall({...stale,pathfinder_assignment_unit_ids:['officer']},now),true);
 assert.equal(isVisibleActiveCall({...stale,pathfinder_source_absent:true,pathfinder_assignment_unit_ids:['officer']},now),true);
 assert.equal(isVisibleActiveCall({...stale,source:'dispatch_manual'},now),true);
 assert.equal(isVisibleActiveCall({...stale,time_received:new Date(now-60000).toISOString()},now),true);
});
test('history cannot resurrect an open-looking incident missing from live CAD',()=>{
 const recent={...stale,time_received:new Date(now-6*3600000).toISOString()};
 const deck=buildCadDeck([], [recent], new Set(['stale']));
 assert.equal(deck.property.length,0);
 assert.equal(deck.pending.length,0);
 const closed={...recent,status:'Cleared'};
 assert.equal(buildCadDeck([], [closed], new Set(['stale'])).property.length,1);
});
test('production closure sweeps old source-absent rows and preserves live source and officer links',()=>{
 const source=readFileSync('base44/functions/ingestGractivecalls/entry.ts','utf8');
 assert.match(source,/const isMissing=row=>isFreshLivePropertyCall\(row\)&&canCloseMissingAgencyCall\(row,confirmedAgencies\)&&!liveKeys.has\(externalKey\(row\)\)&&!liveKeys.has\(legacyKey\(row\)\)/);
 assert.match(source,/time_received:\{\$lt:nowCutoff\}/);
 assert.match(source,/disappeared.push\(\.\.\.repair\)/);
 assert.match(source,/cachedSessions.some\(item=>String\(item.current_call_id\)===String\(row.id\)\)/);
 assert.match(source,/observed_at:sourceObservedAt/);
 assert.match(source,/Date.now\(\)-Date.parse\(row.observed_at\|\|''\)<=5\*60000/);
 const backend=readFileSync('base44/functions/getActiveDispatchCalls/entry.ts','utf8');
 assert.match(backend,/\(!imported && call.pathfinder_property_alert===true\)/);
});
