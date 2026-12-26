type Fix={lat:number;lng:number;accuracy:number;at:number};
const distance=(a:Fix,b:Fix)=>{const r=Math.PI/180,dlat=(b.lat-a.lat)*r,dlng=(b.lng-a.lng)*r;const q=Math.sin(dlat/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dlng/2)**2;return 6371000*2*Math.asin(Math.sqrt(Math.min(1,q)));};
const valid=(f:Fix)=>f&&Number.isFinite(f.lat)&&Number.isFinite(f.lng)&&Math.abs(f.lat)<=90&&Math.abs(f.lng)<=180&&!(f.lat===0&&f.lng===0);
export function gpsResponseProgress(previous:Fix,current:Fix,target:Fix,assignedAt:number,status:string,approximate:boolean){
 if(approximate||!valid(previous)||!valid(current)||!valid(target)||!Number.isFinite(assignedAt)||previous.at<assignedAt||current.at<=previous.at||current.at-previous.at>120000||current.at-previous.at<3000||!(previous.accuracy>0&&previous.accuracy<=35&&current.accuracy>0&&current.accuracy<=35))return null;
 const before=distance(previous,target),after=distance(current,target),travel=distance(previous,current),elapsed=(current.at-previous.at)/1000;
 if(travel/elapsed>55)return null;
 const approaching=before-after>Math.max(18,(previous.accuracy+current.accuracy)/2)&&travel>Math.max(18,(previous.accuracy+current.accuracy)/2);
 // Two reliable fixes inside the geofence, or a verified approach into it.
 const arrived=current.accuracy<=25&&after<=40&&((previous.accuracy<=25&&before<=40)||approaching);
 if(arrived)return {status:'on_scene',approaching,distance:after};
 if(approaching&&status!=='enroute')return {status:'enroute',approaching,distance:after};
 return null;
}
