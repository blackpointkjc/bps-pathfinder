import {offlinePut,offlineList,offlineDelete} from './offlineWork.js';
const runs=new Map();
const keyFor=(owner,id)=>owner+':qr-scan:'+id;
export async function stageQRScan(owner,data,storage=offlinePut){
 if(!owner||!data?.client_scan_id||!data?.scanned_at)throw new Error('Sign in before saving a patrol scan.');
 const item={key:keyFor(owner,data.client_scan_id),owner,kind:'qr-scan',updatedAt:Date.now(),data:{...data}};
 await storage(item);
 return {...item.data,id:item.data.client_scan_id,pending_sync:true};
}
export async function readPendingQRScans(owner,list=offlineList){
 const rows=await list(owner,'qr-scan');
 return rows.map(item=>({...item.data,id:item.data.client_scan_id,pending_sync:true}));
}
export function mergeQRScanRows(saved,pending){
 const all=new Map();
 for(const scan of [...(pending||[]),...(saved||[])]){const key=scan.client_scan_id||scan.id;if(key)all.set(key,{...scan,id:key});}
 return [...all.values()].sort((a,b)=>String(b.scanned_at).localeCompare(String(a.scanned_at)));
}
const siteName=value=>String(value||'').split(': ')[0].split(' - ')[0].trim().toLowerCase();
export async function verifyQueuedQRShift(api,data){
 if(!['success','duplicate'].includes(data.scan_status))return data;
 let shift=null;
 if(data.shift_id){try{shift=await api.entities.TimeEntry.get(data.shift_id);}catch(error){if(Number(error?.status||error?.response?.status)!==404)throw error;}}
 const scanned=Date.parse(data.scanned_at),start=Date.parse(shift?.clock_in),end=shift?.clock_out?Date.parse(shift.clock_out):Infinity;
 if(!shift||String(shift.officer_email||'').toLowerCase()!==String(data.officer_email||'').toLowerCase()||!(scanned>=start&&scanned<=end)||siteName(shift.location)!==siteName(data.property_site))return {...data,scan_status:'outside_property',duplicate_flag:false};
 return data;
}
export function syncQueuedQRScans(api,owner,{list=offlineList,remove=offlineDelete,online=()=>navigator.onLine,locks=typeof navigator!=='undefined'?navigator.locks:null}={}){
 if(!owner||!online())return Promise.resolve({synced:0,records:[]});
 if(runs.has(owner))return runs.get(owner);
 const run=async()=>{
  const pending=(await list(owner,'qr-scan')).sort((a,b)=>String(a.data.scanned_at).localeCompare(String(b.data.scanned_at)));
  if(!pending.length)return {synced:0,records:[]};
  const me=await api.auth.me();
  if(me.id!==owner)throw new Error('Sign in as the officer who recorded these scans to sync.');
  const records=[];
  for(const item of pending){
   // Check for a prior successful submission before retrying a failed connection.
   const existing=await api.entities.QRScanEvent.filter({client_scan_id:item.data.client_scan_id,created_by_id:owner},'-created_date',1);
   let record=existing?.[0];
   if(!record){
    // Validate the original shift at the original scan time, never the reconnect
    // time. GPS and scan timestamps remain untouched by synchronization.
    const payload=await verifyQueuedQRShift(api,item.data);
    record=await api.entities.QRScanEvent.create(payload);
   }
   if(!record?.id)throw new Error('Server has not confirmed this scan.');
   records.push(record);await remove(item.key);
  }
  return {synced:records.length,records};
 };
 const promise=(locks?locks.request('pathfinder-qr-sync:'+owner,run):run()).finally(()=>runs.delete(owner));
 runs.set(owner,promise);return promise;
}
