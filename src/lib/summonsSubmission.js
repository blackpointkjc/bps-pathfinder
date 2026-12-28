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
 const clock=String(payload.offense_time||'').match(/^(\d{1,2}):\d{2}$/);
 if(clock && Number(clock[1])<24)payload.offense_time_period=Number(clock[1])>=12?'PM':'AM';
 for(const field of numericFields){
  if(!(field in data))continue;
  const value=data[field];
  payload[field]=value===''||value==null?undefined:Number(value);
  if(payload[field]!==undefined&&!Number.isFinite(payload[field]))throw new Error('Invalid numeric summons field: '+field);
 }
 // Blank optional enum/date values are not sent as invalid options. Existing fields not shown are untouched.
 for(const field of ['court_type','defendant_sex','defendant_dl_holder','violation_county_city_town','accident_yes_no','offense_time_period','hearing_date','defendant_dob','arrest_date','summons_date']){
  if(payload[field]==='')delete payload[field];
 }
 if(editingSummons?.id)return update(editingSummons.id,{...payload,summons_number:editingSummons.summons_number});
 return create({...payload,summons_number:generateNumber()});
}
