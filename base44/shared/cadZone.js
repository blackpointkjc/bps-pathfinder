import boundaries from './cadDistrictBoundaries.js';
const kindFor = c => {
 const agency=String(c?.agency||c?.callAgency||'').toUpperCase().trim(), source=String(c?.source||'').toLowerCase();
 if(['RPD','RFD'].includes(agency)||source==='richmond')return 'richmond-beat';
 if(['HPD','HFD'].includes(agency)||source==='henrico')return 'henrico-district';
 if(['CCPD','CCFD'].includes(agency)||source==='chesterfield')return 'chesterfield-district';
 return '';
};
const clean = v => String(v??'').trim();
const title = v => v==='CLOVERHILL'?'Clover Hill':v.replace(/\b\w+/g,x=>x[0].toUpperCase()+x.slice(1).toLowerCase());
const label = f => f.properties.kind==='richmond-beat'?f.properties.label.replace(/^(\d{3})\s*([A-Z])$/,'$1 $2'):title(f.properties.label);
const key = v => clean(v).toLowerCase().replace(/[^a-z0-9]/g,'');
const names = new Map(boundaries.features.map(f=>[f.properties.kind+'|'+key(f.properties.label),label(f)]));
function insideRing(x,y,ring){
 let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [xi,yi]=ring[i], [xj,yj]=ring[j];
  if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)inside=!inside;
 }
 return inside;
}
function insidePolygon(x,y,rings){return !!rings?.length&&insideRing(x,y,rings[0])&&!rings.slice(1).some(r=>insideRing(x,y,r));}
const features=boundaries.features.map(f=>{
 const polygons=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates;
 const bbox=[Infinity,Infinity,-Infinity,-Infinity];
 for(const p of polygons)for(const r of p)for(const [x,y] of r){bbox[0]=Math.min(bbox[0],x);bbox[1]=Math.min(bbox[1],y);bbox[2]=Math.max(bbox[2],x);bbox[3]=Math.max(bbox[3],y);}
 return {f,polygons,bbox};
});
export function lookupCallZone(latitude,longitude,kind=''){
 if(latitude==null||longitude==null||clean(latitude)===''||clean(longitude)==='')return '';
 const y=Number(latitude),x=Number(longitude);
 if(!Number.isFinite(x)||!Number.isFinite(y)||(x===0&&y===0))return '';
 for(const {f,polygons,bbox:[minX,minY,maxX,maxY]} of features){
  if(kind&&f.properties.kind!==kind||x<minX||x>maxX||y<minY||y>maxY)continue;
  if(polygons.some(p=>insidePolygon(x,y,p)))return label(f);
 }
 return '';
}
export function resolveCallZone(call){
 const kind=kindFor(call);
 const supplied=[call?.zone,call?.beat,call?.district,call?.callZone].map(clean).filter(Boolean);
 const valid=supplied.map(v=>names.get(kind+'|'+key(v.replace(/^(?:Richmond\s+Beat|Henrico\s*[—–-]|Chesterfield\s*[—–-])\s*/i,'')))).find(Boolean);
 // A real manually entered zone is retained; generic imported jurisdiction names are not zones.
 if(!kind&&supplied.length&&!/^(Richmond|Henrico|Chesterfield|unknown|unavailable|—)$/i.test(supplied[0]))return supplied[0];
 return lookupCallZone(call?.latitude,call?.longitude,kind)||valid||'';
}
export function callZoneLabel(call){const zone=resolveCallZone(call);return zone?(call?.geo_approximate===true?'≈ '+zone:zone):'Not recorded';}
