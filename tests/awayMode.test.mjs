import {test} from 'node:test';import assert from 'node:assert/strict';import {AWAY_IDLE_MS,isAwayStatus,awayTransition} from '../src/lib/awayMode.js';
test('away mode only for standby statuses, unlock persists until idle or status changes',()=>{assert.equal(AWAY_IDLE_MS,120000);for(const s of ['Busy','On Scene','Out of Service'])assert.equal(awayTransition({},s,0).locked,true);for(const s of ['Available','Dispatched','Enroute','Dispatch'])assert.equal(isAwayStatus(s),false);assert.equal(awayTransition({eligible:true,status:'Busy',locked:false},'Busy',1).locked,false);assert.equal(awayTransition({eligible:true,status:'Busy',locked:false},'On Scene',2).locked,true);assert.equal(awayTransition({eligible:true,status:'Busy',locked:true},'Available',3).locked,false);});

test('moving GPS is activity regardless of source or standby status',async()=>{
 const {awayGpsActivity,awayIdleExpired}=await import('../src/lib/awayMode.js');
 const now=200000;
 for(const source of ['browser_geolocation','external_serial']){
  const fix={latitude:37.5,longitude:-77.4,timestamp:now-15000,speed:12,source};
  const gps=awayGpsActivity(fix,now);
  for(const status of ['Busy','On Scene','Out of Service']){
   assert.equal(awayTransition({},status,now,gps).locked,false);
   assert.equal(awayTransition({eligible:true,status,locked:true},status,now,gps).locked,false);
  }
  assert.equal(awayIdleExpired(1,gps,now),false);
  assert.equal(awayIdleExpired(1,gps,gps+AWAY_IDLE_MS),true);
  assert.equal(awayGpsActivity(fix,gps+AWAY_IDLE_MS),0);
 }
 for(const fix of [null,{latitude:0,longitude:0,timestamp:now},{latitude:37,longitude:-77,timestamp:now+1},{latitude:37,longitude:-77,timestamp:1},{latitude:NaN,longitude:-77,timestamp:now}]){
  assert.equal(awayGpsActivity(fix,now),0);
 }
});
test('continuous moving GPS keeps away mode awake and repeated cached fixes cannot extend idle time',async()=>{
 const {awayGpsActivity,awayIdleExpired}=await import('../src/lib/awayMode.js');
 const start=1000000;
 let lastGps=0;
 for(let t=start;t<start+600000;t+=15000){
  lastGps=Math.max(lastGps,awayGpsActivity({latitude:37,longitude:-77,timestamp:t,speed:12},t));
  assert.equal(awayIdleExpired(start,lastGps,t),false);
 }
 const stopped=lastGps;
 assert.equal(awayIdleExpired(start,stopped,stopped+119999),false);
 assert.equal(awayIdleExpired(start,stopped,stopped+120000),true);
 assert.equal(awayGpsActivity({latitude:37,longitude:-77,timestamp:stopped,speed:12},stopped+120000),0);
});

test('stationary receiver updates do not defeat the two-minute idle timer',async()=>{
 const {awayGpsActivity,awayIdleExpired}=await import('../src/lib/awayMode.js');
 const start=1000000;
 for(let t=start;t<=start+120000;t+=1000){
  assert.equal(awayGpsActivity({latitude:37,longitude:-77,timestamp:t,speed:0},t),0);
  assert.equal(awayIdleExpired(start,0,t),t>=start+120000);
 }
});
