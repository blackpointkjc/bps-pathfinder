// Optional audit metadata must never prevent saving an otherwise valid summons.
export async function lookupSummonsAuditIP(fetcher=globalThis.fetch,timeoutMs=2500){
 const controller=new AbortController();
 let timer;
 try{
  const timeout=new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve('Unknown');},timeoutMs);});
  const request=Promise.resolve().then(async()=>{
   const response=await fetcher('https://api.ipify.org?format=json',{signal:controller.signal});
   if(!response.ok)return 'Unknown';
   const result=await response.json();
   return typeof result?.ip==='string'&&result.ip.trim()?result.ip:'Unknown';
  }).catch(()=> 'Unknown');
  return await Promise.race([request,timeout]);
 }finally{clearTimeout(timer);}
}

const numericFields=['defendant_height_ft','defendant_height_in','defendant_weight','fine_110_201','fine_114_129_237_civil','fine_460_fixed_traffic','fine_461_misdemeanor','fine_462_drugs'];

// Structured legal fields are submitted as entered, without any AI processing.
export async function saveSummonsRecord({data,editingSummons,generateNumber,create,update,getIP=lookupSummonsAuditIP}){
 const ipAddress=await Promise.resolve().then(()=>getIP()).catch(()=> 'Unknown');
 const payload={...data,officer_ip_address:ipAddress||'Unknown'};
 if(editingSummons?.id)return update(editingSummons.id,{...payload,summons_number:editingSummons.summons_number});
 for(const field of numericFields)payload[field]=data[field]?parseFloat(data[field]):undefined;
 return create({...payload,summons_number:generateNumber()});
}
