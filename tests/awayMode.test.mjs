import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AWAY_IDLE_MS,ON_SCENE_IDLE_MS,isAwayStatus,awayIdleLimit,awayTransition,awayGpsActivity,awayIdleExpired} from '../src/lib/awayMode.js';

test('only Busy and Out of Service use six minutes; On Scene uses two; Available/Dispatch/Enroute never lock',()=>{
 assert.equal(AWAY_IDLE_MS,360000);
 assert.equal(ON_SCENE_IDLE_MS,120000);
 for(const status of ['Available','Dispatch','Dispatched','Enroute','Active',''])assert.equal(isAwayStatus(status),false,status);
 for(const status of ['Busy','Out of Service','On Scene'])assert.equal(isAwayStatus(status),true,status);
 assert.equal(awayIdleLimit('Busy'),360000);
 assert.equal(awayIdleLimit('Out of Service'),360000);
 assert.equal(awayIdleLimit('On Scene'),120000);
 for(const status of ['Available','Dispatch','Dispatched','Enroute','Active']){
  assert.equal(awayTransition({},status,1000).eligible,false,status+' is excluded from lock');
 }
 for(const status of ['Busy','Out of Service','On Scene']){
  assert.equal(awayTransition({},status,1000).locked,false,'status changes start a fresh idle window');
 }
});

test('keyboard/mouse inactivity uses six minutes except On Scene uses two minutes',()=>{
 const start=1000000;
 for(const status of ['Busy','Out of Service']){
  assert.equal(awayIdleExpired(start,0,start+359999,status),false,status);
  assert.equal(awayIdleExpired(start,0,start+360000,status),true,status);
 }
 for(const status of ['Available','Dispatch','Dispatched','Enroute','Active'])assert.equal(isAwayStatus(status),false,status);
 assert.equal(awayIdleExpired(start,0,start+119999,'On Scene'),false);
 assert.equal(awayIdleExpired(start,0,start+120000,'On Scene'),true);
});

test('actual vehicle movement delays locking; stationary GPS updates do not',()=>{
 const now=200000;
 for(const source of ['browser_geolocation','external_serial']){
  const fix={latitude:37.5,longitude:-77.4,timestamp:now-15000,speed:12,source};
  for(const status of ['Busy','On Scene','Out of Service']){
   const gps=awayGpsActivity(fix,now,status);
   assert.ok(gps>0);
   assert.equal(awayIdleExpired(1,gps,now,status),false);
   assert.equal(awayIdleExpired(1,gps,gps+awayIdleLimit(status),status),true);
  }
 }
 const stopped={latitude:37,longitude:-77,timestamp:now,speed:0};
 assert.equal(awayGpsActivity(stopped,now,'On Scene'),0);
 assert.equal(awayGpsActivity(stopped,now,'Available'),0);
});

test('cached, invalid and future GPS fixes never extend inactivity',()=>{
 const now=200000;
 for(const fix of [null,{latitude:0,longitude:0,timestamp:now},{latitude:37,longitude:-77,timestamp:now+1},{latitude:37,longitude:-77,timestamp:1},{latitude:NaN,longitude:-77,timestamp:now}]){
  assert.equal(awayGpsActivity(fix,now,'On Scene'),0);
 }
 const fix={latitude:37,longitude:-77,timestamp:now-1000,speed:12};
 assert.equal(awayGpsActivity(fix,now+ON_SCENE_IDLE_MS,'On Scene'),0);
 assert.equal(awayGpsActivity(fix,now+AWAY_IDLE_MS,'Available'),0);
});
