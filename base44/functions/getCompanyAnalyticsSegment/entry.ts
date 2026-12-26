const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { createClientFromRequest } from 'npm:@base44/sdk';
const __portalReauthAfter = '2026-11-01T22:38:04.000Z';
async function __portalLoginIsCurrent(request,sdk,user){
 try{
  if(!user||user.disabled||user.termination_date||['suspended','denied','terminated'].includes(String(user.account_status||'').toLowerCase())||['suspended','terminated'].includes(String(user.employment_status||'').toLowerCase()))return false;
  const token=String(request.headers.get('authorization')||request.headers.get('on-behalf-of')||'').replace(/^Bearer\s+/i,'');
  if(!token)return false;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(v=>v.toString(16).padStart(2,'0')).join('');
  const rows=await sdk.asServiceRole.entities.PortalAuthSession.filter({token_hash:hash},'-created_date',1),session=rows[0];
  return !!session&&session.user_id===user.id&&!session.revoked&&Date.parse(session.started_at)>=Date.parse(__portalReauthAfter)&&Date.now()-Date.parse(session.last_activity_at)<13*60*60*1000;
 }catch{return false;}
}
const __limitFullAccess = (user:any) => user && String(user.id)!=='6ae7d733d4b1a647cd3e6f38' ? {...user,additional_roles:(user.additional_roles||[]).filter((role:any)=>String(role).toLowerCase()!=='full_access')} : user;

const lower = (value: unknown) => String(value || '').trim().toLowerCase();
const inflight = new Map<string,Promise<any[]>>();
const cache = new Map<string, { at:number; rows:any[] }>();

function rolesOf(user:any) {
  return new Set((user?.additional_roles || []).map((role:any) => lower(role)));
}

async function cachedRows(key:string, ttlMs:number, loader:() => Promise<any[]>) {
  const found = cache.get(key);
  if (found && Date.now() - found.at < ttlMs) return found.rows;
  if (!inflight.has(key)) inflight.set(key,loader().then(rows=>{
    if (!Array.isArray(rows)) throw new Error('Invalid source response');
    cache.set(key,{at:Date.now(),rows}); return rows;
  }).finally(()=>inflight.delete(key)));
  return await inflight.get(key)!;
}

function canonicalizer(users:any[]) {
  const byEmail = new Map<string,string>();
  const byId = new Map<string,string>();
  for (const user of users || []) {
    const primary = lower(user?.work_email || user?.pathfinder_email || user?.email);
    if (!primary) continue;
    if (user?.id) byId.set(String(user.id), primary);
    const aliases = [
      user?.email, user?.work_email, user?.pathfinder_email,
      user?.microsoft_email, user?.outlook_email,
      ...(Array.isArray(user?.email_aliases) ? user.email_aliases : []),
    ];
    for (const alias of aliases) {
      const key = lower(alias);
      if (key) byEmail.set(key, primary);
    }
  }
  const mailboxes=new Map<string,Set<string>>();
  for(const user of users||[]){const primary=byId.get(String(user.id));if(!primary)continue;for(const alias of [user.email,user.work_email,user.pathfinder_email,...(user.email_aliases||[])]){const box=lower(alias).split('@')[0];if(!box)continue;if(!mailboxes.has(box))mailboxes.set(box,new Set());mailboxes.get(box)!.add(primary);}}
  for(const [mailbox,owners] of mailboxes){if(owners.size===1){const primary=[...owners][0];if(/@(?:officer|employee)\.blackpointkjc\.com$/i.test(primary))byEmail.set(mailbox+'@blackpointkjc.com',primary);}}
  const canonicalEmail = (value:any) => byEmail.get(lower(value)) || lower(value);
  const row = (record:any) => {
    if (!record) return record;
    const idEmail = byId.get(String(record.officer_id || record.user_id || record.created_by_id || ''));
    const primary = idEmail || canonicalEmail(record.officer_email || record.created_by_email || record.created_by);
    if (!primary) return record;
    return {
      ...record,
      ...(record.officer_email !== undefined || idEmail ? { officer_email: primary } : {}),
      ...(record.created_by_email !== undefined ? { created_by_email: canonicalEmail(record.created_by_email) } : {}),
      ...(record.created_by && String(record.created_by).includes('@') ? { created_by: canonicalEmail(record.created_by) } : {}),
    };
  };
  return {
    email: canonicalEmail,
    rows: (items:any[]) => (items || []).map(row),
    users: (users || []).map((user:any) => {
      const primary = byId.get(String(user.id || '')) || canonicalEmail(user.email);
      const aliases = [
        user.email, user.work_email, user.pathfinder_email,
        user.microsoft_email, user.outlook_email,
        ...(Array.isArray(user.email_aliases) ? user.email_aliases : []),
      ].map(canonicalEmail).filter(Boolean);
      return { ...user, email: primary, email_aliases: [...new Set(aliases)] };
    }),
  };
}

