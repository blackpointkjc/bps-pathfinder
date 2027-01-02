import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cadGeocodeOverride} from '../base44/shared/cadGeocodeOverride.js';
import {resolveCallZone} from '../base44/shared/cadZone.js';
const bad={location:'3100 NEWBOURNE ST',agency:'RPD',source:'richmond',latitude:37.546587,longitude:-77.400368,geo_method:'grac',geo_approximate:false,priority:'high'};
const fixed=cadGeocodeOverride(bad);
test('municipal street locator replaces erroneous GRAC coordinates without claiming building/GPS precision',()=>{
 assert.deepEqual(fixed,{latitude:37.544197482717,longitude:-77.397296330865,geo_method:'block',geo_confidence:'medium',geo_approximate:true});
 for(const location of ['3100 Newbourne Street, Richmond, VA 23223','3100 Block of Newbourne St','3100- NEWBOURNE ST','RICH: 3100 NEWBOURNE ST'])assert.deepEqual(cadGeocodeOverride({...bad,location}),fixed);
 assert.deepEqual(cadGeocodeOverride({location:'3100 Newbourne St, Richmond, Virginia'}),fixed);
 for(const location of ['3101 NEWBOURNE ST','3100 NEWBOURNE AVE','3100 NEWBOURNE ST & 31ST ST','3100 NEWBOURNE ST, HENRICO VA'])assert.equal(cadGeocodeOverride({...bad,location}),null);
 assert.equal(cadGeocodeOverride({...bad,agency:'HPD',source:'henrico'}),null);
 assert.equal(cadGeocodeOverride({location:bad.location}),null);
 assert.equal(resolveCallZone({...bad,...fixed}),'113 C');
});
test('both sync paths enforce corrected coordinates before persistence and after restoration of older coordinates',()=>{
 for(const name of ['ingestGractivecalls','scheduledGracSync']){
  const source=readFileSync('base44/functions/'+name+'/entry.ts','utf8');
  const code=source.slice(source.indexOf('function persistableCall('),source.indexOf('function changed('));
  const persist=new Function('normalizePriority','resolveCallZone','cadGeocodeOverride',code+'return persistableCall;')(()=> 'high',resolveCallZone,cadGeocodeOverride);
  const result=persist(bad);
  assert.equal(result.latitude,fixed.latitude);
  assert.equal(result.longitude,fixed.longitude);
  assert.equal(result.geo_approximate,true);
  const identity=source.slice(source.indexOf('function preserveGracIdentity('),source.indexOf('async function fetchLiveApiCalls('));
  const preserve=new Function('cadGeocodeOverride',identity+'return preserveGracIdentity;')(cadGeocodeOverride);
  const row=preserve({source_channel:'richmond_direct_live',agency:'RPD',source:'richmond'}, {...bad,source_channel:'grac_api_live'});
  assert.equal(row.latitude,fixed.latitude);
  assert.equal(row.longitude,fixed.longitude);
  assert.equal(row.geo_approximate,true);
 }
});
test('archive retains precision and manual caller provided coordinates stay authoritative',()=>{
 const history=readFileSync('base44/functions/archiveOldCalls/entry.ts','utf8');
 assert.match(history,/geo_approximate: call.geo_approximate/);
 const manual=readFileSync('base44/functions/createDispatchCall/entry.ts','utf8');
 assert.match(manual,/if \(!validCoordinates\) \{[\s\S]*?cadGeocodeOverride\(/);
});

