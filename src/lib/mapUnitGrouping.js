// Geographic proximity is computed from the reported locations, never from
// marker offsets or map zoom. Clustering is presentation only.
export const UNIT_GROUP_RADIUS_METERS=7.62;
export const UNIT_PAIR_OFFSET_PX=42;
const rad=x=>x*Math.PI/180;
export function unitDistanceMeters(a,b){
 const dLat=rad(b.latitude-a.latitude),dLng=rad(b.longitude-a.longitude);
 const h=Math.sin(dLat/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(dLng/2)**2;
 return 6371000*2*Math.asin(Math.sqrt(Math.min(1,h)));
}
export const mapUnitKey=u=>String(u?.id||u?.user_id||u?.officer_id||u?.officer_email||u?.email||u?.unit_number||'');
export const mapOfficerName=u=>[u.rank,u.last_name].filter(Boolean).join(' ')||u.full_name||u.officer_name||(u.self?'Your unit':'Officer');
const eligible=u=>u&&u.live_location_hidden!==true&&(u.self||u.session_active===true||u.presence_online===true||u.map_visible===true)&&u.latitude!=null&&u.longitude!=null&&String(u.latitude).trim()!==''&&String(u.longitude).trim()!==''&&Number.isFinite(Number(u.latitude))&&Number.isFinite(Number(u.longitude))&&Math.abs(Number(u.latitude))<=90&&Math.abs(Number(u.longitude))<=180&&!(Number(u.latitude)===0&&Number(u.longitude)===0);
export function groupMapUnits(rows=[],radius=UNIT_GROUP_RADIUS_METERS){
 const unique=new Map();
 for(const row of rows){
  if(!eligible(row))continue;
  const key=mapUnitKey(row);if(!key)continue;
  const existing=unique.get(key);
  if(!existing||row.self)unique.set(key,row);
 }
 const sorted=[...unique.values()].sort((a,b)=>String(a.unit_number||'').localeCompare(String(b.unit_number||''),undefined,{numeric:true})||mapUnitKey(a).localeCompare(mapUnitKey(b)));
 const groups=[];
 for(const unit of sorted){
  // Complete-link groups avoid chaining officers who are not actually nearby.
  const group=groups.find(g=>g.members.every(member=>unitDistanceMeters(member,unit)<=radius));
  if(group)group.members.push(unit);
  else groups.push({members:[unit]});
 }
 return groups.map(g=>{
  const members=g.members, count=members.length;
  return {id:'units:'+members.map(mapUnitKey).join('|'),members,count,latitude:members.reduce((sum,u)=>sum+Number(u.latitude),0)/count,longitude:members.reduce((sum,u)=>sum+Number(u.longitude),0)/count};
 });
}
export function mapUnitPresentation(groups){
 return groups.flatMap(g=>g.count>=3?[{...g,unit:null,offset:0,kind:'group'}]:g.members.map((unit,i)=>({...g,unit,kind:g.count===2?'pair':'single',offset:g.count===2?(i===0?-UNIT_PAIR_OFFSET_PX:UNIT_PAIR_OFFSET_PX):0,latitude:g.count===2?g.latitude:Number(unit.latitude),longitude:g.count===2?g.longitude:Number(unit.longitude)})));
}

// Shared screen-size curve. Keep unit numbers readable at city scale without
// covering several blocks; preserve full-size vehicles at street level.
export const UNIT_ZOOM_STOPS=[[10,.28],[12,.38],[14,.55],[16,.78],[18,1],[19,1.15]];
export function unitZoomScale(zoom){
 const z=Number(zoom)||16;
 for(let i=1;i<UNIT_ZOOM_STOPS.length;i++){
  const [a,x]=UNIT_ZOOM_STOPS[i-1],[b,y]=UNIT_ZOOM_STOPS[i];
  if(z<=b)return x+(y-x)*Math.max(0,(z-a)/(b-a));
 }
 return UNIT_ZOOM_STOPS.at(-1)[1];
}
export const unitZoomExpression=(factor=1)=>['interpolate',['linear'],['zoom'],...UNIT_ZOOM_STOPS.flatMap(([z,s])=>[z,s*factor])];
export const unitZoomOffset=(x,y)=>['interpolate',['linear'],['zoom'],...UNIT_ZOOM_STOPS.flatMap(([z,s])=>[z,['literal',[x*s,y*s]]])];
export const NAVIGATION_PATROL_ZOOM=16.5;