function buildDispatchCalls(dispatchCallsLive:any[], callHistory:any[], propertyAlerts:any[]) {
  const alertByCall = new Map<string,any>();
  for (const alert of propertyAlerts || []) {
    if (!alert?.callId) continue;
    const key = String(alert.callId);
    const prior = alertByCall.get(key);
    const hasTime = Boolean(alert.callTime || alert.time_received);
    const priorHasTime = Boolean(prior?.callTime || prior?.time_received);
    const stamp = new Date(alert.created_date || 0).getTime();
    const priorStamp = new Date(prior?.created_date || 0).getTime();
    if (!prior || (hasTime && !priorHasTime) || (hasTime === priorHasTime && stamp > priorStamp)) {
      alertByCall.set(key, alert);
    }
  }

  const historyMatchForAlert = (alert:any) => {
    if (alert?.callTime || alert?.time_received) return null;
    const incident = lower(alert?.callIncident);
    const location = lower(alert?.callLocation);
    const alertStamp = new Date(alert?.created_date || 0).getTime();
    let best:any = null;
    let bestDistance = Infinity;
    for (const row of callHistory || []) {
      if (lower(row?.incident) !== incident || lower(row?.location) !== location) continue;
      const stamp = new Date(row?.time_received || row?.created_date || 0).getTime();
      if (!Number.isFinite(stamp) || !Number.isFinite(alertStamp)) continue;
      const distance = Math.abs(alertStamp - stamp);
      if (distance <= 24 * 60 * 60 * 1000 && distance < bestDistance) {
        best = row;
        bestDistance = distance;
      }
    }
    return best;
  };

  const byOriginalId = new Map<string,any>();
  for (const call of dispatchCallsLive || []) byOriginalId.set(String(call.id), { ...call, original_call_id: call.id });
  for (const call of callHistory || []) {
    const originalId = String(call.original_call_id || call.id || '');
    if (originalId && !byOriginalId.has(originalId)) byOriginalId.set(originalId, { ...call, id: originalId, original_call_id: originalId });
  }

  const result:any[] = [];
  const represented = new Set<string>();
  for (const [originalId, call] of byOriginalId.entries()) {
    const alert = alertByCall.get(originalId);
    represented.add(originalId);
    // Every CAD call belongs in company dispatch analytics. PropertyAlert is
    // optional enrichment, not an eligibility requirement; manual dispatches and
    // non-property calls must still contribute to dispatch-to-scene metrics.
    result.push({
      ...call,
      id: originalId,
      original_call_id: originalId,
      property_id: alert?.propertyId || call.property_id || '',
      property_site: alert?.propertyName || call.property_site || '',
      call_id: call.call_id || originalId,
      incident: call.incident || alert?.callIncident || 'Call for service',
      location: call.location || alert?.callLocation || alert?.propertyName || '',
      time_received: call.time_received || alert?.callTime || alert?.time_received || alert?.created_date || call.created_date,
    });
  }
  for (const [originalId, alert] of alertByCall.entries()) {
    if (represented.has(originalId)) continue;
    const history = historyMatchForAlert(alert);
    result.push({
      id: originalId,
      original_call_id: originalId,
      call_id: originalId,
      property_id: alert.propertyId || '',
      property_site: alert.propertyName || '',
      incident: alert.callIncident || history?.incident || 'Property call',
      location: alert.callLocation || history?.location || alert.propertyName || '',
      latitude: history?.latitude,
      longitude: history?.longitude,
      time_received: alert.callTime || alert.time_received || history?.time_received || alert.created_date,
      status: history?.status || (alert.acknowledged ? 'Closed' : 'Pending'),
    });
  }
  return result;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const me = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(() => null);
    if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const roles = rolesOf(me);
    if (me.role !== 'admin' && !roles.has('full_access') && !roles.has('hr') && !roles.has('accounting')) {
      return Response.json({ error: 'Company analytics access required' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const segment = lower(body.segment || 'core');
    const errors:Record<string,string> = {};
    let recoveredRateLimit = false;
    let activeReads = 0;
    const waiters:Array<() => void> = [];
    const acquire = async () => {
      if (activeReads >= 2) await new Promise<void>(resolve => waiters.push(resolve));
      activeReads += 1;
    };
    const release = () => {
      activeReads = Math.max(0, activeReads - 1);
      waiters.shift()?.();
    };
    const safe = async (entityName:string, loader:() => Promise<any[]>) => {
      await acquire();
      try {
        let lastError: any = null;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const sourceKey = (entityName === 'CallHistory' ? segment + ':' : '') + entityName + ':' + String(body.start_date||'month') + ':' + String(body.end_date||'month');
            const rows = await cachedRows(sourceKey, 120000, loader);
            return Array.isArray(rows) ? rows : [];
          } catch (error: any) {
            lastError = error;
            const limited = error?.status === 429 || /rate.limit|429/i.test(String(error?.message || ''));
            if (attempt > 0) break;
            if (limited) {
              if (recoveredRateLimit) break;
              const seconds=Number(String(error?.message||'').match(/retry after (\d+)s/i)?.[1]||3);
              if(seconds>10) break;
              recoveredRateLimit=true;
              await new Promise(resolve=>setTimeout(resolve,seconds*1000+250));
            } else {
              if (Number(error?.status||error?.response?.status)===403) break;
              await new Promise(resolve => setTimeout(resolve, 300));
            }
          }
        }
        errors[entityName] = lastError?.message || 'Unable to read data';
        return [];
      } finally {
        release();
      }
    };
    const entity = (name:string) => (base44.asServiceRole.entities as any)[name];
    const completeRows = async (name:string, query:any = null) => {
      const rows:any[] = [];
      for (let skip=0; skip<20000; skip+=500) {
        const page = query ? await entity(name).filter(query, '-id', 500, skip) : await entity(name).list('-id', 500, skip);
        if (!Array.isArray(page)) throw new Error(name + ' returned invalid records');
        rows.push(...page);
        if (page.length < 500) return rows;
      }
      throw new Error(name + ' exceeds the complete read limit; totals unavailable');
    };
    // CallHistory's indexed system timestamp records the archive creation time.
    // Cursor reads avoid the expensive offset scan on this large collection.
    const readArchive = async (query:any) => {
      const rows:any[] = [];
      let cursor:string|null = null;
      for (let page=0; page<100; page++) {
        const result:any = cursor
          ? await entity('CallHistory').list({cursor,limit:1000})
          : await entity('CallHistory').filter(query,{sort:'-created_date',limit:1000});
        // Older SDK responses have no cursor. Fall back to a complete positional
        // read with the same indexed date sort rather than accepting a partial page.
        if (Array.isArray(result)) {
          if (page!==0) throw new Error('CallHistory continuation returned no cursor metadata');
          if (result.length<1000) return result;
          const all=[...result];
          for(let skip=1000;skip<100000;skip+=1000){
            const next=await entity('CallHistory').filter(query,'-created_date',1000,skip);
            if(!Array.isArray(next))throw new Error('CallHistory returned invalid records');
            all.push(...next);
            if(next.length<1000)return all;
          }
          throw new Error('CallHistory exceeds complete read limit');
        }
        if(!Array.isArray(result?.items))throw new Error('CallHistory returned invalid records');
        rows.push(...result.items);
        if(!result.next_cursor)return rows;
        if(result.next_cursor===cursor)throw new Error('CallHistory cursor did not advance');
        cursor=result.next_cursor;
      }
      throw new Error('CallHistory exceeds complete read limit');
    };
    const list = (name:string, _sort?:string, _limit=1000) => safe(name, () => completeRows(name));
    const filter = (name:string, query:any, _sort?:string, _limit=1000) => safe(name, () => completeRows(name, query));

    const validDate = (value:any) => {
      const raw = String(value || '');
      const date = new Date(raw + 'T00:00:00.000Z');
      return /^\d{4}-\d{2}-\d{2}$/.test(raw) && Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === raw;
    };
    if ((body.start_date && !validDate(body.start_date)) || (body.end_date && !validDate(body.end_date))) return Response.json({ error:'Enter valid start and end dates.' }, { status:400 });
    const today = new Date();
    const defaultStart = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0,10);
    const defaultEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0).toISOString().slice(0,10);
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.start_date || '')) ? String(body.start_date) : defaultStart;
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.end_date || '')) ? String(body.end_date) : defaultEnd;
    if (startDate > endDate) return Response.json({ error:'Start date must be on or before end date.' }, { status:400 });
    const easternMidnight = (day:string) => {
      const offset = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',timeZoneName:'shortOffset'}).formatToParts(new Date(day+'T00:00:00Z')).find(p=>p.type==='timeZoneName')!.value.replace('GMT','');
      return new Date(day+'T00:00:00'+(offset ? (offset.startsWith('-')?'-':'+')+offset.slice(1).padStart(2,'0')+':00' : 'Z')).toISOString();
    };
    const hoursStartDate = new Date(startDate+'T12:00:00Z');
    hoursStartDate.setUTCDate(hoursStartDate.getUTCDate()-(hoursStartDate.getUTCDay()+2)%7);
    const hoursStart = easternMidnight(hoursStartDate.toISOString().slice(0,10));
    const activityCutoff = easternMidnight(startDate);
    const endExclusive = new Date(`${endDate}T00:00:00.000Z`);
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
    const activityEndExclusive = easternMidnight(endExclusive.toISOString().slice(0,10));

    const getUsers = () => cachedRows('users', 30 * 1000, () => completeRows('User'));

    if (segment === 'core') {
      const [users, divisions, timeEntries, schedules, incidentReports] = await Promise.all([
        safe('User', getUsers),
        safe('Division', () => cachedRows('divisions', 60 * 1000, () => entity('Division').list('division_name', 500))),
        safe('TimeEntry', async () => {
          const rows:any[]=[];
          for(let skip=0;skip<20000;skip+=1000){
            const page=await entity('TimeEntry').filter({clock_in:{$lt:activityEndExclusive},$or:[{clock_out:{$gte:hoursStart}},{clock_out:null}]},'clock_in',1000,skip);
            rows.push(...page);if(page.length<1000)return rows;
          }
          throw new Error('Time-entry report exceeds 20,000 rows. Select a shorter period.');
        }),
        filter('Schedule', { shift_date: { $gte: startDate, $lte: endDate } }, '-shift_date', 2000),
        filter('IncidentReport', { incident_date: { $gte: startDate, $lte: endDate } }, '-incident_date', 1500),
      ]);
      const c = canonicalizer(users);
      return Response.json({
        success:true, segment, generated_at:new Date().toISOString(),
        users:c.users, divisions,
        timeEntries:c.rows(timeEntries), schedules:c.rows(schedules),
        incidentReports:c.rows(incidentReports), service_errors:errors,
      });
    }

    if (segment === 'training') {
      const [users, bids, trainingCompletions, trainingAssignments, trainingModules] = await Promise.all([
        safe('User', getUsers),
        filter('ShiftBid', { created_date: { $gte: activityCutoff, $lt: activityEndExclusive } }, '-created_date', 1500),
        list('TrainingCompletion', '-completion_date', 1500),
        list('TrainingAssignment', '-assigned_date', 1500),
        safe('TrainingModule', () => cachedRows('trainingModules', 60 * 1000, () => entity('TrainingModule').list('-created_date', 1000))),
      ]);
      const c = canonicalizer(users);
      return Response.json({
        success:true, segment, generated_at:new Date().toISOString(),
        bids:c.rows(bids),
        trainingCompletions:c.rows(trainingCompletions),
        trainingAssignments:c.rows(trainingAssignments),
        trainingModules:(trainingModules || []).map((module:any) => ({
          ...module,
          assigned_to:Array.isArray(module.assigned_to) ? module.assigned_to.map(c.email) : module.assigned_to,
        })),
        service_errors:errors,
      });
    }

    if (segment === 'duty') {
      const [users, qrScans, qrCheckpoints, dailyActivityReports, shiftReports, callOuts, dutyRules, locations] = await Promise.all([
        safe('User', getUsers),
        filter('QRScanEvent', { scanned_at: { $gte: activityCutoff, $lt: activityEndExclusive } }, '-scanned_at', 2000),
        safe('QRCheckpoint', () => cachedRows('qrCheckpoints', 60 * 1000, () => entity('QRCheckpoint').list('property_site', 1000))),
        filter('DailyActivityReport', { report_date: { $gte: startDate, $lte: endDate } }, '-report_date', 2000),
        filter('ShiftReport', { shift_date: { $gte: startDate, $lte: endDate } }, '-shift_date', 2000),
        filter('CallOut', { call_out_date: { $gte: startDate, $lte: endDate } }, '-call_out_date', 1000),
        safe('JobDutyRule', () => cachedRows('dutyRules', 60 * 1000, () => entity('JobDutyRule').list('property_site', 1000))),
        safe('Location', () => cachedRows('locations', 60 * 1000, () => entity('Location').list('site_name', 1000))),
      ]);
      const c = canonicalizer(users);
      return Response.json({
        success:true, segment, generated_at:new Date().toISOString(),
        qrScans:c.rows(qrScans), qrCheckpoints,
        dailyActivityReports:c.rows([
          ...(dailyActivityReports || []).map((row:any) => ({ ...row, source_report_type:'daily_activity_report' })),
          ...(shiftReports || []).map((row:any) => ({ ...row, source_report_type:'shift_report', report_date:row.report_date || row.shift_date, hourly_entries:row.hourly_entries || row.activities || '' })),
        ]),
        callOuts:c.rows(callOuts), dutyRules, locations,
        service_errors:errors,
      });
    }

    if (segment === 'calls' || segment === 'duty_calls') {
      // Duty review needs only calls that were actually assigned internally.
      // Keep company-wide call analytics complete; do not scan the public-feed
      // archive for every officer review.
      const dutyOnly=segment==='duty_calls';
      const [dispatchCallsLive, propertyAlerts, callAssignments] = await Promise.all([
        filter('DispatchCall', { time_received: { $gte: activityCutoff, $lt: activityEndExclusive } }, '-time_received', 750),
        filter('PropertyAlert', { created_date: { $gte: activityCutoff, $lt: activityEndExclusive } }, '-created_date', 1500),
        filter('CallAssignment', { assigned_at: { $gte: activityCutoff, $lt: activityEndExclusive } }, '-assigned_at', 1500),
      ]);
      const callHistory = await safe('CallHistory', async () => {
        if(errors.CallAssignment)throw new Error('Assignment links unavailable');
        const dateRange={created_date:{$gte:activityCutoff,$lt:activityEndExclusive}};
        const rows=await readArchive(dutyOnly?{...dateRange,assigned_units:{$exists:true,$ne:[]}}:dateRange);
        // Assigned calls may have been archived AFTER the review window. Include
        // their original IDs so an archive date does not erase officer credit.
        const ids=[...new Set(callAssignments.map((row:any)=>String(row.call_id||'')).filter(Boolean))];
        for(let offset=0;offset<ids.length;offset+=75){
          const chunk=ids.slice(offset,offset+75);
          rows.push(...await readArchive({$or:[{id:{$in:chunk}},{original_call_id:{$in:chunk}},{call_id:{$in:chunk}}]}));
        }
        return [...new Map(rows.map((row:any)=>[String(row.id),row])).values()];
      });
      const calls = buildDispatchCalls(dispatchCallsLive, callHistory, propertyAlerts);
      // Read the decision table once and match locally. Sending every call id as
      // an $in filter exceeded the query size limit and failed the whole segment.
      const decisions = await filter('CallPerformanceDecision', null, '-created_date', 5000);
      const decisionByCall = new Map<string, any>();
      for (const decision of decisions) if (!decisionByCall.has(String(decision.call_id))) decisionByCall.set(String(decision.call_id), decision);
      return Response.json({
        success:true, segment, generated_at:new Date().toISOString(),
        dispatchCalls:calls.map((call:any) => ({ ...call, performance_decision:decisionByCall.get(String(call.id)) || null })),
        callAssignments,
        service_errors:errors,
      });
    }

    if (segment === 'quality') {
      const [users, commendations, complaints, clientFeedback, performanceReviews] = await Promise.all([
        safe('User', getUsers),
        filter('Commendation', { commendation_date: { $gte: startDate, $lte: endDate } }, '-commendation_date', 1000),
        filter('Complaint', { complaint_date: { $gte: startDate, $lte: endDate } }, '-complaint_date', 1000),
        filter('ClientFeedback', { feedback_date: { $gte: startDate, $lte: endDate } }, '-feedback_date', 1000),
        filter('PerformanceReview', { review_date: { $gte: startDate, $lte: endDate } }, '-review_date', 1000),
      ]);
      const c = canonicalizer(users);
      return Response.json({
        success:true, segment, generated_at:new Date().toISOString(),
        commendations:c.rows(commendations), complaints:c.rows(complaints),
        clientFeedback:c.rows(clientFeedback), performanceReviews:c.rows(performanceReviews),
        service_errors:errors,
      });
    }

    return Response.json({ error:'Unknown analytics segment' }, { status:400 });
  } catch (error: any) {
    console.error('getCompanyAnalyticsSegment failed', error);
    return Response.json({ error:error?.message || 'Unable to load analytics segment' }, { status:500 });
  }
});