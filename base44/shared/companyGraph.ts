import {classifyGraphFailure, hasMailSend, isRetryableGraphStatus, MAIL_SEND_PERMISSION} from './mailDeliveryPolicy.ts';

const GRAPH='https://graph.microsoft.com/v1.0';
const env=name=>Deno.env.get(name)||'';
let cached=null;

/** A Graph failure that carries the machine-readable reason the caller must persist. */
export class GraphMailError extends Error {
  code:string;
  status:number;
  retryable:boolean;
  roles:string[];
  constructor(message:string,{code='graph_error',status=0,retryable=false,roles=[]}:any={}){
    super(message);
    this.name='GraphMailError';
    this.code=code;
    this.status=status;
    this.retryable=retryable;
    this.roles=roles;
  }
}

export function companyGraphConfig(){
 return {tenant:env('GRAPH_TENANT_ID')||env('MICROSOFT_TENANT_ID')||env('IA_GRAPH_TENANT_ID')||'07f32330-fc73-4d73-a835-e9c47ba798c7',
 client:env('GRAPH_CLIENT_ID')||env('MICROSOFT_CLIENT_ID')||env('IA_GRAPH_CLIENT_ID'),
 secret:env('GRAPH_CLIENT_SECRET')||env('MICROSOFT_CLIENT_SECRET')||env('IA_GRAPH_CLIENT_SECRET'),
 sender:env('GRAPH_SENDER_EMAIL')||'management@blackpointkjc.com'};
}
function rolesFromToken(token){
 try{const part=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(atob(part)).roles||[];}catch{return [];}
}
export async function companyGraphHealth(){
 const cfg=companyGraphConfig();
 if(!cfg.client||!cfg.secret)return {configured:false,mail_send_granted:false,error:'Company Graph application credentials are missing.'};
 try{const result=await getCompanyGraphAuthorization();return {configured:true,mail_send_granted:hasMailSend(result.roles),roles:result.roles,sender:cfg.sender};}
 catch(error){return {configured:true,mail_send_granted:false,error:error.message};}
}
async function getCompanyGraphAuthorization(){
 if(cached&&cached.expires>Date.now()+120000)return cached;
 const cfg=companyGraphConfig();
 if(!cfg.client||!cfg.secret)throw new GraphMailError('Company Graph application credentials are missing. Configure GRAPH_CLIENT_ID and GRAPH_CLIENT_SECRET (or the existing IA_GRAPH credentials).',{code:'credentials_missing'});
 let response;
 try{
  response=await fetch('https://login.microsoftonline.com/'+encodeURIComponent(cfg.tenant)+'/oauth2/v2.0/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:cfg.client,client_secret:cfg.secret,grant_type:'client_credentials',scope:'https://graph.microsoft.com/.default'}),signal:AbortSignal.timeout(12000)});
 }catch(error){
  throw new GraphMailError('Company Microsoft Graph token endpoint could not be reached: '+String(error?.message||error),{code:'token_unreachable'});
 }
 const data=await response.json().catch(()=>({}));
 if(!response.ok||!data.access_token){
  const failure=classifyGraphFailure(response.status,data);
  throw new GraphMailError('Company Microsoft Graph application authorization failed: '+failure.code+(failure.message?(' — '+failure.message):'')+'. Check the company app credential and tenant consent.',{code:'token_rejected',status:response.status});
 }
 cached={token:String(data.access_token),roles:rolesFromToken(data.access_token),expires:Date.now()+Number(data.expires_in||3600)*1000};
 return cached;
}
export async function getCompanyGraphToken(){
 const auth=await getCompanyGraphAuthorization();
 if(!hasMailSend(auth.roles)){
  // Never fall back to a personal/interactive Outlook connection: the scheduled
  // jobs must not depend on a human signing in. Report the missing grant instead.
  throw new GraphMailError('The company Graph application is authenticated but has no '+MAIL_SEND_PERMISSION+' APPLICATION permission with administrator consent. Granted application roles: '+(auth.roles.length?auth.roles.join(', '):'none')+'. Add '+MAIL_SEND_PERMISSION+' to the app registration and grant admin consent.',{code:'mail_send_not_granted',roles:auth.roles});
 }
 return auth.token;
}

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

export async function sendCompanyEmail({to,subject,body,html=false,from,replyTo}){
 const cfg=companyGraphConfig(),sender=from||cfg.sender;
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(to||'')))throw new GraphMailError('A valid email recipient is required.',{code:'invalid_recipient'});
 const payload=JSON.stringify({message:{subject:String(subject||'Pathfinder notification').slice(0,250),body:{contentType:html?'HTML':'Text',content:String(body||'')},from:{emailAddress:{address:sender,name:'BlackPoint Pathfinder'}},replyTo:[{emailAddress:{address:replyTo||sender}}],toRecipients:[{emailAddress:{address:String(to).trim()}}]},saveToSentItems:true});
 let lastError:GraphMailError|null=null;
 // A timeout is ambiguous: Graph may already have accepted the message, so it is
 // never retried. Only a definitive refusal (429/5xx, or an expired token) is.
 for(let attempt=1;attempt<=3;attempt++){
  const token=await getCompanyGraphToken();
  let response;
  try{
   response=await fetch(GRAPH+'/users/'+encodeURIComponent(sender)+'/sendMail',{method:'POST',headers:{Authorization:'Bearer '+token,'content-type':'application/json'},signal:AbortSignal.timeout(15000),body:payload});
  }catch(error){
   throw new GraphMailError('Company Graph email request did not complete: '+String(error?.message||error)+'. Delivery state is unknown; it will not be retried automatically to avoid a duplicate message.',{code:'graph_unreachable'});
  }
  if(response.status===202)return {accepted:true,provider:'microsoft_graph',request_id:response.headers.get('request-id')||'',attempts:attempt};
  const data=await response.json().catch(()=>({}));
  const failure=classifyGraphFailure(response.status,data);
  if(response.status===401)cached=null;
  lastError=new GraphMailError('Company Graph email was not accepted ('+response.status+'): '+(failure.message||failure.code)+'.',{code:response.status===401?'token_rejected':failure.code,status:response.status,retryable:isRetryableGraphStatus(response.status)||response.status===401});
  if(lastError.retryable&&attempt<3){await sleep(400*attempt);continue;}
  throw lastError;
 }
 throw lastError||new GraphMailError('Company Graph email failed.',{code:'graph_error'});
}