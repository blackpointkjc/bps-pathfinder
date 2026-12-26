// A patrol scan captures evidence, not a live tracking position. Never substitute
// a property centre, checkpoint address, or later synchronization position.
export const QR_FIX_MAX_AGE_MS=10000;
export const QR_FIX_WAIT_MS=5000;
export const QR_PRECISE_METERS=100;
const numeric=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value));
export function scanCoordinates(latitude,longitude){
 if(!numeric(latitude)||!numeric(longitude))return null;
 const lat=Number(latitude),lng=Number(longitude);
 return Math.abs(lat)<=90&&Math.abs(lng)<=180&&!(lat===0&&lng===0)?{lat,lng}:null;
}
export function snapshotQrFix(fix,scannedAt){
 const point=scanCoordinates(fix?.latitude,fix?.longitude);
 const observed=Number(fix?.timestamp),sensor=Number(fix?.sensor_timestamp)||observed;
 const accuracy=numeric(fix?.accuracy)?Number(fix.accuracy):null;
 if(!point||!Number.isFinite(scannedAt)||!Number.isFinite(observed)||!Number.isFinite(sensor)||sensor<scannedAt-QR_FIX_MAX_AGE_MS||sensor>scannedAt+QR_FIX_WAIT_MS||observed>scannedAt+QR_FIX_WAIT_MS||observed<scannedAt-QR_FIX_MAX_AGE_MS||accuracy===null||accuracy<0||accuracy>2000)return null;
 return {
  gps_latitude:point.lat,gps_longitude:point.lng,gps_accuracy_m:accuracy,
  gps_captured_at:new Date(sensor).toISOString(),gps_source:String(fix.source||'device'),
  gps_capture_status:accuracy<=QR_PRECISE_METERS?'captured':'low_accuracy',
 };
}
export async function captureQrFix(scannedAt,latestFix,requestFix){
 const current=snapshotQrFix(latestFix,scannedAt);
 if(current?.gps_capture_status==='captured')return current;
 if(typeof requestFix!=='function')return current||{gps_capture_status:'unavailable'};
 let timer;
 const remaining=Math.max(0,scannedAt+QR_FIX_WAIT_MS-Date.now());
 if(!remaining)return current||{gps_capture_status:'unavailable'};
 const fresh=await Promise.race([
   Promise.resolve().then(requestFix).then(fix=>snapshotQrFix(fix,scannedAt)).catch(()=>null),
   new Promise(resolve=>{timer=setTimeout(()=>resolve(null),remaining);})
 ]).finally(()=>clearTimeout(timer));
 return fresh&&(!current||fresh.gps_accuracy_m<current.gps_accuracy_m)?fresh:current||{gps_capture_status:'unavailable'};
}
export function scanPin(scan){
 if(!scan||scan.gps_capture_status==='unavailable')return null;
 const point=scanCoordinates(scan.gps_latitude,scan.gps_longitude);
 if(!point)return null;
 const accuracy=numeric(scan.gps_accuracy_m)&&Number(scan.gps_accuracy_m)>=0?Number(scan.gps_accuracy_m):null;
 return {...point,accuracy,quality:accuracy===null?'legacy':accuracy>QR_PRECISE_METERS?'low_accuracy':'captured'};
}
export function scanGpsLabel(scan){
 const pin=scanPin(scan);
 if(!pin)return 'GPS unavailable';
 if(pin.quality==='legacy')return 'GPS recorded · accuracy unknown';
 if(pin.quality==='low_accuracy')return 'Approximate GPS · ±'+Math.round(pin.accuracy)+' m';
 return 'GPS recorded · ±'+Math.round(pin.accuracy)+' m';
}
export function mappedScanRows(scans,{client=false}={}){
 return (scans||[]).filter(s=>!client||['success','duplicate'].includes(s.scan_status)).map(s=>({...s,pin:scanPin(s)})).sort((a,b)=>String(a.scanned_at||'').localeCompare(String(b.scanned_at||'')));
}
export function scanPointGroups(scans){
 const points=new Map();
 for(const scan of scans){if(!scan.pin)continue;const key=scan.pin.lat+','+scan.pin.lng;const group=points.get(key)||{key,lat:scan.pin.lat,lng:scan.pin.lng,scans:[]};group.scans.push(scan);points.set(key,group);}
 return [...points.values()];
}
