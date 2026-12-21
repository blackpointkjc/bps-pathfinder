import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';
const clean = (v:unknown,max:number) => String(v??'').trim().slice(0,max);
const services = new Set(['Armed Security','Unarmed Security','SCOP Services','Executive Protection','Event Security','Patrol Services','Private Investigations','Security Consulting','Risk Assessment','Other','']);
Deno.serve(async(req) => {
  if(req.method!=='POST')return Response.json({error:'POST required'},{status:405});
  try {
    const sdk=createClientFromRequest(req);
    const body=await req.json().catch(()=>({}));
    if(body.website)return Response.json({error:'Submission not accepted'},{status:400});
    const name=clean(body.name,150),email=clean(body.email,254).toLowerCase(),message=clean(body.message,5000);
    const service_interest=clean(body.service_interest,100);
    if(name.length<2||!/^\S+@\S+\.\S+$/.test(email)||message.length<10||!services.has(service_interest)||typeof body.sms_consent!=='boolean')
      return Response.json({error:'Complete the required contact fields and SMS preference'},{status:400});
    const event_dates=Array.isArray(body.event_dates)?[...new Set(body.event_dates.map((value:unknown)=>clean(value,10)).filter(Boolean))].slice(0,20):[];
    if(event_dates.some((value:string)=>!/^\d{4}-\d{2}-\d{2}$/.test(value)))
      return Response.json({error:'Event dates must be valid YYYY-MM-DD dates'},{status:400});
    const ip = clean(req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',')[0],100);
    const source_hash = ip ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ip)))).map(n=>n.toString(16).padStart(2,'0')).join('') : '';
    const recent=await sdk.asServiceRole.entities.ContactInquiry.filter({email},'-created_date',6).catch(()=>[]);
    if(recent.filter((row:any)=>Date.now()-new Date(row.created_date||0).getTime()<10*60*1000).length>=3)
      return Response.json({error:'Please wait before submitting another inquiry'},{status:429});
    if(source_hash){
      const recentSource=await sdk.asServiceRole.entities.ContactInquiry.filter({source_hash},'-created_date',8).catch(()=>[]);
      if(recentSource.filter((row:any)=>Date.now()-new Date(row.created_date||0).getTime()<10*60*1000).length>=5)
        return Response.json({error:'Too many requests. Please try again later.'},{status:429});
    }
    const record=await sdk.asServiceRole.entities.ContactInquiry.create({
      name,email,phone:clean(body.phone,40),company:clean(body.company,200),
      service_interest,message,sms_consent:body.sms_consent,event_dates,status:'new',notification_status:'pending',source_hash
    });
    let notification:any={};
    try{
      const response=await sdk.asServiceRole.functions.invoke('notifyNewInquiry',{inquiryId:record.id});
      notification=response?.data||response||{};
    }catch(error:any){
      notification={success:false,error:String(error?.message||error)};
      await sdk.asServiceRole.entities.ContactInquiry.update(record.id,{notification_status:'failed',notification_error:clean(notification.error,250)}).catch(()=>{});
    }
    return Response.json({success:true,inquiry_id:record.id,notification_sent:notification?.success===true,notification_provider:notification?.provider||null,notification_error:notification?.success?'':clean(notification?.error||'Email not confirmed',240)});
  }catch(error:any){
    console.error('Contact inquiry submit failure',String(error?.message||error).slice(0,250));
    return Response.json({error:'Unable to save your request. Please contact BlackPoint directly.'},{status:500});
  }
});