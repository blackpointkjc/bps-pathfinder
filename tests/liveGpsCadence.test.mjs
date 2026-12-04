import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(f,'utf8');
test('live location cadence is faster than movement history without bypassing throttling',()=>{
 const tracker=read('src/components/BackgroundLocationTracker.jsx'),hub=read('src/lib/officerLocationHub.js');
 assert.match(tracker,/livePushIntervalMs = moving \? 10000 : 20000/);
 assert.match(hub,/GPS_PUBLISH_MIN_MS = 10 \* 1000/);
 assert.match(tracker,/record_history: historyDue/);
 assert.match(tracker,/uploadInFlightRef.current \|\| now < rateLimitBackoffUntilRef.current/);
 assert.match(hub,/api_rate_limit_cooldown/);
 assert.match(read('src/pages/Navigation.jsx'),/}, 45000\);\n        window.addEventListener\('bps-operational-resume', recoverUnits\)/);
});
test('delayed GPS event cannot move an officer back to an older reported position',()=>{
 const source=read('src/lib/officerLocationHub.js');
 const fn=source.slice(source.indexOf('function realtimeOfficerRecord'),source.indexOf('function applyRealtimeEventToSnapshotCache')).replace('export function','function');
 const apply=new Function('scrubUnitLocation',fn+';return applyOfficerLocationEvent;')(x=>x);
 const rows=[{id:'u',active_officer_id:'a',latitude:37.5,longitude:-77.5,gps_updated_at:'2026-12-04T04:50:20Z',tracking_session_key:'session'}];
 const older={type:'update',id:'a',data:{latitude:37.4,longitude:-77.4,gps_updated_at:'2026-12-04T04:50:10Z',tracking_session_key:'session'}};
 assert.equal(apply(rows,older)[0].latitude,37.5);
 const newer={...older,data:{...older.data,latitude:37.6,gps_updated_at:'2026-12-04T04:50:30Z'}};
 assert.equal(apply(rows,newer)[0].latitude,37.6);
 assert.equal(apply(rows,{...older,data:{...older.data,latitude:null,live_location_hidden:true}})[0].latitude,null);
 assert.match(source,/for\(const \[id,entry\] of latestPositionEvents\)/);
});
