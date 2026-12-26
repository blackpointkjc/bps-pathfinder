import {isScheduledPlatformJob} from './scheduledPlatformJob.ts';
const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { isOutOfOffice } from './absencePolicy.ts';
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



const TIME_ZONE = 'America/New_York';
const normalized = (value: unknown) => String(value || '').trim().toLowerCase();
const rolesOf = (user: any) => new Set([user?.role, ...(user?.additional_roles || [])].filter(Boolean).map((role: unknown) => normalized(role)));
const isPending = (row: any) => normalized(row?.status) === 'pending';
const displayName = (user: any) => [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim()
  || user?.full_name || user?.email || 'Employee';

function easternParts(value: Date | string = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return { date: '', minutes: -1, year: 0 };
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const read = (type: string) => Number(parts.find(part => part.type === type)?.value || 0);
  const year = read('year');
  const month = read('month');
  const day = read('day');
  return {
    year,
    date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    minutes: (read('hour') % 24) * 60 + read('minute'),
  };
}

function wallStamp(dateKey: string, minutes: number) {
  if (!dateKey || !Number.isFinite(minutes) || minutes < 0) return null;
  const [year,month,day] = dateKey.split('-').map(Number);
  if (![year,month,day].every(Number.isFinite)) return null;
  return Math.floor(Date.UTC(year, month - 1, day) / 60000) + minutes;
}

function easternStamp(value: Date | string) {
  const parts = easternParts(value);
  return wallStamp(parts.date, parts.minutes);
}

function parseWallMinutes(value: unknown) {
  const raw = String(value || '').trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})(?:\s*([AP]M))?/i);
  if (!match) return -1;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const suffix = normalized(match[3]);
  if (suffix === 'pm' && hour < 12) hour += 12;
  if (suffix === 'am' && hour === 12) hour = 0;
  return hour * 60 + minute;
}

