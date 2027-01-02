import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {matchesPropertyMonitoringAddress} from '../base44/shared/propertyMonitoringAddress.js';
import {findPropertyMatch,locationToMonitoredProperty} from '../src/utils/alertUtils.js';
const site = {"id":"6a769451efe4ec45ca370b5d","site_name":"Creighton","address":"3100 Purcell Street, Richmond, VA 23223","latitude":37.5452872,"longitude":-77.400739,"active":true,"property_monitoring_enabled":true,"property_monitoring_polygon":[{"lat":37.543140491310055,"lng":-77.40020524789259},{"lat":37.54308928996331,"lng":-77.39997991821808},{"lat":37.54280724910958,"lng":-77.39962560669791},{"lat":37.5422973264115,"lng":-77.39920727052144},{"lat":37.5441004540103,"lng":-77.39504452500545},{"lat":37.54609080949589,"lng":-77.39633216755169},{"lat":37.54628700377049,"lng":-77.39710442133347},{"lat":37.54695215059274,"lng":-77.39801899281085},{"lat":37.546510372020876,"lng":-77.39870580981902},{"lat":37.54595814512421,"lng":-77.39932823773266},{"lat":37.543842653468225,"lng":-77.40139942027294},{"lat":37.543494313744574,"lng":-77.40080918690653}],"property_monitoring_boundary_type":"polygon","property_monitoring_addresses":["3100 NEWBOURNE ST"]};
const originalCall = {"id":"6b389c7707c7b2eb833030f8","location":"3100 NEWBOURNE ST","source":"richmond","source_channel":"grac_api_live+website","agency":"RPD","latitude":37.546587,"longitude":-77.400368,"incident":"DOMESTIC TROUBLE , VIOLENT","status":"On Scene","time_received":"2027-01-02T06:39:00.000Z"};
const backend = ['ingestGractivecalls','scheduledGracSync','getCallHistoryFeed'].map(name=>{
  const source=readFileSync('base44/functions/'+name+'/entry.ts','utf8');
  const start=source.indexOf('function pointInPolygon(');
  const end=source.indexOf(name==='getCallHistoryFeed'?'const PROPERTY_WINDOW_MS':'function propertyAlertFingerprint(',start);
  assert.ok(start>=0&&end>start);
  return [name,new Function('matchesPropertyMonitoringAddress','PROPERTY_MONITORING_EDGE_TOLERANCE_METERS',source.slice(start,end)+'\nreturn propertyMatch;')(matchesPropertyMonitoringAddress,100)];
});
test('missed Newbourne incident qualifies at the configured address on all ingestion/history/client paths',()=>{
  for(const [name,match] of backend){
    assert.equal(match(originalCall,{...site,property_monitoring_addresses:[]}),null,name);
    assert.equal(match(originalCall,site)?.relation,'address_override',name);
    assert.equal(match({...originalCall,location:'3100 Block of Newbourne Street'},site)?.relation,'address_override',name);
    assert.equal(match({...originalCall,latitude:null,longitude:null},site)?.relation,'address_override',name);
    assert.equal(match({...originalCall,location:'3101 NEWBOURNE ST'},site),null,name);
    assert.equal(match({...originalCall,location:'3100 NEWBOURNE AVE'},site),null,name);
    assert.equal(match({...originalCall,agency:'HPD',source:'henrico'},site),null,name);
    assert.equal(match(originalCall,{...site,active:false}),null,name);
    assert.equal(match(originalCall,{...site,property_monitoring_enabled:false}),null,name);
  }
  const property=locationToMonitoredProperty(site);
  assert.equal(findPropertyMatch(originalCall,[property])?.relation,'address_override');
  assert.equal(findPropertyMatch({...originalCall,location:'3101 NEWBOURNE ST'},[property]),null);
  assert.equal(findPropertyMatch({...originalCall,latitude:null,longitude:null},[property])?.relation,'address_override');
  assert.equal(findPropertyMatch(originalCall,[locationToMonitoredProperty({...site,active:false})]),null);
});
test('manual CAD, voice and reporting code share address policy without changing freshness rules',()=>{
  const manual=readFileSync('base44/functions/createDispatchCall/entry.ts','utf8');
  assert.match(manual,/if \(matchesPropertyMonitoringAddress\(call, location\)\) return 0/);
  for(const name of ['ingestGractivecalls','scheduledGracSync']){
    const source=readFileSync('base44/functions/'+name+'/entry.ts','utf8');
    assert.match(source,/Configured property address match/);
    assert.match(source,/isTimelyPropertyDetection/);
  }
  assert.equal(matchesPropertyMonitoringAddress({...originalCall,location:'3100 Newbourne Street, Richmond, VA 23223'},site),true);
  assert.equal(matchesPropertyMonitoringAddress({...originalCall,location:'3100 NEWBOURNE ST & 31ST ST'},site),false);
});

