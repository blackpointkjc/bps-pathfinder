import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {captureQrFix,snapshotQrFix,scanCoordinates,scanPin,scanGpsLabel,mappedScanRows,scanPointGroups} from '../src/lib/qrScanLocation.js';
import {stageQRScan,mergeQRScanRows,syncQueuedQRScans,verifyQueuedQRShift} from '../src/lib/qrScanOutbox.js';
import {readQRReportScans,applyQRScanReportEvent} from '../src/lib/qrReportScans.js';
test('exact scan location is frozen at camera decode and is never replaced by later movement',async()=>{
 const now=Date.now(),fix={latitude:37.5,longitude:-77.4,accuracy:7,timestamp:now,sensor_timestamp:now,source:'browser_geolocation'};
 let calls=0;
 const captured=await captureQrFix(now,fix,async()=>{calls++;return {...fix,latitude:37.7,longitude:-77.5};});
 fix.latitude=38;fix.longitude=-79;
 assert.equal(calls,0);assert.equal(captured.gps_latitude,37.5);assert.equal(captured.gps_longitude,-77.4);
 assert.equal(captured.gps_captured_at,new Date(now).toISOString());assert.equal(captured.gps_capture_status,'captured');
});
test('stale and missing GPS do not produce fake pins; low accuracy is labeled',async()=>{
 const now=Date.now(),fix={latitude:37.5,longitude:-77.4,accuracy:10,timestamp:now,sensor_timestamp:now-60000};
 assert.equal(snapshotQrFix(fix,now),null);
 assert.equal(snapshotQrFix({...fix,sensor_timestamp:now+6000},now),null);
 assert.deepEqual(await captureQrFix(now,fix,()=>Promise.reject(Error('GPS disabled'))),{gps_capture_status:'unavailable'});
 for(const point of [[null,-77.4],[37.5,null],['',-77.4],[91,-77.4],[0,0]])assert.equal(scanCoordinates(...point),null);
 assert.deepEqual(scanCoordinates(0,-77.4),{lat:0,lng:-77.4});
 const approx=snapshotQrFix({...fix,sensor_timestamp:now,accuracy:150},now);
 assert.equal(approx.gps_capture_status,'low_accuracy');assert.match(scanGpsLabel(approx),/Approximate GPS/);
 const legacy={gps_latitude:37.5,gps_longitude:-77.4};assert.equal(scanPin(legacy).quality,'legacy');
 assert.equal(scanPin({...legacy,gps_capture_status:'unavailable'}),null);
});
test('each stored event is represented, same coordinates share one marker instead of invented offsets',()=>{
 const base={gps_latitude:37.5,gps_longitude:-77.4,scanned_at:'2026-12-25T12:00:00Z'};
 const scans=[{...base,id:'a',scan_status:'success'},{...base,id:'b',scan_status:'duplicate'},{...base,id:'c',scan_status:'outside_property'},{id:'d',scan_status:'success'}];
 const all=mappedScanRows(scans),client=mappedScanRows(scans,{client:true});
 const groups=scanPointGroups(all);assert.equal(groups.length,1);assert.equal(groups[0].scans.length,3);assert.equal(groups[0].lat,37.5);
 assert.equal(all.filter(s=>!s.pin).length,1);assert.equal(client.length,3);assert.ok(!client.some(s=>s.id==='c'));
});
test('queued scan survives offline and synchronizes original coordinates, timestamp and shift once',async()=>{
 const scanned='2026-12-25T13:00:00.000Z',data={client_scan_id:'qr-one',officer_email:'officer@example.test',shift_id:'shift',property_site:'Test site',scan_status:'success',scanned_at:scanned,gps_latitude:37.5,gps_longitude:-77.4,gps_captured_at:scanned};
 const rows=[],saved=[];let online=false,creates=0;
 const store=async row=>rows.push(structuredClone(row));
 const pending=await stageQRScan('owner',data,store);assert.equal(pending.pending_sync,true);
 const list=async()=>rows.slice(),remove=async key=>rows.splice(rows.findIndex(x=>x.key===key),1);
 const api={auth:{me:async()=>({id:'owner'})},entities:{TimeEntry:{get:async()=>({id:'shift',officer_email:data.officer_email,location:'Test site',clock_in:'2026-12-25T12:00:00Z',clock_out:'2026-12-25T14:00:00Z'})},QRScanEvent:{filter:async q=>saved.filter(x=>x.client_scan_id===q.client_scan_id),create:async row=>{creates++;const result={...row,id:'server',created_by_id:'owner'};saved.push(result);return result;}}}};
 const options={list,remove,online:()=>online,locks:null};
 assert.equal((await syncQueuedQRScans(api,'owner',options)).synced,0);
 assert.equal(rows.length,1);data.gps_latitude=39;data.scanned_at='2026-12-26T13:00:00Z';
 online=true;
 const result=await syncQueuedQRScans(api,'owner',options);
 assert.equal(result.records[0].gps_latitude,37.5);assert.equal(result.records[0].scanned_at,scanned);
 assert.equal(result.records[0].gps_captured_at,scanned);assert.equal(result.records[0].scan_status,'success');assert.equal(rows.length,0);
 // Simulate an uncertain previous response and retry with same identifier.
 await stageQRScan('owner',pending,store);
 await syncQueuedQRScans(api,'owner',options);assert.equal(creates,1);
 const merged=mergeQRScanRows(saved,[pending]);assert.equal(merged.length,1);assert.equal(merged[0].pending_sync,undefined);
 const invalid=await verifyQueuedQRShift(api,{...pending,scanned_at:'2026-12-25T15:00:00Z'});
 assert.equal(invalid.scan_status,'outside_property');assert.equal(invalid.gps_latitude,37.5);
});
test('only the same officer can synchronize; report collection follows all pages and filter scope',async()=>{
 const pending=[{key:'k',data:{client_scan_id:'qr-other'}}];
 await assert.rejects(()=>syncQueuedQRScans({auth:{me:async()=>({id:'wrong'})}},'owner2',{list:async()=>pending,remove:async()=>{},online:()=>true,locks:null}),/officer/);
 const reads=[];
 const result=await readQRReportScans({entities:{QRScanEvent:{filter:async(q,o)=>{reads.push([q,o]);return {items:[{id:'first'}],next_cursor:'n'};},list:async(o)=>{reads.push(o);return {items:[{id:'second'}],next_cursor:null};}}}},{scanned_date:'2026-12-25',property_site:{$in:['site']}});
 assert.deepEqual(result.map(s=>s.id),['first','second']);assert.deepEqual(reads[1],{cursor:'n',limit:500});
 const allow=s=>s.property_site==='site';
 assert.deepEqual(applyQRScanReportEvent([{id:'scan',property_site:'site'}],{type:'update',data:{id:'scan',property_site:'other'}},allow),[]);
 assert.deepEqual(applyQRScanReportEvent([],{type:'create',data:{id:'private',property_site:'other'}},allow),[]);
 assert.equal(applyQRScanReportEvent([],{type:'create',data:{id:'open',property_site:'site'}},allow).length,1);
});
test('scanner and both reports render the same scan map, approved GPS metadata schema is additive',()=>{
 for(const file of ['QRPatrolScan','AdminQRReports','ClientQRReports'])assert.match(readFileSync('src/pages/'+file+'.jsx','utf8'),/<QRPatrolMap/);
 const schema=JSON.parse(readFileSync('base44/entities/QRScanEvent.jsonc','utf8'));
 for(const key of ['gps_latitude','gps_longitude','gps_captured_at','gps_accuracy_m','gps_source','gps_capture_status','client_scan_id'])assert.ok(schema.properties[key]);
 assert.match(readFileSync('src/pages/QRPatrolScan.jsx','utf8'),/const scannedAt=Date.now\(\).*\n.*captureQrFix/);
 assert.match(readFileSync('src/pages/ClientQRReports.jsx','utf8'),/action:'qr_scans'/);
 assert.match(readFileSync('base44/functions/getClientOfficerDirectory/entry.ts','utf8'),/sites\.has\(siteKey\(s\.property_site\)\)/);
});
