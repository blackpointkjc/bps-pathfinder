export const AWAY_IDLE_MS=120000;
export function isAwayStatus(status){return ['out of service','busy','on scene'].includes(String(status||'').trim().toLowerCase().replace(/[_-]+/g,' '));}
// Use the original accepted device-fix timestamp, not the time a cached fix is read.
// A parked receiver continues emitting fixes; only actual movement counts.
export function awayGpsActivity(fix,now=Date.now()){
 if(!fix||fix.latitude==null||fix.longitude==null)return 0;
 const lat=Number(fix.latitude),lng=Number(fix.longitude),at=Number(fix.timestamp);
 if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180||(lat===0&&lng===0))return 0;
 if(Number(fix.speed||0)<5)return 0;
 return Number.isFinite(at)&&at>0&&at<=now&&now-at<AWAY_IDLE_MS?at:0;
}
export function awayIdleExpired(lastInput,lastGps,now=Date.now()){
 return now-Math.max(lastInput||0,lastGps||0)>=AWAY_IDLE_MS;
}
export function awayTransition(state,status,now,gpsAt=0){
 const eligible=isAwayStatus(status);
 const gpsActive=gpsAt>0&&gpsAt<=now&&now-gpsAt<AWAY_IDLE_MS;
 return {eligible,locked:eligible&&!gpsActive&&(!state.eligible||state.status!==status||state.locked),status,lastActivity:now};
}