function addDays(dateValue: string, days: number) {
  const date = new Date(`${dateValue}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function dayOffset(fromDate: string, toDate: string) {
  const from = new Date(`${fromDate}T12:00:00Z`).getTime();
  const to = new Date(`${toDate}T12:00:00Z`).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.round((to - from) / 86400000);
}

function actualPaidHours(entry: any) {
  const start = new Date(entry?.clock_in || 0).getTime();
  const end = new Date(entry?.clock_out || 0).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  const breaks = (Array.isArray(entry?.break_periods) ? entry.break_periods : []).reduce((sum: number, period: any) => {
    const breakStart = new Date(period?.start || 0).getTime();
    const breakEnd = new Date(period?.end || 0).getTime();
    if (!Number.isFinite(breakStart) || !Number.isFinite(breakEnd) || breakEnd <= breakStart) return sum;
    return sum + Math.max(0, Math.min(end, breakEnd) - Math.max(start, breakStart));
  }, 0);
  return Math.max(0, (end - start - breaks) / 3600000);
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const job=await req.clone().json().catch(()=>({}));
    const rawJobUser=await base44.auth.me().catch(()=>null);
    const scheduledJob=isScheduledPlatformJob(rawJobUser,job)&&(job.hourly_check===true&&['admin','hr'].includes(job.queue_role)&&!job.action);
    if(job.scheduled===true&&!scheduledJob)return Response.json({error:'Unauthorized scheduled operation'},{status:403});
    if(scheduledJob&&job.dry_run===true)return Response.json({success:true,dry_run:true,job:'getRoleWorkQueue'});
    const __portalCaller=scheduledJob?rawJobUser:__limitFullAccess(__portalAppIdentity(rawJobUser));
    if(!scheduledJob&&__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const me = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const roles = rolesOf(me);
    const canUseAdminQueue = scheduledJob || me.role === 'admin' || roles.has('full_access');
    const canUseHrQueue = canUseAdminQueue || roles.has('hr') || normalized(me.rank) === 'human resources';
    const canUseSupervisorReports = canUseAdminQueue || roles.has('supervisor') || (me.is_supervisor === true || ['corporal','first sergeant','sergeant','sgt','lieutenant','lt','lt colonel','lt col','lieutenant colonel','captain','major','colonel'].includes(String(me.rank || '').toLowerCase().replace(/[.]/g, '').trim()));
    const body = await req.json().catch(() => ({}));
    const requestedQueueRole = normalized(body?.queue_role);
    if (!canUseHrQueue && !(requestedQueueRole === 'supervisor_reports' && canUseSupervisorReports)) {
      return Response.json({ error: 'HR, supervisor, or administrator access required' }, { status: 403 });
    }
    if (requestedQueueRole === 'admin' && !canUseAdminQueue) {
      return Response.json({ error: 'Administrator access required' }, { status: 403 });
    }
    const queueRole = requestedQueueRole === 'supervisor_reports'
      ? 'supervisor'
      : requestedQueueRole === 'hr'
        ? 'hr'
        : requestedQueueRole === 'admin'
          ? 'admin'
          : canUseAdminQueue ? 'admin' : 'hr';
    const loadErrors: string[] = [];
    const optionalLoadErrors: string[] = [];
    const delay = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));
    const safeList = async (label: string, loader: () => Promise<any[]>) => {
      try {
        const rows = await loader();
        return Array.isArray(rows) ? rows : [];
      } catch (error) {
        console.error(`getRoleWorkQueue could not load ${label}`, error);
        loadErrors.push(label);
        return [];
      }
    };
    const safeOptionalList = async (label: string, loader: () => Promise<any[]>) => {
      try {
        const rows = await loader();
        return Array.isArray(rows) ? rows : [];
      } catch (error) {
        // Optional queue enrichments must not hold the whole command dashboard
        // open or prevent unrelated task reconciliation.
        console.warn(`getRoleWorkQueue optional source unavailable: ${label}`, error?.message || error);
        optionalLoadErrors.push(label);
        return [];
      }
    };
    const loadLimited = async (loaders: Array<() => Promise<any[]>>, concurrency = 2) => {
      const results: any[][] = [];
      for (let index = 0; index < loaders.length; index += concurrency) {
        const batch = loaders.slice(index, index + concurrency);
        results.push(...await Promise.all(batch.map(loader => loader())));
        if (index + concurrency < loaders.length) await delay(175);
      }
      return results;
    };
    const settleLimited = async (actions: Array<() => Promise<any>>, concurrency = 1) => {
      for (let index = 0; index < actions.length; index += concurrency) {
        await Promise.allSettled(actions.slice(index, index + concurrency).map(action => action()));
        if (index + concurrency < actions.length) await delay(100);
      }
    };

    const states = await safeList('work queue completion history', () =>
      base44.asServiceRole.entities.WorkQueueState.filter({ queue_role: queueRole }, '-completed_at', 2000)
    );
    const roleStates = states || [];
    const statesForTaskKey = (taskKey: string) => roleStates.filter((state: any) => String(state.task_key) === taskKey);
    const preferredStateForTaskKey = (taskKey: string) => {
      const matches = statesForTaskKey(taskKey);
      if (!matches.length) return null;
      return [...matches].sort((a: any, b: any) => {
        const rank = (state: any) => normalized(state.status) === 'completed' ? 0 : normalized(state.status) === 'open' ? 1 : 2;
        const rankDiff = rank(a) - rank(b);
        if (rankDiff) return rankDiff;
        return String(b.completed_at || b.updated_date || '').localeCompare(String(a.completed_at || a.updated_date || ''));
      })[0];
    };

    if (normalized(body?.action) === 'complete') {
      const taskKey = String(body?.task_key || '').trim();
      if (!taskKey || taskKey.length > 240) {
        return Response.json({ error: 'A valid task key is required' }, { status: 400 });
      }
      const completedAt = new Date().toISOString();
      const existingMatches = statesForTaskKey(taskKey);
      const existing = preferredStateForTaskKey(taskKey);
      if (existing?.assigned_to_id) {
        const owner = await base44.asServiceRole.entities.User.get(String(existing.assigned_to_id));
        if (isOutOfOffice(owner)) return Response.json({error:'This assigned task is on hold',held_until:owner.out_of_office_return},{status:409});
      }
      const patch = {
        status: 'completed',
        completed_at: completedAt,
        completed_by: me.email || String(me.id),
        completion_note: String(body?.note || 'Marked done from the work queue').slice(0, 1000),
        last_seen_at: completedAt,
      };
      let saved;
      if (existingMatches.length) {
        const updated = await Promise.all(existingMatches.map((state: any) =>
          base44.asServiceRole.entities.WorkQueueState.update(state.id, patch)
        ));
        saved = updated[0] || existing;
      } else {
        saved = await base44.asServiceRole.entities.WorkQueueState.create({
          task_key: taskKey,
          queue_role: queueRole,
          title: String(body?.title || 'Work queue task').slice(0, 250),
          person: String(body?.person || '').slice(0, 250),
          source_kind: String(body?.kind || '').slice(0, 100),
          source_id: String(body?.source_id || '').slice(0, 250),
          ...patch,
        });
      }
      await base44.asServiceRole.entities.AuditLog.create({
        entity_type: 'WorkQueueState',
        entity_id: String(saved?.id || existing?.id || taskKey),
        action: 'status_change',
        actor_id: String(me.id || me.email),
        actor_name: displayName(me),
        before_value: JSON.stringify({ status: existing?.status || 'open' }),
        after_value: JSON.stringify({ status: 'completed', task_key: taskKey, queue_role: queueRole }),
        field_changed: 'status',
        timestamp: completedAt,
        description: `${queueRole.toUpperCase()} work item marked complete: ${String(body?.title || taskKey).slice(0, 500)}`,
      }).catch((error: any) => console.warn('Work queue completion audit skipped', error?.message || error));
      return Response.json({ success: true, task_key: taskKey, status: 'completed', completed_at: completedAt });
    }

    const users = await safeList('employee directory', () =>
      base44.asServiceRole.entities.User.list('-updated_date', 2000)
    );

    let certificationTodos: any[] = [];
    let callOuts: any[] = [];
    let schedules: any[] = [];
    let entries: any[] = [];
    let dailyReports: any[] = [];
    let timeOff: any[] = [];
    let availability: any[] = [];
    let accessRequests: any[] = [];
    let reviews: any[] = [];
    let shiftReports: any[] = [];
    let incidentReports: any[] = [];
    let trespassNotices: any[] = [];
    let parkingViolations: any[] = [];
    let criminalComplaints: any[] = [];
    let dispatcherLogs: any[] = [];
    let forceReports: any[] = [];
    let confidentialReports: any[] = [];
    let maintenanceReports: any[] = [];
    let openDoorReports: any[] = [];
    let expenseReports: any[] = [];
    let shiftBids: any[] = [];
    let specialCoverageRequests: any[] = [];
    let weekStatuses: any[] = [];

    if (queueRole === 'hr') {
      [schedules, entries, timeOff, reviews, callOuts, certificationTodos] = await loadLimited([
        () => safeList('schedules', () => base44.asServiceRole.entities.Schedule.list('-shift_date', 5000)),
        () => safeList('time entries', () => base44.asServiceRole.entities.TimeEntry.list('-clock_in', 5000)),
        () => safeList('time-off requests', () => base44.asServiceRole.entities.TimeOffRequest.list('-created_date', 1000)),
        () => safeList('performance reviews', () => base44.asServiceRole.entities.PerformanceReview.list('-review_date', 5000)),
        () => safeList('call-outs', () => base44.asServiceRole.entities.CallOut.list('-call_out_date', 1500)),
        () => safeList('certification renewals', () => base44.asServiceRole.entities.CertificationTodo.list('-days_until_expiration', 1000)),
      ]);
    } else {
      [
        schedules, entries, dailyReports, availability, accessRequests, shiftReports, incidentReports,
        trespassNotices, parkingViolations, criminalComplaints, dispatcherLogs, forceReports,
        confidentialReports, maintenanceReports, openDoorReports, expenseReports,
        shiftBids, specialCoverageRequests, weekStatuses, callOuts,
      ] = await loadLimited([
        () => safeList('schedules for payroll exceptions', () => base44.asServiceRole.entities.Schedule.list('-shift_date', 5000)),
        () => safeList('time entries for report matching', () => base44.asServiceRole.entities.TimeEntry.list('-clock_in', 5000)),
        () => safeList('daily activity reports', () => base44.asServiceRole.entities.DailyActivityReport.list('-report_date', 5000)),
        () => safeList('availability requests', () => base44.asServiceRole.entities.AvailabilityRequest.list('-requested_at', 1000)),
        () => safeList('access requests', () => base44.asServiceRole.entities.AccessRequest.list('-created_date', 1000)),
        () => safeList('shift reports', () => base44.asServiceRole.entities.ShiftReport.list('-created_date', 1000)),
        () => safeList('incident reports', () => base44.asServiceRole.entities.IncidentReport.list('-created_date', 1000)),
        () => safeList('trespass notices', () => base44.asServiceRole.entities.TrespassingNotice.list('-created_date', 1000)),
        () => safeList('parking violations', () => base44.asServiceRole.entities.ParkingViolation.list('-created_date', 1000)),
        () => safeList('criminal complaints', () => base44.asServiceRole.entities.CriminalComplaint.list('-created_date', 1000)),
        () => safeList('dispatcher logs', () => base44.asServiceRole.entities.DispatcherShiftReport.list('-created_date', 1000)),
        () => safeList('use-of-force reports', () => base44.asServiceRole.entities.UseOfForceReport.list('-created_date', 1000)),
        () => safeList('confidential reports', () => base44.asServiceRole.entities.ConfidentialReport.list('-created_date', 1000)),
        () => safeList('maintenance reports', () => base44.asServiceRole.entities.MaintenanceReport.list('-created_date', 1000)),
        () => safeList('open-door reports', () => base44.asServiceRole.entities.OpenDoorReport.list('-created_date', 1000)),
        () => safeList('expense reports', () => base44.asServiceRole.entities.ExpenseReport.list('-created_date', 1000)),
        () => safeList('shift bids', () => base44.asServiceRole.entities.ShiftBid.list('-created_date', 1000)),
        () => safeOptionalList('special coverage requests', () => base44.asServiceRole.entities.SpecialCoverageRequest.list('-created_date', 250)),
        () => safeOptionalList('schedule publication status', () => base44.asServiceRole.entities.ScheduleWeekStatus.list('-week_start_date', 100)),
        () => safeOptionalList('call-outs for attendance review', () => base44.asServiceRole.entities.CallOut.list('-call_out_date', 1500)),
      ]);
    }

    const now = easternParts();
    const fiveMinutesAgo = now.minutes - 5;
    const officerEmails = new Set((users || [])
      .filter((user:any) => [user.role, ...(Array.isArray(user.additional_roles) ? user.additional_roles : [])]
        .some((value:any) => normalized(value) === 'officer')
        && !user.disabled
        && !user.termination_date
        && !['terminated','suspended'].includes(normalized(user.employment_status))
        && !['terminated','suspended','disabled','pending'].includes(normalized(user.account_status)))
      .map((user:any) => normalized(user.email)).filter(Boolean));
    const userByEmail = new Map((users || []).filter((user: any) => user?.email)
      .map((user: any) => [normalized(user.email), user]));
    const userById = new Map((users || []).filter((user: any) => user?.id)
      .map((user: any) => [String(user.id), user]));
    const personFor = (row: any) => {
      const email = normalized(row?.officer_email || row?.email || row?.created_by);
      const user = userByEmail.get(email) || userById.get(String(row?.created_by_id || ''));
      return {
        email: email || user?.email || '',
        name: row?.officer_name || row?.full_name || displayName(user),
      };
    };

    const activeEntries = (entries || []).filter((entry: any) => entry.clock_in && !entry.clock_out && entry.archived !== true);
    const attendanceEntries = (entries || []).filter((entry: any) => entry.clock_in && entry.archived !== true);
    const missedClockIns = queueRole === 'hr' ? (schedules || []).filter((shift: any) => {
      if (shift.archived === true || shift.is_open === true || normalized(shift.officer_email) === 'open' || ['called_out','sent_home'].includes(normalized(shift.attendance_status))) return false;
      if (String(shift.shift_date || '') !== now.date) return false;
      const start = parseWallMinutes(shift.start_time);
      if (start < 0 || start > fiveMinutesAgo) return false;
      const scheduledStamp = wallStamp(now.date, start);
      return !attendanceEntries.some((entry: any) => {
        if (normalized(entry.officer_email) !== normalized(shift.officer_email)) return false;
        const inStamp = easternStamp(entry.clock_in);
        const outStamp = entry.clock_out ? easternStamp(entry.clock_out) : wallStamp(now.date, now.minutes);
        if (inStamp == null || scheduledStamp == null) return false;
        const alreadyOnDuty = outStamp != null && inStamp <= scheduledStamp + 5 && outStamp >= scheduledStamp - 5;
        const nearStart = Math.abs(inStamp - scheduledStamp) <= 240;
        const sameLocation = normalized(String(entry.location || '').split(':')[0].split(' - ')[0]) === normalized(String(shift.location || '').split(':')[0].split(' - ')[0]);
        return alreadyOnDuty || nearStart || (sameLocation && Math.abs(inStamp - scheduledStamp) <= 360);
      });
    }) : [];

    const lateReviewCutoff = Date.now() - 21 * 86400000;
    const lateClockOuts = queueRole === 'hr' ? (entries || []).flatMap((entry: any) => {
      if (!entry?.id || !entry.clock_in || !entry.clock_out || entry.archived === true || entry.payroll_adjustment_decision) return [];
      if (new Date(entry.clock_out).getTime() < lateReviewCutoff) return [];
      const clockIn = easternParts(entry.clock_in);
      const clockOut = easternParts(entry.clock_out);
      const sameDaySchedules = (schedules || []).filter((shift: any) =>
        shift.archived !== true
        && normalized(shift.officer_email) === normalized(entry.officer_email)
        && String(shift.shift_date || '').slice(0, 10) === clockIn.date
      );
      if (!sameDaySchedules.length) return [];
      const sameLocationSchedules = sameDaySchedules.filter((shift: any) =>
        normalized(shift.location) && normalized(shift.location) === normalized(entry.location)
      );
      const pool = sameLocationSchedules.length ? sameLocationSchedules : sameDaySchedules;
      const scheduled = [...pool].sort((left: any, right: any) =>
        Math.abs(parseWallMinutes(left.start_time) - clockIn.minutes)
        - Math.abs(parseWallMinutes(right.start_time) - clockIn.minutes)
      )[0];
      const startMinutes = parseWallMinutes(scheduled?.start_time);
      const endWallMinutes = parseWallMinutes(scheduled?.end_time);
      if (startMinutes < 0 || endWallMinutes < 0) return [];
      const scheduledEndMinutes = endWallMinutes <= startMinutes ? endWallMinutes + 1440 : endWallMinutes;
      const actualEndMinutes = clockOut.minutes + dayOffset(clockIn.date, clockOut.date) * 1440;
      const lateMinutes = Math.round(actualEndMinutes - scheduledEndMinutes);
      return lateMinutes > 0 ? [{ entry, scheduled, lateMinutes }] : [];
    }) : [];

    const dutyReports = [
      ...(dailyReports || []).map((report:any) => ({ ...report, report_date: report.report_date, source_report_type:'daily_activity_report' })),
      ...(shiftReports || []).map((report:any) => ({ ...report, report_date: report.report_date || report.shift_date, source_report_type:'shift_report' })),
    ].filter((report:any) => !['draft','rejected'].includes(normalized(report.status)));
    const recentCutoff = Date.now() - 21 * 86400000;
    const siteKey = (value:any) => normalized(String(value || '').split(':')[0].split(' - ')[0]);
    const missingReports = queueRole !== 'hr' ? (() => {
      const eligible = (entries || [])
        .filter((entry:any) => entry.clock_in && entry.clock_out && entry.archived !== true && entry.performance_exception !== true)
        .filter((entry:any) => officerEmails.has(normalized(entry.officer_email)))
        .filter((entry:any) => new Date(entry.clock_out).getTime() >= recentCutoff)
        .sort((a:any,b:any) => new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime());
      const sessions:any[] = [];
      const grouped = new Map<string, any[]>();
      for (const entry of eligible) {
        const email = normalized(entry.officer_email);
        if (!email) continue;
        if (!grouped.has(email)) grouped.set(email, []);
        grouped.get(email)!.push(entry);
      }
      for (const [email, officerEntries] of grouped.entries()) {
        let session:any = null;
        for (const entry of officerEntries) {
          const startMs = new Date(entry.clock_in).getTime();
          const endMs = new Date(entry.clock_out).getTime();
          if (!session || startMs > session.end_ms + 20*60*1000) {
            session = { officer_email:email, start_ms:startMs, end_ms:endMs, entries:[], sites:new Set<string>(), dates:new Set<string>() };
            sessions.push(session);
          }
          session.entries.push(entry);
          session.end_ms = Math.max(session.end_ms, endMs);
          session.sites.add(siteKey(entry.location));
          session.dates.add(easternParts(entry.clock_in).date);
        }
      }
      const missing = sessions.flatMap((session:any) => {
        const entryIds = new Set(session.entries.map((entry:any) => String(entry.id)));
        const covered = dutyReports.some((report:any) => {
          if (report.shift_id && entryIds.has(String(report.shift_id))) return true;
          const reportDate = String(report.report_date || report.shift_date || '');
          return session.dates.has(reportDate) && session.sites.has(siteKey(report.location));
        });
        if (covered) return [];
        const first = session.entries[0];
        const last = session.entries[session.entries.length - 1];
        return [{
          ...first,
          id:first.id,
          officer_email:session.officer_email,
          clock_in:first.clock_in,
          clock_out:last.clock_out,
          location:[...session.sites].filter(Boolean).join(' / ') || first.location,
          break_periods:session.entries.flatMap((entry:any) => Array.isArray(entry.break_periods) ? entry.break_periods : []),
          session_entry_ids:session.entries.map((entry:any) => entry.id),
        }];
      });
      const seenMissing = new Set<string>();
      return missing.filter((entry:any) => {
        const key = `${normalized(entry.officer_email)}|${easternParts(entry.clock_in).date}|${siteKey(entry.location)}`;
        if (seenMissing.has(key)) return false;
        seenMissing.add(key);
        return true;
      });
    })() : [];

    const reportSources = [
      ['Shift Report', shiftReports, ['submitted']],
      ['Daily Activity Report', dailyReports, ['submitted']],
      ['Incident Report', incidentReports, ['submitted', 'pending']],
      ['Trespass Notice', trespassNotices, ['active']],
      ['Parking Violation', parkingViolations, ['issued']],
      ['Criminal Complaint', criminalComplaints, ['submitted']],
      ['Dispatcher Shift Log', dispatcherLogs, ['submitted']],
      ['Use of Force Report', forceReports, ['submitted']],
      ['Confidential Report', confidentialReports, ['new', 'submitted', 'pending']],
      ['Maintenance Report', maintenanceReports, ['reported', 'in_progress']],
      ['Open Door Report', openDoorReports, ['open', 'referred']],
    ];
    const pendingReports = queueRole !== 'hr' ? reportSources.flatMap(([label, rows, statuses]: any[]) =>
      (rows || []).filter((row: any) => statuses.includes(normalized(row.status)))
        .map((row: any) => ({ ...row, queue_label: label }))
    ) : [];

    const openReviews = queueRole === 'hr'
      ? (reviews || []).filter((review: any) => normalized(review.workflow_stage) !== 'approved')
      : [];
    const annualDueMissing = queueRole === 'hr' ? (users || []).filter((user: any) => {
      if (!user?.hire_date || user?.termination_date || normalized(user.employment_status) === 'terminated') return false;
      const hire = String(user.hire_date).match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (!hire || now.year <= Number(hire[1])) return false;
      const due = `${now.year}-${hire[2]}-${hire[3]}`;
      if (due > now.date) return false;
      const key = `annual:${user.id}:${now.year}`;
      return !(reviews || []).some((review: any) => String(review.annual_review_key || '') === key);
    }) : [];

    const candidates: any[] = [];
    for (const shift of missedClockIns) {
      const person = personFor(shift);
      candidates.push({
        id: `missed-clock-${shift.id}`, source_id: String(shift.id), kind: 'missed_clock_in', priority: 'critical',
        title: 'Scheduled Officer Has Not Clocked In', person: person.name,
        detail: `${shift.start_time || 'Start time'} at ${shift.location || 'assigned location'} · over 5 minutes late`,
        page: 'ManageTimeEntries',
      });
    }
    // Profile certifications are the source of truth even if legacy CertificationTodo
    // rows were never generated. HR can see renewals without a manual alert scan.
    if (queueRole === 'hr') {
      const todayIso = now.date;
      const cutoffIso = addDays(todayIso, 60);
      for (const officer of users || []) {
        if (!officer?.email || officer.termination_date) continue;
        const certs = Array.isArray(officer.officer_certifications) ? officer.officer_certifications : [];
        for (const cert of certs) {
          const expires = String(cert.expiration_date || '').slice(0,10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(expires) || expires > cutoffIso) continue;
          const label = String(cert.training_name || cert.name || cert.course_id || 'Certification');
          const fingerprint = String(cert.course_id || label).toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,60);
          candidates.push({ id:`cert-profile-${officer.id}-${fingerprint}-${expires}`, source_id:String(officer.id), kind:'certification_renewal', priority:expires < todayIso ? 'critical' : 'high', title:'Officer Certification Renewal Required', person:displayName(officer), detail:`${label} expires ${expires} · ${officer.email}`, page:'AdminCertificationAlerts' });
        }
      }
    }
    for (const cert of certificationTodos.filter((row:any) => row.completed !== true)) {
      const person = personFor(cert);
      candidates.push({ id:`cert-renewal-${cert.id}`, source_id:String(cert.id), kind:'certification_renewal', priority:Number(cert.days_until_expiration) <= 0 ? 'critical' : 'high', title:'Officer Certification Renewal Required', person:cert.officer_name || person.name, detail:`${cert.certification_type || 'Certification'} expires ${cert.expiration_date || 'date unavailable'} · ${cert.officer_email || ''}`, page:'AdminCertificationAlerts' });
    }
    for (const callout of callOuts.filter((row: any) => row.voided !== true && ['called_out','sent_home','reassigned'].includes(normalized(row.call_out_type)))) {
      const person = personFor(callout);
      candidates.push({ id: `callout-review-${callout.id}`, source_id: String(callout.id), kind: 'call_out_review', priority: 'high', title: 'Officer Call-Out / Coverage Review', person: person.name, detail: `${callout.call_out_date} · ${callout.location || 'Scheduled assignment'} · ${callout.call_out_type} · ${callout.reason || 'Review coverage and attendance'}`, page: 'ManageTimeEntries' });
    }
    for (const item of lateClockOuts) {
      const person = personFor(item.entry);
      candidates.push({
        id: `late-clock-out-${item.entry.id}`,
        source_id: String(item.entry.id),
        kind: 'late_clock_out',
        priority: 'high',
        title: 'Late Clock-Out Requires Decision',
        person: person.name,
        detail: `${item.lateMinutes} minutes past the scheduled ${item.scheduled.end_time || 'end time'} at ${item.entry.location || item.scheduled.location || 'assigned location'} · approve or reject payroll treatment`,
        page: 'ManageTimeEntries',
      });
    }
    if (queueRole === 'admin') timeOff = await safeList('time-off requests', () => base44.asServiceRole.entities.TimeOffRequest.list('-created_date',1000));
    for (const row of (timeOff || []).filter(isPending)) {
      const person = personFor(row);
      candidates.push({ id: `pto-${row.id}`, source_id: String(row.id), kind: 'pto', priority: 'normal', title: 'PTO / Leave Request', person: person.name, detail: row.reason || 'Request awaiting decision', page: 'AdminPTOApproval' });
    }
    for (const row of openReviews) {
      const person = personFor(row);
      const stage = normalized(row.workflow_stage).replace(/_/g, ' ');
      candidates.push({ id: `review-${row.id}`, source_id: String(row.id), kind: 'performance_review', priority: stage === 'higher reviewer required' ? 'critical' : 'normal', title: 'Performance Review Pending', person: person.name, detail: stage || 'Review workflow requires action', page: 'AdminPerformanceReviews' });
    }
    for (const officer of annualDueMissing) {
      candidates.push({ id: `annual-due-${officer.id}`, source_id: String(officer.id), kind: 'annual_review_due', priority: 'critical', title: 'Annual Review Due', person: displayName(officer), detail: `Review has been due since ${String(officer.hire_date).slice(5)} anniversary`, page: 'AdminPerformanceReviews' });
    }

    for (const entry of missingReports) {
      const person = personFor(entry);
      candidates.push({
        id: `missing-dar-${entry.id}`, source_id: String(entry.id), kind: 'missing_report', priority: 'high',
        title: 'Required Site Report Missing', person: person.name,
        detail: `${easternParts(entry.clock_in).date} · ${entry.location || 'Location not listed'} · ${actualPaidHours(entry).toFixed(2)} worked hours`,
        page: 'AdminReports',
      });
    }
    for (const row of (availability || []).filter(isPending)) {
      const person = personFor(row);
      candidates.push({ id: `availability-${row.id}`, source_id: String(row.id), kind: 'availability', priority: 'normal', title: 'Availability Request', person: person.name, detail: 'Availability or assignment change awaiting scheduling review', page: 'AdminOfficerManagement' });
    }
    for (const row of (accessRequests || []).filter(isPending)) {
      candidates.push({ id: `access-${row.id}`, source_id: String(row.id), kind: 'access', priority: 'high', title: 'Pending User Access', person: row.full_name || row.email || 'New user', detail: `${row.requested_category || 'unsure'} access requested`, page: 'AdminUsers' });
    }
    for (const row of pendingReports) {
      const person = personFor(row);
      candidates.push({ id: `report-${row.queue_label}-${row.id}`, source_id: String(row.id), kind: 'report_review', priority: 'high', title: row.queue_label, person: person.name, detail: row.location || row.report_number || 'Submitted site report awaiting administrative review', page: 'AdminReports' });
    }
    for (const row of (expenseReports || []).filter(isPending)) {
      const person = personFor(row);
      candidates.push({ id: `expense-${row.id}`, source_id: String(row.id), kind: 'expense', priority: 'normal', title: 'Expense Approval', person: person.name, detail: `$${Number(row.amount || 0).toFixed(2)} · ${row.description || row.expense_date || 'Expense awaiting decision'}`, page: 'AdminExpenseApproval' });
    }
    for (const row of (shiftBids || []).filter(isPending)) {
      const person = personFor(row);
      candidates.push({ id: `shift-bid-${row.id}`, source_id: String(row.id), kind: 'shift_bid', priority: 'normal', title: 'Shift Bid Pending', person: person.name, detail: row.shift_name || row.shift_id || 'Open-shift bid awaiting scheduling decision', page: 'AdminShiftBids' });
    }
    for (const row of (specialCoverageRequests || []).filter(isPending)) {
      candidates.push({ id: `special-coverage-${row.id}`, source_id: String(row.id), kind: 'special_coverage', priority: 'high', title: 'Special Coverage Request', person: row.client_email || 'Client request', detail: `${row.location || 'Location pending'} · ${row.start_date || 'Start date pending'}`, page: 'AdminSpecialRequests' });
    }

    const easternWeekday = new Date(`${now.date}T12:00:00Z`).getUTCDay();
    if (queueRole === 'admin' && easternWeekday === 3) {
      const upcomingFriday = addDays(now.date, 2);
      const published = (weekStatuses || []).some((row: any) =>
        String(row.week_start_date || '') === upcomingFriday && row.is_ready === true
      );
      if (!published) {
        candidates.push({
          id: `weekly-schedule-${upcomingFriday}`, source_id: upcomingFriday, kind: 'weekly_schedule', priority: 'high',
          title: 'Publish Upcoming Schedule', person: 'Administrative Scheduling',
          detail: `Review staffing and publish the week beginning ${upcomingFriday}`,
          page: 'AdminScheduling',
        });
      }
    }

    // Duty and attendance reviews: officers whose recorded job duties or call-out
    // attendance need an administrative review in the trailing 30 days. The task
    // opens the review page where the whole period is inspected and closed out.
    const reviewWindowStart = addDays(now.date, -30);
    const reviewPeriod = now.date.slice(0, 7);
    const missedDutyByOfficer = new Map<string, { count: number; lastDate: string }>();
    for (const entry of missingReports) {
      const date = easternParts(entry.clock_in).date;
      if (!date || date < reviewWindowStart) continue;
      const email = normalized(entry.officer_email);
      if (!email) continue;
      const current = missedDutyByOfficer.get(email) || { count: 0, lastDate: date };
      missedDutyByOfficer.set(email, { count: current.count + 1, lastDate: date > current.lastDate ? date : current.lastDate });
    }
    for (const [email, summary] of missedDutyByOfficer) {
      if (summary.count < 2) continue;
      const officer = userByEmail.get(email);
      candidates.push({
        id: `duty-performance-${officer?.id || email}-${reviewPeriod}`,
        source_id: String(officer?.id || email),
        kind: 'job_duty_performance',
        priority: summary.count >= 4 ? 'critical' : 'high',
        title: 'Job duty performance review',
        person: officer ? displayName(officer) : email,
        detail: `${summary.count} required site reports missed since ${reviewWindowStart} · last ${summary.lastDate} · review duty compliance and take action`,
        page: 'AdminDutyAttendance',
      });
    }
    const callOutByOfficer = new Map<string, { count: number; lastDate: string }>();
    for (const row of (callOuts || [])) {
      if (row.voided === true || normalized(row.call_out_type) !== 'called_out') continue;
      const date = String(row.call_out_date || '').slice(0, 10) || easternParts(row.created_date).date;
      if (!date || date < reviewWindowStart) continue;
      const email = normalized(row.officer_email);
      if (!email) continue;
      const current = callOutByOfficer.get(email) || { count: 0, lastDate: date };
      callOutByOfficer.set(email, { count: current.count + 1, lastDate: date > current.lastDate ? date : current.lastDate });
    }
    for (const [email, summary] of callOutByOfficer) {
      if (summary.count < 2) continue;
      const officer = userByEmail.get(email);
      candidates.push({
        id: `callout-attendance-${officer?.id || email}-${reviewPeriod}`,
        source_id: String(officer?.id || email),
        kind: 'call_out_attendance',
        priority: summary.count >= 4 ? 'critical' : 'high',
        title: 'Call-out attendance review',
        person: officer ? displayName(officer) : email,
        detail: `${summary.count} call-outs since ${reviewWindowStart} · last ${summary.lastDate} · review attendance and take action`,
        page: 'AdminDutyAttendance',
      });
    }

    let supervisorMissingIds: Set<string> | null = null;
    if (queueRole === 'supervisor') {
      const scopedResponse = await base44.functions.invoke('getSupervisorScopedTasks', {peopleOnly:true});
      const scoped = scopedResponse?.data || scopedResponse;
      if (!Array.isArray(scoped?.assignedPeople)) throw new Error('Supervisor personnel scope unavailable');
      const emails = new Set(scoped.assignedPeople.flatMap((person:any)=>[person.email,...(person.email_aliases||[])].map(normalized)));
      supervisorMissingIds = new Set((entries||[]).filter((entry:any)=>emails.has(normalized(entry.officer_email))).map((entry:any)=>String(entry.id)));
      for(let i=candidates.length-1;i>=0;i--) if(candidates[i].kind==='missing_report'&&!supervisorMissingIds.has(String(candidates[i].source_id))) candidates.splice(i,1);
    }
    const allowedKinds = queueRole === 'hr'
      ? new Set(['missed_clock_in', 'late_clock_out', 'call_out_review', 'certification_renewal', 'pto', 'performance_review', 'annual_review_due'])
      : queueRole === 'supervisor'
        ? new Set(['report_review', 'missing_report'])
        : new Set(['pto', 'missing_report', 'availability', 'access', 'report_review', 'expense', 'shift_bid', 'special_coverage', 'weekly_schedule', 'job_duty_performance', 'call_out_attendance']);
    for (let index = candidates.length - 1; index >= 0; index -= 1) {
      if (!allowedKinds.has(String(candidates[index]?.kind || ''))) candidates.splice(index, 1);
    }

    const priorityOrder: Record<string, number> = { critical: 0, high: 1, normal: 2 };
    candidates.sort((a, b) => (priorityOrder[a.priority] ?? 9) - (priorityOrder[b.priority] ?? 9));

    // Duplicate state rows can exist from earlier race conditions. Always prefer a
    // manually completed state for the same stable task key so a task cannot
    // reappear after refresh just because an older open duplicate was returned.
    const stateByKey = new Map<string, any>();
    for (const state of roleStates) {
      const key = String(state.task_key);
      const current = stateByKey.get(key);
      if (!current) {
        stateByKey.set(key, state);
        continue;
      }
      const currentCompleted = normalized(current.status) === 'completed';
      const nextCompleted = normalized(state.status) === 'completed';
      if (nextCompleted && !currentCompleted) stateByKey.set(key, state);
      else if (nextCompleted === currentCompleted && String(state.completed_at || state.updated_date || '') > String(current.completed_at || current.updated_date || '')) stateByKey.set(key, state);
    }
    const candidateKeys = new Set(candidates.map(task => String(task.id)));
    const observedAt = new Date().toISOString();

    await settleLimited(candidates.filter(task => !stateByKey.has(String(task.id))).map(task => () =>
      base44.asServiceRole.entities.WorkQueueState.create({
        task_key: String(task.id),
        queue_role: queueRole,
        status: 'open',
        title: String(task.title || '').slice(0, 250),
        person: String(task.person || '').slice(0, 250),
        source_kind: String(task.kind || '').slice(0, 100),
        source_id: String(task.source_id || '').slice(0, 250),
        last_seen_at: observedAt,
      })
    ));

    await settleLimited(candidates.filter(task =>
      normalized(stateByKey.get(String(task.id))?.status) === 'auto_completed'
    ).map(task => () =>
      base44.asServiceRole.entities.WorkQueueState.update(stateByKey.get(String(task.id)).id, {
        status: 'open',
        last_seen_at: observedAt,
      })
    ));

    const loadErrorSet = new Set(loadErrors);
    const optionalErrorSet = new Set(optionalLoadErrors);
    const sourceAvailableForKind = (kindValue: unknown) => {
      const kind = normalized(kindValue);
      if (kind === 'missed_clock_in' || kind === 'late_clock_out') {
        return !loadErrorSet.has('schedules') && !loadErrorSet.has('time entries');
      }
      if (kind === 'certification_renewal') return !loadErrorSet.has('certification renewals');
      if (kind === 'call_out_review') return !loadErrorSet.has('call-outs');
      if (kind === 'pto') return !loadErrorSet.has('time-off requests');
      if (kind === 'performance_review' || kind === 'annual_review_due') {
        return !loadErrorSet.has('performance reviews') && !loadErrorSet.has('employee directory');
      }
      if (kind === 'missing_report') {
        return !loadErrorSet.has('time entries for report matching') && !loadErrorSet.has('daily activity reports');
      }
      if (kind === 'availability') return !loadErrorSet.has('availability requests');
      if (kind === 'access') return !loadErrorSet.has('access requests');
      if (kind === 'expense') return !loadErrorSet.has('expense reports');
      if (kind === 'shift_bid') return !loadErrorSet.has('shift bids');
      if (kind === 'special_coverage') return !optionalErrorSet.has('special coverage requests');
      if (kind === 'weekly_schedule') return !optionalErrorSet.has('schedule publication status');
      if (kind === 'report_review') {
        return ![
          'shift reports','daily activity reports','incident reports','trespass notices',
          'parking violations','criminal complaints','dispatcher logs','use-of-force reports',
          'confidential reports','maintenance reports','open-door reports',
        ].some(label => loadErrorSet.has(label));
      }
      return loadErrors.length === 0;
    };

    // Reconcile each task against the source that actually owns it. An unrelated
    // source outage must never preserve a stale "missed shift" after valid time
    // punches prove the officer attended or switched sites.
    await settleLimited(roleStates.filter((state: any) =>
      normalized(state.status) === 'open'
      && !candidateKeys.has(String(state.task_key))
      && sourceAvailableForKind(state.source_kind)
    ).map((state: any) => () =>
      base44.asServiceRole.entities.WorkQueueState.update(state.id, {
        status: 'auto_completed',
        completed_at: observedAt,
        completed_by: 'system',
        completion_note: 'Automatically completed because the underlying record no longer requires action.',
        last_seen_at: observedAt,
      })
    ));

    let tasks = candidates.filter(task => {
      const state = stateByKey.get(String(task.id));
      return normalized(state?.status) !== 'completed';
    });

    // When one source is temporarily unavailable, keep its previously confirmed
    // open tasks visible. This prevents work from disappearing and reappearing
    // across hourly refreshes or page reloads.
    if (loadErrors.length) {
      const destinationFor = (kind: string) => {
        if (kind === 'certification_renewal') return 'AdminCertificationAlerts';
        if (kind === 'call_out_review') return 'ManageTimeEntries';
        if (kind === 'call_out_attendance' || kind === 'job_duty_performance') return 'AdminDutyAttendance';
        if (kind === 'pto') return 'AdminPTOApproval';
        if (kind === 'performance_review' || kind === 'annual_review_due') return 'AdminPerformanceReviews';
        if (kind === 'missed_clock_in' || kind === 'late_clock_out') return 'ManageTimeEntries';
        if (kind === 'access') return 'AdminUsers';
        if (kind === 'availability') return 'AdminOfficerManagement';
        if (kind === 'expense') return 'AdminExpenseApproval';
        if (kind === 'shift_bid') return 'AdminShiftBids';
        if (kind === 'special_coverage') return 'AdminSpecialRequests';
        if (kind === 'weekly_schedule') return 'AdminScheduling';
        return 'AdminReports';
      };
      const retained = roleStates.filter((state: any) =>
        normalized(state.status) === 'open'
        && !candidateKeys.has(String(state.task_key))
        && !sourceAvailableForKind(state.source_kind)
      ).map((state: any) => ({
        id: String(state.task_key),
        source_id: String(state.source_id || ''),
        kind: normalized(state.source_kind),
        priority: 'high',
        title: state.title || 'Pending work item',
        person: state.person || 'Employee',
        detail: 'Retained from the last confirmed queue check while source data reloads.',
        page: destinationFor(normalized(state.source_kind)),
        retained: true,
      }));
      tasks = [...tasks, ...retained]
        .filter((task, index, rows) => rows.findIndex(item => String(item.id) === String(task.id)) === index);
    }
    const recentCompleted = roleStates
      .filter((state: any) => normalized(state.status) === 'completed'
        || (normalized(state.status) === 'auto_completed' && !candidateKeys.has(String(state.task_key))))
      .sort((a: any, b: any) => String(b.completed_at || '').localeCompare(String(a.completed_at || '')))
      .slice(0, 12);

    const heldTasks = tasks.filter(task => {
      const state = stateByKey.get(String(task.id));
      const owner = (users || []).find(user => String(user.id) === String(state?.assigned_to_id || ''));
      return isOutOfOffice(owner);
    });
    const heldIds = new Set(heldTasks.map(task => task.id));
    tasks = tasks.filter(task => !heldIds.has(task.id));
    if(supervisorMissingIds) tasks=tasks.filter(task=>task.kind!=='missing_report'||supervisorMissingIds.has(String(task.source_id)));
    if(scheduledJob)return Response.json({success:loadErrors.length===0,role:queueRole,total:tasks.length,held:heldTasks.length,load_errors:loadErrors,optional_load_errors:optionalLoadErrors},{status:loadErrors.length?503:200});
    const countKind = (kind: string) => tasks.filter(task => task.kind === kind).length;
    return Response.json({
      success: true,
      generated_at: observedAt,
      role: queueRole,
      queue_name: queueRole === 'hr' ? 'HR workforce queue' : queueRole === 'supervisor' ? 'Supervisor report queue' : 'Administrative site and access queue',
      load_errors: loadErrors,
      optional_load_errors: optionalLoadErrors,
      tasks,
      held_tasks: heldTasks,
      recently_completed: recentCompleted,
      counts: {
        total: tasks.length,
        missed_clock_ins: countKind('missed_clock_in'),
        late_clock_outs: countKind('late_clock_out'),
        missing_reports: countKind('missing_report'),
        pending_reports: countKind('report_review'),
        time_off: countKind('pto'),
        availability: countKind('availability'),
        access_requests: countKind('access'),
        performance_reviews: countKind('performance_review'),
        annual_reviews_due: countKind('annual_review_due'),
        expenses: countKind('expense'),
        shift_bids: countKind('shift_bid'),
        special_coverage: countKind('special_coverage'),
        weekly_schedule: countKind('weekly_schedule'),
        duty_performance_reviews: countKind('job_duty_performance'),
        call_out_attendance_reviews: countKind('call_out_attendance'),
        clocked_in: activeEntries.length,
        active_employees: (users || []).filter((user: any) => !user.termination_date).length,
      },
      active_entries: activeEntries,
      employees: users || [],
    });
  } catch (error) {
    console.error('getRoleWorkQueue failed', error);
    return Response.json({ error: error?.message || 'Unable to load the work queue' }, { status: 500 });
  }
});