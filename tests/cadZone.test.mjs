import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import map from '../base44/shared/cadDistrictBoundaries.js';
import {resolveCallZone,callZoneLabel} from '../base44/shared/cadZone.js';
assert.deepEqual(map,JSON.parse(readFileSync('src/data/cadDistrictBoundaries.json','utf8')));
assert.equal(resolveCallZone({agency:'RPD',zone:'Richmond',latitude:37.552372,longitude:-77.412331}),'113 B');
assert.equal(resolveCallZone({agency:'HPD',zone:'Henrico',latitude:37.588089,longitude:-77.426732}),'Fairfield');
assert.equal(resolveCallZone({agency:'CCPD',zone:'Chesterfield',latitude:37.31,longitude:-77.65}),'Matoaca');
assert.equal(resolveCallZone({agency:'RFD',zone:'Richmond'}),'');
assert.equal(resolveCallZone({agency:'RPD',zone:'113B'}),'113 B');
assert.equal(resolveCallZone({callAgency:'HPD',callZone:'Fairfield'}),'Fairfield');
assert.equal(resolveCallZone({agency:'HPD',latitude:37.31,longitude:-77.65}),'');
assert.equal(callZoneLabel({agency:'HPD',zone:'Henrico'}),'Not recorded');
assert.equal(callZoneLabel({agency:'RPD',zone:'113B',geo_approximate:true}),'≈ 113 B');
assert.equal(resolveCallZone({agency:'BPS',zone:'Operations 3'}),'Operations 3');
for(const name of ['ingestGractivecalls','scheduledGracSync']){
 const code=readFileSync('base44/functions/'+name+'/entry.ts','utf8');
 assert.match(code,/zone:resolveCallZone\(call\)/);
 assert.match(code,/zone:resolveCallZone\(located\)/);
}
console.log('PASS: geographic zone matching, generic zone rejection, existing property snapshot, approximation and manual zone.');
