const __portalAppIdentity=(user:any)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;

import { createClientFromRequest } from 'npm:@base44/sdk';
import { portalSessionState } from '../../shared/portalLoginGuard.ts';

// Shared by the backend feed and every browser live-call consumer.
const ACTIVE_WINDOW_MS = 60 * 60 * 1000;
const TERMINAL = new Set(['cleared', 'cancelled', 'canceled', 'closed', 'completed', 'resolved']);
function callTimestamp(call:any) {
  const value = call?.time_received || call?.created_date;
  if (!value) return 0;
  const raw = String(value).trim();
  const stamp = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : raw + 'Z');
  return Number.isFinite(stamp) ? stamp : 0;
}
function isValidCallRecord(call:any) {
  if (!call || call.is_test === true || call.is_demo === true || call.is_sample === true) return false;
  const incident = String(call.incident || '').trim();
  const location = String(call.location || '').trim();
  if (!incident || !location || /<\/?(?:html|body|table|script|div)\b/i.test(incident + location)) return false;
  if (/^(?:incident(?: type)?|call type|time received|loading\.{0,3}|no (?:active )?calls(?: found)?)$/i.test(incident)) return false;
  // A record typed as Test/Demo/Sample is a placeholder, never a live incident.
  if (/^(?:test|demo|sample|testing)$/i.test(incident) || /^(?:test|demo|sample|testing)$/i.test(location)) return false;
  return !['test', 'demo', 'sample'].includes(String(call.lifecycle_status || '').toLowerCase());
}
function isVisibleActiveCall(call:any, now = Date.now()) {
  if (!isValidCallRecord(call) || call.manual_dismissed === true || call.time_cleared || call.time_closed
    || TERMINAL.has(String(call.status || '').trim().toLowerCase())) return false;
  const stamp = callTimestamp(call);
  const imported=['richmond','henrico','chesterfield'].includes(String(call.source||'').toLowerCase());
  const locallyAssigned=Array.isArray(call.pathfinder_assignment_unit_ids)&&call.pathfinder_assignment_unit_ids.length>0;
  // An old property alert or assigned_units mirror is not evidence that GRAC
  // still has this incident. A genuine outstanding local assignment is separate.
  if(imported&&call.pathfinder_source_absent===true&&!locallyAssigned)return false;
  // Public requests remain visible until a real disposition, even if
  // waiting on a dispatcher or eligible unit for more than an hour.
  const retained = call.pathfinder_source_active===true || (!imported && call.pathfinder_property_alert===true) || (Array.isArray(call.pathfinder_assignment_unit_ids)&&call.pathfinder_assignment_unit_ids.length>0) || ['public_helpme','dispatch_manual','field_initiated','CAD clone'].includes(call.source) || (call.agency==='BPS' && call.cad_number_source==='bps_internal' && !call.external_call_id) || (!imported && Array.isArray(call.assigned_units) && call.assigned_units.some((id:unknown)=>String(id||'').trim()));
  return stamp > 0 && stamp <= now + 120000 && (retained || now - stamp <= ACTIVE_WINDOW_MS);
}
// All authorized viewers share bounded server reads within this worker.
const metadataCache=new Map<string,{at:number,value:any,failed?:boolean,pending?:Promise<any>}>();
async function cachedMetadata(key:string,ttl:number,load:()=>Promise<any>,warnings:string[],label:string){
 let entry=metadataCache.get(key);
 if(entry&&Date.now()-entry.at<ttl){if(entry.failed||entry.value===null)warnings.push(label+' temporarily unavailable');return entry.value;}
 if(!entry?.pending){
  entry={at:entry?.at||0,value:entry?.value??null,failed:entry?.failed,pending:load()};
  metadataCache.set(key,entry);
 }
 try{const value=await entry.pending;entry.value=value;entry.at=Date.now();entry.failed=false;entry.pending=undefined;return value;}
 catch(error:any){entry.pending=undefined;entry.failed=true;entry.at=Date.now()-ttl+10000;warnings.push(label+' temporarily unavailable');console.warn(label,error?.message||error);if(throttledError(error)){entry.at=0;throw error;}return entry.value;}
}
const retryAfterByKey=new Map<string,number>();
const throttledError=(error:any)=>Number(error?.status||error?.response?.status)===429||/rate limit|too many requests|\b429\b/i.test(String(error?.message||error));
const retryDelay=(error:any)=>{
 const headers=error?.response?.headers;
 const value=Number(headers?.get?.('retry-after')||headers?.['retry-after']||String(error?.message||'').match(/retry after\s+(\d+(?:\.\d+)?)s/i)?.[1]||0);
 return throttledError(error) ? Math.min(120000,value>0?value*1000:8000) : 10000;
};
const readCache = new Map<string, { at:number; rows:any[]; source?:any; warnings?:string[]; stale?:boolean; pending?:Promise<any> }>();
// Only Base44 record IDs belong in an id query. Legacy CAD numbers and officer aliases are not record IDs.
const validRecordId=(value:any)=>/^[a-f0-9]{24}$/i.test(String(value||''));
const lower = (value: unknown) => String(value || '').trim().toLowerCase();
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).catch(error=>{if(Number(error?.status||error?.response?.status)===429||/rate limit|too many requests/i.test(String(error?.message)))throw error;return null;});
    if(__portalCaller && !__portalCaller.is_service){
      const session=await portalSessionState(req,base44,__portalCaller);
      if(session.state==='invalid')return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
      if(session.state==='unknown'){
        if(throttledError(session.error))throw session.error;
        return Response.json({error:'CAD session verification is temporarily unavailable'},{status:503,headers:{'Retry-After':'2'}});
      }
    }
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !['dispatch','dispatcher','officer','supervisor'].includes(lower(__portalCaller.role)) && __portalCaller.dispatch_role!==true && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const me = await base44.auth.me().then(__portalAppIdentity);
    if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const roles = new Set((me.additional_roles || []).map((role: string) => lower(role)));
    const blocked = roles.has('client') || roles.has('student') || roles.has('pending')
      || ['client', 'student', 'pending'].includes(lower(me.user_type))
      || ['client', 'student'].includes(lower(me.rank));
    if (blocked) return Response.json({ error: 'Operational access required' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const limit = Math.max(50, Math.min(500, Number(body?.limit || 100)));
    const cacheKey = (req.headers.get('Base44-App-Id') || '') + ':' + (req.headers.get('X-Data-Env') || 'prod');
    let cached = readCache.get(cacheKey);
    if (!cached || (Date.now() - cached.at >= 25000 && Date.now()>=(retryAfterByKey.get(cacheKey)||0))) {
      if(!cached&&Date.now()<(retryAfterByKey.get(cacheKey)||0))return Response.json({error:"CAD feed recovery pending",retry_after_ms:(retryAfterByKey.get(cacheKey)||0)-Date.now()},{status:503,headers:{"Retry-After":String(Math.max(1,Math.ceil(((retryAfterByKey.get(cacheKey)||0)-Date.now())/1000)))}});
      if (!cached?.pending) {
        cached = { at:cached?.at||0, rows:cached?.rows||[], source:cached?.source, warnings:cached?.warnings, stale:cached?.stale, pending:(async () => {
          // Keep unresolved verified property calls and active assignments in
          // the feed even when the original agency timestamp is over an hour old.
          const db=base44.asServiceRole.entities;
          const warnings:string[]=[];
          let throttleUntil=0;
          const optional=async(label:string,read:()=>Promise<any>)=>{if(throttleUntil){warnings.push(label+' temporarily unavailable');return null;}try{return await read();}catch(error:any){warnings.push(label+' temporarily unavailable');console.warn(label,error?.message||error);if(throttledError(error))throttleUntil=Date.now()+Math.max(10000,retryDelay(error));return null;}};
          const [alerts,assignments,counters]=await Promise.all([
            cachedMetadata(cacheKey+':properties',60000,()=>db.PropertyAlert.filter({lifecycle_status:{$nin:['resolved','false_alarm','test','inactive','closed']},is_test:{$ne:true}},'-created_date',1000),warnings,'Property alert links'),
            cachedMetadata(cacheKey+':assignments',20000,()=>db.CallAssignment.filter({status:{$nin:['cleared','cancelled','canceled','closed','completed','resolved']}},'-assigned_at',1000),warnings,'Officer attachment links'),
            cachedMetadata(cacheKey+':source',15000,()=>db.CadCounter.filter({counter_key:'dispatch_call'},'-updated_date',1),warnings,'GRAC heartbeat'),
          ]);
          // A failed metadata read must not freeze an otherwise healthy call list.
          // Reuse only previously verified links while their source is unavailable.
          const previousRows = readCache.get(cacheKey)?.rows || [];
          const previousSource = readCache.get(cacheKey)?.source;
          const propertyIds=new Set<string>((alerts||[]).filter((a:any)=>a.callId&&a.propertyId&&a.propertyId!=='public-helpme'&&!TERMINAL.has(lower(a.callStatus))).map((a:any)=>String(a.callId)));
          const propertyNames=new Map<string,Set<string>>();for(const a of alerts||[]){if(propertyIds.has(String(a.callId))&&a.propertyName){if(!propertyNames.has(String(a.callId)))propertyNames.set(String(a.callId),new Set());propertyNames.get(String(a.callId))!.add(String(a.propertyName));}}
          if (alerts === null) {
            for (const row of previousRows) {
              if (!row.pathfinder_property_alert) continue;
              propertyIds.add(String(row.id));
              propertyNames.set(String(row.id), new Set(row.pathfinder_property_names || []));
            }
          }
          const assignmentUnits=new Map<string,Set<string>>();
          for(const row of assignments||[]){if(!row.call_id||!row.unit_id||row.cleared_at||TERMINAL.has(lower(row.status)))continue;const key=String(row.call_id);if(!assignmentUnits.has(key))assignmentUnits.set(key,new Set());assignmentUnits.get(key)!.add(String(row.unit_id));}
          if (assignments === null) {
            for (const row of previousRows) {
              if (row.pathfinder_assignment_unit_ids?.length) {
                assignmentUnits.set(String(row.id), new Set(row.pathfinder_assignment_unit_ids));
              }
            }
          }
          const retainedIds=[...new Set([...propertyIds,...assignmentUnits.keys()])].filter(validRecordId);
          const counter=counters?.[0];
          const snapshot=Array.isArray(counter?.active_source_snapshot)?counter.active_source_snapshot.filter((row:any)=>!row.observed_at||Date.now()-callTimestamp({time_received:row.observed_at})<=5*60000):
            counters===null ? previousRows.filter(row=>row.pathfinder_source_active&&row.pathfinder_source_key)
              .map(row=>({...row,external_call_id:row.pathfinder_source_key})) : [];
          const sourceIds=new Set<string>(snapshot.map((r:any)=>String(r.external_call_id||'')).filter(Boolean));
          const agencyOf=(r:any)=>String(r?.agency||'').trim().toUpperCase();
          const covered=new Set<string>(Array.isArray(counter?.active_source_confirmed_agencies)?counter.active_source_confirmed_agencies.map((x:any)=>String(x).toUpperCase()):counter?.last_website_row_count>0&&counter?.last_api_row_count>0?snapshot.map(agencyOf).filter(Boolean):[]);
          const snapshotAt=callTimestamp({time_received:counter?.active_source_snapshot_at||counter?.last_source_poll_at});
          const identity=(r:any)=>{const at=callTimestamp(r),incident=String(r?.incident||'').trim().toUpperCase().replace(/\s+/g,' '),location=String(r?.location||'').trim().toUpperCase().replace(/\bNORTH\b/g,'N').replace(/\bSOUTH\b/g,'S').replace(/\bEAST\b/g,'E').replace(/\bWEST\b/g,'W').replace(/\bSTREET\b/g,'ST').replace(/\bAVENUE\b/g,'AVE').replace(/\bBOULEVARD\b/g,'BLVD').replace(/\bROAD\b/g,'RD').replace(/[^A-Z0-9]+/g,' ').replace(/\b(?:BLK|BLOCK)\b/g,' ').replace(/\s+/g,' ').trim();return at&&agencyOf(r)&&incident&&location?[agencyOf(r),at,incident,location].join('|'):'';};
          const snapshotByIdentity=new Map<string,any[]>();
          for(const r of snapshot){const k=identity(r);if(k){if(!snapshotByIdentity.has(k))snapshotByIdentity.set(k,[]);snapshotByIdentity.get(k)!.push(r);}}
          const matchSource=(row:any)=>{
            const key=String(row.external_call_id||'');
            if(sourceIds.has(key))return key;
            const candidates=snapshotByIdentity.get(identity(row))||[];
            // Permit a unique website/API alias, not two distinct verified API incidents.
            const match=candidates.length===1?candidates[0]:null;
            if(match&&(!key||/^(web-|rva-)/.test(key)||/^(web-|rva-)/.test(String(match.external_call_id||''))))return String(match.external_call_id);
            return '';
          };
          const sourceRows:any[]=[];
          // Read by upstream identity, including incidents opened days ago.
          // This query does not use record IDs and cannot trigger the legacy-ID error.
          const rows = await base44.asServiceRole.entities.DispatchCall.filter({
            $or: [
              ...(sourceIds.size?[{external_call_id:{$in:[...sourceIds]}}]:[]),
              ...(retainedIds.length&&retainedIds.length<=500?[{id:{$in:retainedIds}}]:[]),
              { time_received: { $gte: new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString(), $lte: new Date(Date.now() + 120000).toISOString() } },
              { $and: [{ $or: [{ time_received: null }, { time_received: '' }, { time_received: { $exists: false } }] }, { created_date: { $gte: new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString() } }] },
              {source:{$in:['public_helpme','dispatch_manual','field_initiated','CAD clone']}},
              {$and:[{agency:'BPS'},{cad_number_source:'bps_internal'}]},
              {$and:[{source:{$nin:['richmond','henrico','chesterfield']}},{$or:[{'assigned_units.0':{$exists:true}},{status:{$in:['Dispatched','Enroute','On Scene']}}]}]},
            ],
            manual_dismissed: {$ne:true},
            status: {$nin:['Cleared','Cancelled','Canceled','Closed','Completed','Resolved','cleared','cancelled','canceled','closed','completed','resolved']},
          }, '-created_date', 500);
                    // A separate retained-record query avoids a busy agency feed crowding
          // unresolved property incidents out of the ordinary 500-row window.
          const fetchedIds=new Set((rows||[]).map((r:any)=>String(r.id)));
          const fetchedSourceIds=new Set((rows||[]).map((r:any)=>String(r.external_call_id||'')));
          const sourceKeys=(rows||[]).length>=500?[...sourceIds].filter(id=>!fetchedSourceIds.has(id)):[];
          for(let i=0;i<sourceKeys.length;i+=500){
            const batch=await optional('Current GRAC snapshot',()=>db.DispatchCall.filter({external_call_id:{$in:sourceKeys.slice(i,i+500)},manual_dismissed:{$ne:true}},'-updated_date',500));
            if(Array.isArray(batch))sourceRows.push(...batch);
          }
          const missingRetainedIds=((rows||[]).length>=500||retainedIds.length>500?retainedIds:[]).filter(id=>!fetchedIds.has(id)&&!sourceRows.some(row=>String(row.id)===id));
          const retainedRows:any[]=[];
          // Bound the ID query size, and never fail the ordinary feed due to an optional historical attachment lookup.
          for(let i=0;i<missingRetainedIds.length;i+=500){const batch=await optional('Retained CAD records',()=>db.DispatchCall.filter({id:{$in:missingRetainedIds.slice(i,i+500)},manual_dismissed:{$ne:true},status:{$nin:[...TERMINAL,'Cleared','Cancelled','Canceled','Closed','Completed','Resolved']}},'-created_date',500));if(Array.isArray(batch))retainedRows.push(...batch);}
          const source=counter?{poll_at:counter.last_source_poll_at||null,poll_status:counter.last_source_poll_status||'',last_server_poll_at:counter.last_server_poll_at||null,last_success_at:counter.last_source_success_at||(String(counter.last_source_poll_status||'').startsWith('success')?counter.last_source_poll_at:null),website_rows:counter.last_website_row_count??null,api_rows:counter.last_api_row_count??null,latest_received:counter.last_website_latest_received||null,duration_ms:counter.last_source_poll_duration_ms??null,snapshot_count:sourceIds.size}:previousSource||null;
          const all=[...new Map([...rows||[],...retainedRows||[],...sourceRows].map((row:any)=>[String(row.id),row])).values()].map((row:any)=>{
            const imported=['richmond','henrico','chesterfield'].includes(lower(row.source));
            const sourceKey=imported?matchSource(row):'';
            const firstSeen=callTimestamp({time_received:row.source_first_seen_at||row.created_date});
            const newlyObserved=firstSeen>snapshotAt&&Date.now()-firstSeen<=120000;
            const sourceAbsent=imported&&covered.has(agencyOf(row))&&snapshotAt>0&&!sourceKey&&!newlyObserved;
            const localAssignmentIds=[...(assignmentUnits.get(String(row.id))||[])];
            return {...row,pathfinder_source_active:Boolean(sourceKey),pathfinder_source_key:sourceKey,pathfinder_source_absent:sourceAbsent,pathfinder_local_response:sourceAbsent&&localAssignmentIds.length>0,pathfinder_property_alert:propertyIds.has(String(row.id)),pathfinder_property_names:[...(propertyNames.get(String(row.id))||[])],pathfinder_assignment_unit_ids:localAssignmentIds};
          }).filter((row:any)=>isVisibleActiveCall(row));
          // Duplicate saved records of one source incident must not crowd out
          // other source incidents. Preserve the row with local attachments;
          // otherwise prefer the most recently updated record.
          const unique=new Map<string,any>();
          const rank=(row:any)=>Number(Boolean(row.pathfinder_assignment_unit_ids?.length||row.assigned_units?.length))*4+Number(row.pathfinder_property_alert)*2+Number(Boolean(row.official_cad_verified));
          for(const row of all){
            const key=row.pathfinder_source_active?'source:'+row.pathfinder_source_key:'local:'+row.id;
            const prior=unique.get(key);
            if(!prior||rank(row)>rank(prior)||rank(row)===rank(prior)&&Date.parse(row.updated_date||row.created_date||0)>Date.parse(prior.updated_date||prior.created_date||0))unique.set(key,row);
          }
          const result=[...unique.values()];
          if(source){source.visible_source_count=new Set(result.filter(r=>r.pathfinder_source_active).map(r=>r.pathfinder_source_key)).size;source.missing_source_count=Math.max(0,sourceIds.size-source.visible_source_count);}
          return {source,warnings,rows:result,throttleUntil};
        })() };
        readCache.set(cacheKey, cached);
      }
      try {
        const pending = cached.pending!;
        const result = await pending;
        if (cached.pending === pending) {
          const missingCoverage = result.warnings.some((message: string) => /Current GRAC snapshot|Retained CAD records/.test(message));
          cached.pending = undefined;
          if (cached.at && missingCoverage) {
            cached.warnings = result.warnings;
            cached.stale = true;
            retryAfterByKey.set(cacheKey, Math.max(Date.now()+10000,result.throttleUntil||0));
          } else {
            cached.rows = result.rows;
            cached.source = result.source;
            cached.warnings = result.warnings;
            cached.at = Date.now();
            cached.stale = missingCoverage;
            if(result.throttleUntil)retryAfterByKey.set(cacheKey,result.throttleUntil);else retryAfterByKey.delete(cacheKey);
          }
        }
      } catch (error: any) {
        retryAfterByKey.set(cacheKey, Date.now() + Math.max(10000,retryDelay(error)));
        cached.pending = undefined;
        if (!cached.at) {
          readCache.delete(cacheKey);
          throw error;
        }
        cached.stale = true;
        cached.warnings = [...new Set([...(cached.warnings || []), 'CAD refresh delayed; showing last confirmed records'])];
        console.warn('CAD refresh delayed', error?.message || error);
      }
    }
    const rows = cached.rows;
    const calls = (Array.isArray(rows) ? rows : [])
      .filter(call => isVisibleActiveCall(call))
      .sort((a, b) => Number(Boolean(b.pathfinder_source_active||b.pathfinder_property_alert||b.pathfinder_assignment_unit_ids?.length||b.assigned_units?.length))-Number(Boolean(a.pathfinder_source_active||a.pathfinder_property_alert||a.pathfinder_assignment_unit_ids?.length||a.assigned_units?.length))||callTimestamp(b)-callTimestamp(a))
      .slice(0, limit);

    return Response.json({
      success: true,
      calls,
      filtered_out: Math.max(0, (Array.isArray(rows) ? rows.length : 0) - calls.length),
      status_based: true,
      source_health:cached.source||null,
      warnings:cached.warnings||[],
      stale: cached.stale === true,
      retry_after_ms: Math.max(0, (retryAfterByKey.get(cacheKey) || 0) - Date.now()),
      fetched_at: new Date(cached.at || Date.now()).toISOString(),
    });
  } catch (error: any) {
    console.error('getActiveDispatchCalls failed', error);
    return Response.json(
      { error: error?.message || 'Unable to load active dispatch calls' },
      { status: throttledError(error) ? 429 : 500, headers: throttledError(error) ? { 'Retry-After': String(Math.ceil(retryDelay(error) / 1000)) } : {} },
    );
  }
});