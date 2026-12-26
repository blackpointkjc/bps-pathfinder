// Reports use the same scan records as the scanner; no second location table.
export async function readQRReportScans(api,query){
 const result=[],seen=new Set();let cursor=null;
 for(let page=0;page<40;page++){
  const res=cursor?await api.entities.QRScanEvent.list({cursor,limit:500}):await api.entities.QRScanEvent.filter(query,{sort:'-created_date',limit:500});
  if(Array.isArray(res)){
   // Legacy positional SDK return shape.
   if(page!==0)throw new Error('Patrol report page did not return its continuation.');
   if(res.length<500)return res;
   const rows=[...res];
   for(let skip=500;skip<20000;skip+=500){
    const part=await api.entities.QRScanEvent.filter(query,'-created_date',500,skip);
    if(!Array.isArray(part))throw new Error('Patrol scan records could not be loaded.');
    rows.push(...part);if(part.length<500)return rows;
   }
   throw new Error('Too many scans for this date. Narrow the report filters.');
  }
  if(!Array.isArray(res?.items))throw new Error('Patrol scan records could not be loaded.');
  for(const row of res.items){if(!seen.has(row.id)){seen.add(row.id);result.push(row);}}
  if(!res.next_cursor)return result;
  if(res.next_cursor===cursor)throw new Error('Patrol report pagination stalled.');
  cursor=res.next_cursor;
 }
 throw new Error('Too many scans for this date. Narrow the report filters.');
}
export function applyQRScanReportEvent(rows,event,allow){
 const old=rows||[];
 const id=event.data?.id||event.id;
 if(!id)return old;
 if(event.type==='delete')return old.filter(s=>s.id!==id);
 if(!['create','update'].includes(event.type)||!event.data)return old;
 const remaining=old.filter(s=>s.id!==id);
 return allow(event.data)?[event.data,...remaining].sort((a,b)=>String(b.scanned_at).localeCompare(String(a.scanned_at))):remaining;
}
