const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { addressHistoryPattern } from './addressHistoryMatch.js';
import { createClientFromRequest } from 'npm:@base44/sdk';
import { portalSessionState } from '../../shared/portalLoginGuard.ts';
const __limitFullAccess = (user:any) => user && String(user.id)!=='6ae7d733d4b1a647cd3e6f38' ? {...user,additional_roles:(user.additional_roles||[]).filter((role:any)=>String(role).toLowerCase()!=='full_access')} : user;
const clean = (v:any) => String(v ?? '').trim();
const timestamp = (value:any) => {
  const stamp=clean(value);
  return stamp ? Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(stamp) ? stamp : stamp+'Z') : NaN;
};
const statusOf = (row:any) => row.time_cleared || row.time_closed ? 'Cleared' : row._kind==='link' ? '' : clean(row.status || row.callStatus);
const isFixture = (row:any, incident:string) => row.is_test === true || row.is_demo === true || row.is_sample === true
  || ['test','demo','sample','false_alarm','detached'].includes(clean(row.lifecycle_status || row.status).toLowerCase())
  || /^(?:test|demo|sample|(?:test|demo|sample|training) (?:call|incident|alert))(?:[\s#:-]+\d+)?$/i.test(incident);
const rateLimited = (error:any) => Number(error?.status||error?.response?.status)===429 || /rate limit|too many requests/i.test(clean(error?.message));
Deno.serve(async req => {
 try {
  const api = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await api.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(error=>{
      if(rateLimited(error))throw error;
      return null;
    });
    if(__portalCaller && !__portalCaller.is_service){
      const session=await portalSessionState(req,api,__portalCaller);
      if(session.state==='invalid')return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
      if(session.state==='unknown'){
        if(rateLimited(session.error))throw session.error;
        return Response.json({error:'Call history session verification is temporarily unavailable.'},{status:503});
      }
    }
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await api.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || (__portalCaller.termination_date&&Date.parse(__portalCaller.termination_date)<=Date.now()) || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    api.auth.me = async () => __portalCaller;

  const user = await api.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
  if (!user) return Response.json({error:'Sign in required'}, {status:401});
  const roles = [user.role, ...(user.additional_roles || [])].map((r:any)=>String(r).toLowerCase());
  if (roles.includes('client') || roles.includes('student') || user.user_type === 'client' || user.termination_date) return Response.json({error:'Operational access required'}, {status:403});
  const allowed = roles.some(r=>['admin','officer','dispatch','supervisor','cad_access','full_access'].includes(r)) || ['officer','senior officer','corporal','sergeant','first sergeant','lieutenant','captain','major','lt colonel','lieutenant colonel','colonel'].includes(String(user.rank||'').toLowerCase());
  if (!allowed) return Response.json({error:'Operational access required'}, {status:403});
  const input = await req.json();
  let address = clean(input.address).slice(0,200);
  const propertyId = clean(input.propertyId).slice(0,80);
  if (propertyId && !address.match(/^\s*\d+[a-z]?\s+/i)) {
    const property = await api.asServiceRole.entities.Location.get(propertyId).catch(() => null);
    address = clean(property?.address || address);
  }
  const now=Date.now();
  const sinceMs=now-90*86400000;
  const since=new Date(sinceMs).toISOString();
  const pattern=addressHistoryPattern(address);
  const matcher=pattern ? new RegExp(pattern,'i') : null;
  // Apply the strict end-of-address check locally so the candidate search
  // never depends on database support for lookahead.
  const candidatePattern=pattern.split('(?=')[0];
  if(!propertyId && !pattern)return Response.json({error:'Select a numbered street address or managed property to check call history.'},{status:400});
  const excluded=new Set([input.excludeCallId,...(Array.isArray(input.excludeCallIds)?input.excludeCallIds.slice(0,6):[])].map(clean).filter(Boolean));
  const db=api.asServiceRole.entities;
  const scan=async(entity:string, query:any, kind:string, maxPages:number)=>{
    const rows:any[]=[];
    const size=150;
    try{
      for(let page=0;page<maxPages;page++){
        const batch=await db[entity].filter(query,'-created_date',size,page*size);
        if(!Array.isArray(batch))throw new Error('Invalid history response');
        rows.push(...batch.map(row=>({...row,_kind:kind})));
        if(batch.length<size)return {rows,partial:false,error:null};
      }
      return {rows,partial:true,error:null};
    }catch(error){
      return {rows,partial:true,error};
    }
  };
  const readAddress=async(entity:string,kind:string)=>{
    const date={created_date:{$gte:since}};
    const result=await scan(entity,{...date,location:{$regex:candidatePattern,$options:'i'}},kind,8);
    const status=Number((result.error as any)?.status||(result.error as any)?.response?.status);
    // Older data stores can reject regex filters. Check multiple pages and
    // keep the coverage explicitly partial when the fallback reaches its limit.
    if(result.error && !result.rows.length && !rateLimited(result.error)
      && (status===400 || status===422 || /regex|regular expression|unsupported filter/i.test(clean((result.error as any)?.message)))){
      return scan(entity,date,kind,6);
    }
    return result;
  };
  const reads:Array<{entity:string;request:ReturnType<typeof scan>}>=[];
  if(matcher)reads.push({entity:'DispatchCall',request:readAddress('DispatchCall','call')},
    {entity:'CallHistory',request:readAddress('CallHistory','history')});
  if(propertyId)reads.push(
    {entity:'PropertyAlert',request:scan('PropertyAlert',{propertyId,created_date:{$gte:since}},'property',6)},
    {entity:'PropertyCallLink',request:scan('PropertyCallLink',{property_id:propertyId,created_date:{$gte:since}},'link',6)}
  );
  const sources=await Promise.all(reads.map(async ({entity,request})=>({entity,...await request})));
  const unavailable=sources.filter(source=>source.error).map(source=>source.entity);
  if(sources.every(source=>source.error && !source.rows.length)){
    const throttled=sources.some(source=>rateLimited(source.error));
    return Response.json({error:throttled?'Call history is temporarily rate limited.':'Call history is temporarily unavailable.'},
      {status:throttled?429:503});
  }

  // Prefer the original CAD record over an alert or link, and the archived
  // disposition over an older live copy of the same incident.
  const order=['history','call','property','link'];
  const identities=new Set<string>();
  const fingerprints=new Set<string>();
  const calls:Array<{id:string;incident:string;location:string;time:string;status:string;reference:string}>=[];
  const rows=sources.flatMap(source=>source.rows).sort((a,b)=>order.indexOf(a._kind)-order.indexOf(b._kind));
  const identityKeys=(row:any)=>{
    const keys=[row.id,row.original_call_id,row.callId,row.archive_id].map(clean).filter(Boolean);
    const agency=clean(row.agency).toUpperCase();
    for(const raw of [row.agency_cad_number,row.bps_reference,row.cadNumber,row.call_number,row.call_id]){
      const ref=clean(raw).toUpperCase();
      if(/^BPS-/.test(ref))keys.push(ref);
      else if(ref && agency)keys.push(agency+':'+ref);
    }
    if(agency && row.external_call_id)keys.push(agency+':external:'+clean(row.external_call_id));
    return keys;
  };
  for(const row of rows){
    const ids=identityKeys(row);
    if(ids.some(id=>excluded.has(id)))ids.forEach(id=>excluded.add(id));
  }
  for(const row of rows){
    const incident=clean(row.callIncident||row.incident)||'Incident type unavailable';
    if(isFixture(row,incident))continue;
    const location=clean(row.callLocation||row.location||address);
    if(['history','call'].includes(row._kind) && !matcher?.test(location))continue;
    const at=timestamp(row.callTime||row.time_received||row.created_date);
    if(!Number.isFinite(at)||at<sinceMs||at>now)continue;
    const ids=identityKeys(row);
    const id=clean(row.callId||row.original_call_id||(row._kind==='link'?row.call_id:row.id));
    if(!id || ids.some(key=>excluded.has(key)))continue;
    const fingerprint=[at,incident.toLowerCase(),location.toLowerCase()].join('|');
    if(ids.some(key=>identities.has(key))||fingerprints.has(fingerprint)){
      ids.forEach(key=>identities.add(key));
      continue;
    }
    ids.forEach(key=>identities.add(key));
    fingerprints.add(fingerprint);
    calls.push({id,incident,location,time:new Date(at).toISOString(),status:statusOf(row),
      reference:clean(row.agency_cad_number||row.bps_reference||row.cadNumber||row.call_number||row.call_id)});
  }
  calls.sort((a,b)=>Date.parse(b.time)-Date.parse(a.time)||a.id.localeCompare(b.id));
  const types:Record<string,number>=Object.create(null);
  for(const call of calls)types[call.incident]=(types[call.incident]||0)+1;
  return Response.json({
    count:calls.length,calls:calls.slice(0,30),types,since,days:90,
    partial:sources.some(source=>source.partial),errors:unavailable,
    limited:sources.some(source=>source.partial&&!source.error),
    scope:propertyId?'Address matches and property-linked calls, including nearby alerts':'Address matches',
    displayed:Math.min(calls.length,30)
  });
 }catch(error){
  const throttled=rateLimited(error);
  return Response.json({error:throttled?'Call history is temporarily rate limited.':'Call history is temporarily unavailable.'},
    {status:throttled?429:500});
 }
});
