export const AWAY_IDLE_MS=6*60*1000;
export const ON_SCENE_IDLE_MS=2*60*1000;
// Only these statuses may trigger the officer lock screen.
// Available, Dispatch/Dispatched, Enroute, and Active must never lock.
export function isAwayStatus(status){
 const normalized=String(status||'').trim().toLowerCase().replace(/[_-]+/g,' ');
 return ['busy','out of service','on scene'].includes(normalized);
}
export function awayIdleLimit(status){
 return String(status||'').trim().toLowerCase().replace(/[_-]+/g,' ')==='on scene'
  ? ON_SCENE_IDLE_MS : AWAY_IDLE_MS;
}
// Use the original accepted device-fix timestamp, not the time a cached fix is read.
// A parked receiver continues emitting fixes; only actual movement counts.
export function awayGpsActivity(fix,now=Date.now(),status=''){
 if(!fix||fix.latitude==null||fix.longitude==null)return 0;
 const lat=Number(fix.latitude),lng=Number(fix.longitude),at=Number(fix.timestamp);
 if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180||(lat===0&&lng===0))return 0;
 if(Number(fix.speed||0)<5)return 0;
 const limit=awayIdleLimit(status);
 return Number.isFinite(at)&&at>0&&at<=now&&now-at<limit?at:0;
}
export function awayIdleExpired(lastInput,lastGps,now=Date.now(),status=''){
 return now-Math.max(lastInput||0,lastGps||0)>=awayIdleLimit(status);
}
export function awayTransition(state,status,now,gpsAt=0){
 const eligible=isAwayStatus(status);
 const gpsActive=gpsAt>0&&gpsAt<=now&&now-gpsAt<awayIdleLimit(status);
 // A status change starts a fresh inactivity window; it never locks immediately.
 return {eligible,locked:false,status,lastActivity:now,gpsActive};
}
