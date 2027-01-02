import {matchesPropertyMonitoringAddress} from "../../base44/shared/propertyMonitoringAddress.js";
import { normalizeRank } from '@/utils/rankPolicy';

const EASTERN_TIME_ZONE = 'America/New_York';

export const isCommandPerformanceExempt = officer => ['Major','Lt Colonel','Colonel'].includes(normalizeRank(officer?.rank));

export const emailKey = value => String(value || '').trim().toLowerCase();
// siteKey is shared with property-aware scoring and is declared below.

function dateParts(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: EASTERN_TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date);
  const get = type => Number(parts.find(p => p.type === type)?.value || 0);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute') };
}

export function easternDateKey(value) {
  const p = dateParts(value);
  return p ? `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}` : '';
}

export function easternTimeKey(value) {
  const p = dateParts(value);
  return p ? `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}` : '';
}

function wallClockMinute(dateKey, timeKey) {
  if (!dateKey || !timeKey) return null;
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = timeKey.split(':').map(Number);
  if (![y, m, d, hh, mm].every(Number.isFinite)) return null;
  return Math.floor(Date.UTC(y, m - 1, d) / 60000) + hh * 60 + mm;
}

function easternOffsetMinutes(date) {
  const zone = new Intl.DateTimeFormat('en-US', { timeZone: EASTERN_TIME_ZONE, timeZoneName: 'shortOffset' })
    .formatToParts(date).find(part => part.type === 'timeZoneName')?.value || 'GMT';
  const match = String(zone).match(/GMT([+-]?\d{1,2})(?::(\d{2}))?/);
  if (!match) return 0;
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  return hours < 0 ? hours * 60 - minutes : hours * 60 + minutes;
}

// Resolve an Eastern wall-clock date/time to the exact instant it represents, so a
// scheduled shift can be expressed as a real duty window.
export function easternWallToIso(dateKey, timeKey) {
  if (!dateKey || !timeKey) return null;
  const [y, m, d] = String(dateKey).slice(0, 10).split('-').map(Number);
  const [hh, mm] = String(timeKey).split(':').map(Number);
  if (![y, m, d, hh, mm].every(Number.isFinite)) return null;
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  return new Date(wall - easternOffsetMinutes(new Date(wall)) * 60000).toISOString();
}

function addDaysToDateKey(dateKey, days) {
  const [y, m, d] = String(dateKey).slice(0, 10).split('-').map(Number);
  if (![y, m, d].every(Number.isFinite)) return dateKey;
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function matchTimeEntryToSchedule(entry, schedules = []) {
  if (!entry?.clock_in) return null;
  const email = emailKey(entry.officer_email);
  const clockDate = easternDateKey(entry.clock_in);
  const clockTime = easternTimeKey(entry.clock_in);
  const clockWall = wallClockMinute(clockDate, clockTime);
  if (clockWall == null) return null;

  const candidates = schedules
    .filter(s => emailKey(s.officer_email) === email && s.archived !== true && s.is_open !== true && s.shift_date && s.start_time && s.end_time
      && (!siteKey(entry.location) || !siteKey(s.location) || siteKey(entry.location) === siteKey(s.location)))
    .map(schedule => {
      let start = wallClockMinute(schedule.shift_date, schedule.start_time);
      let end = wallClockMinute(schedule.shift_date, schedule.end_time);
      if (start == null || end == null) return null;
      if (end <= start) end += 1440;
      const inside = clockWall >= start && clockWall < end;
      const distance = Math.abs(clockWall - start);
      // Keep a broad window for genuinely late/early punches, but do not pair a punch
      // to an unrelated shift simply because it shares a calendar date.
      // A clock-in hours before a shift is not its arrival. Permit a one-hour
      // early clock-in for legitimate prep while keeping late-punch review broad.
      const plausible = clockWall >= start - 60 && clockWall <= Math.min(end, start + 240);
      return plausible ? { schedule, start, end, inside, distance } : null;
    })
    .filter(Boolean)
    .sort((a, b) => {
      // An early punch for the next scheduled block can fall inside a previous
      // block. Match the nearest scheduled START, not merely the first interval
      // containing the timestamp; otherwise valid early arrivals are misattributed.
      if (a.distance !== b.distance) return a.distance - b.distance;
      if (a.inside !== b.inside) return a.inside ? -1 : 1;
      return a.start - b.start;
    });

  return candidates[0]?.schedule || null;
}

function incidentTimeWall(report) {
  const date = String(report?.incident_date || '').slice(0, 10);
  const time = String(report?.incident_time || '').match(/\b(\d{1,2}):(\d{2})\b/);
  if (!date || !time) return null;
  return wallClockMinute(date, `${String(Number(time[1])).padStart(2, '0')}:${time[2]}`);
}

function isOfficerAuthoredIncident(report, officer) {
  const officerId = String(officer?.id || '');
  const officerEmail = emailKey(officer?.email);
  return Boolean(
    (officerId && String(report?.created_by_id || '') === officerId) ||
    (officerEmail && [report?.officer_email, report?.created_by, report?.created_by_email].some(value => emailKey(value) === officerEmail))
  );
}

function hasQualifyingIncident(incidents, officer, windowStart, windowEnd) {
  if (!Number.isFinite(windowStart) || !Number.isFinite(windowEnd) || windowEnd <= windowStart) return false;
  return incidents.some(report => {
    if (!isOfficerAuthoredIncident(report, officer) || ['draft', 'rejected'].includes(String(report?.status || '').toLowerCase())) return false;
    const incidentWall = incidentTimeWall(report);
    if (incidentWall == null) return false;

    // Overnight shifts are stored under the shift date. An incident entered as
    // 02:10 for an Aug 19 20:00-02:00 shift occurred on the Aug 20 calendar day,
    // even when the report keeps Aug 19 as its operational shift date. Accept the
    // adjacent-day representation only when it lands inside this exact early/late
    // punch window. Submitted/approved status is required; draft/rejected reports
    // never excuse the violation.
    return [incidentWall - 1440, incidentWall, incidentWall + 1440]
      .some(candidate => candidate >= windowStart && candidate <= windowEnd);
  });
}

const isReassignmentClockIn = entry => /\b(switched from|reassigned from|site switch|transferred from)\b/i.test(String(entry?.notes || ''));

export function calculatePunctuality(timeEntries = [], schedules = [], monthStart, monthEnd, incidents = [], officer = null) {
  const details = [];
  let onTime = 0;
  let late = 0;
  let missed = 0;
  let overrun = 0;
  let exempt = 0;
  const nowParts = dateParts(new Date());
  const nowWall = nowParts ? wallClockMinute(`${nowParts.year}-${String(nowParts.month).padStart(2, '0')}-${String(nowParts.day).padStart(2, '0')}`, `${String(nowParts.hour).padStart(2, '0')}:${String(nowParts.minute).padStart(2, '0')}`) : null;

  const eligibleSchedules = schedules.filter(schedule => {
    if (schedule?.archived === true || schedule?.is_open === true || !schedule?.shift_date || !schedule?.start_time || !schedule?.end_time) return false;
    // A shift the officer was called out of, or sent home from, is an administrative
    // absence already tracked in Duty & Attendance Review. It must never be scored
    // as a missed clock-in here, or the same absence is punished twice.
    if (['called_out', 'sent_home'].includes(String(schedule?.attendance_status || '').toLowerCase())) return false;
    if (monthStart && schedule.shift_date < monthStart) return false;
    if (monthEnd && schedule.shift_date > monthEnd) return false;
    let start = wallClockMinute(schedule.shift_date, schedule.start_time);
    let end = wallClockMinute(schedule.shift_date, schedule.end_time);
    if (start == null || end == null) return false;
    if (end <= start) end += 1440;
    // Score only shifts that have fully elapsed. This prevents an in-progress shift
    // from being marked missed before the officer still has a chance to clock in.
    return nowWall != null && end <= nowWall;
  });

  const usedEntries = new Set();
  for (const schedule of eligibleSchedules) {
    const candidates = timeEntries
      .filter(entry => entry?.clock_in && entry.archived !== true && !usedEntries.has(String(entry.id || '')))
      .map(entry => ({ entry, matched: matchTimeEntryToSchedule(entry, [schedule]) }))
      .filter(item => item.matched)
      .sort((a, b) => new Date(a.entry.clock_in).getTime() - new Date(b.entry.clock_in).getTime());
    let entry = candidates[0]?.entry || null;
    // An officer can already be on duty when another scheduled block begins
    // (overnight coverage, site reassignment, split coverage, or a corrected
    // schedule). Treat a time entry that spans the scheduled start as worked
    // coverage instead of falsely recording a missed/no-clock-in shift.
    if (!entry) {
      const scheduledStartWall = wallClockMinute(schedule.shift_date, schedule.start_time);
      const spanning = timeEntries
        .filter(candidate => candidate?.clock_in && candidate.archived !== true)
        .filter(candidate => emailKey(candidate.officer_email) === emailKey(schedule.officer_email))
        .filter(candidate => !siteKey(candidate.location) || !siteKey(schedule.location) || siteKey(candidate.location) === siteKey(schedule.location))
        .map(candidate => {
          const inWall = wallClockMinute(easternDateKey(candidate.clock_in), easternTimeKey(candidate.clock_in));
          const outWall = candidate.clock_out
            ? wallClockMinute(easternDateKey(candidate.clock_out), easternTimeKey(candidate.clock_out))
            : nowWall;
          return { candidate, inWall, outWall };
        })
        .filter(item => scheduledStartWall != null && item.inWall != null && item.outWall != null
          && item.inWall <= scheduledStartWall + 5 && item.outWall >= scheduledStartWall - 5)
        .sort((a,b) => Math.abs(a.inWall - scheduledStartWall) - Math.abs(b.inWall - scheduledStartWall))[0];
      if (spanning?.candidate) {
        entry = spanning.candidate;
        exempt++;
        details.push({
          status: 'covered_elsewhere',
          shift_date: schedule.shift_date,
          scheduled_start: schedule.start_time,
          scheduled_end: schedule.end_time,
          actual_clock_in: easternTimeKey(entry.clock_in),
          actual_clock_out: entry.clock_out ? easternTimeKey(entry.clock_out) : '',
          minutes_late: null,
          performance_exception: true,
          performance_exception_reason: 'Officer was already clocked in when this scheduled block began.',
          location: schedule.location || '',
          schedule_id: schedule.id,
          time_entry_id: entry.id,
        });
        continue;
      }
    }
    if (!entry) {
      missed++;
      details.push({
        status: 'missed',
        shift_date: schedule.shift_date,
        scheduled_start: schedule.start_time,
        actual_clock_in: '',
        minutes_late: null,
        location: schedule.location || '',
        schedule_id: schedule.id,
        time_entry_id: null,
      });
      continue;
    }

    usedEntries.add(String(entry.id || ''));

    // A destination TimeEntry created by the Time Clock "Switch Site" workflow is
    // a continuation/reassignment of an already-started duty period. Its new
    // clock_in timestamp is the reassignment time, not a fresh arrival time. Never
    // penalize that destination entry as "late" against an older schedule block.
    if (isReassignmentClockIn(entry)) {
      exempt++;
      details.push({
        status: 'reassigned',
        shift_date: schedule.shift_date,
        scheduled_start: schedule.start_time,
        scheduled_end: schedule.end_time,
        actual_clock_in: easternTimeKey(entry.clock_in),
        actual_clock_out: entry.clock_out ? easternTimeKey(entry.clock_out) : '',
        minutes_late: null,
        performance_exception: true,
        performance_overage_counted: false,
        performance_exception_reason: 'Site reassignment / Switch Site entry. Destination clock-in is not a new arrival.',
        location: schedule.location || '',
        schedule_id: schedule.id,
        time_entry_id: entry.id,
      });
      continue;
    }

    if (entry.performance_exception === true) {
      exempt++;
      details.push({
        status: 'exempt',
        shift_date: schedule.shift_date,
        scheduled_start: schedule.start_time,
        scheduled_end: schedule.end_time,
        actual_clock_in: easternTimeKey(entry.clock_in),
        actual_clock_out: entry.clock_out ? easternTimeKey(entry.clock_out) : '',
        minutes_late: null,
        performance_exception: true,
        performance_overage_counted: false,
        performance_exception_reason: entry.payroll_adjustment_reason || '',
        location: schedule.location || '',
        schedule_id: schedule.id,
        time_entry_id: entry.id,
      });
      continue;
    }
    const localDate = easternDateKey(entry.clock_in);
    const actual = easternTimeKey(entry.clock_in);
    const actualWall = wallClockMinute(localDate, actual);
    const scheduledWall = wallClockMinute(schedule.shift_date, schedule.start_time);
    if (actualWall == null || scheduledWall == null) continue;
    let scheduledEndWall = wallClockMinute(schedule.shift_date, schedule.end_time);
    if (scheduledEndWall != null && scheduledEndWall <= scheduledWall) scheduledEndWall += 1440;

    const minutesLate = Math.max(0, actualWall - scheduledWall);
    const minutesEarly = Math.max(0, scheduledWall - actualWall);
    let actualClockOut = '';
    let lateClockOutMinutes = 0;
    let actualOutWall = null;
    if (entry.clock_out) {
      actualClockOut = easternTimeKey(entry.clock_out);
      actualOutWall = wallClockMinute(easternDateKey(entry.clock_out), actualClockOut);
      lateClockOutMinutes = actualOutWall != null && scheduledEndWall != null ? Math.max(0, actualOutWall - scheduledEndWall) : 0;
    }

    // Clocking out late is neutral unless an administrator explicitly records
    // that the overrun should count toward performance. Approved relief delays
    // remain visible in the audit record but never lower the officer's score.
    const earlyIncidentException = false;
    const lateIncidentException = false;
    const earlyViolation = false;
    const lateClockOutViolation = lateClockOutMinutes > 5
      && entry.performance_overage_counted === true
      && entry.performance_exception !== true;
    const arrivalViolation = minutesLate > 5;
    const status = arrivalViolation ? 'late' : lateClockOutViolation ? 'overrun' : 'on_time';

    if (status === 'on_time') onTime++;
    else if (status === 'overrun') overrun++;
    else late++;
    details.push({
      status,
      shift_date: schedule.shift_date,
      scheduled_start: schedule.start_time,
      scheduled_end: schedule.end_time,
      actual_clock_in: actual,
      actual_clock_out: actualClockOut,
      minutes_late: minutesLate,
      minutes_early: minutesEarly,
      late_clock_out_minutes: lateClockOutMinutes,
      early_clock_in_violation: earlyViolation,
      late_clock_out_violation: lateClockOutViolation,
      early_incident_exception: earlyIncidentException,
      late_incident_exception: lateIncidentException,
      performance_exception: entry.performance_exception === true,
      performance_overage_counted: entry.performance_overage_counted === true,
      location: schedule.location || '',
      schedule_id: schedule.id,
      time_entry_id: entry.id,
    });
  }

  const total = onTime + late + missed + overrun;
  const commandExempt = isCommandPerformanceExempt(officer);
  // Attendance is measured from real schedule and time-clock records only: an
  // elapsed shift that was actually worked counts as attended. Clock-in timing
  // (early, on time or late) is informational and is excluded from the score, and
  // no rank receives an automatic 100%.
  const attended = onTime + late + overrun;
  const rawRate = total ? Math.round((attended / total) * 100) : null;
  const rate = rawRate;
  const punctualityRate = total ? Math.round((onTime / total) * 100) : null;
  return { rate, rawRate, punctualityRate, commandExempt, onTime, late, missed, overrun, attended, exempt, total,
    details: details.map(detail => ({ ...detail, command_exempt: false })) };
}

export function calculateBidStanding(bids = [], monthStart, monthEnd) {
  const monthly = bids.filter(bid => {
    const date = easternDateKey(bid.created_date);
    return date && (!monthStart || date >= monthStart) && (!monthEnd || date <= monthEnd);
  });
  const accepted = monthly.filter(b => b.status === 'accepted').length;
  const rejected = monthly.filter(b => b.status === 'rejected').length;
  const pending = monthly.filter(b => b.status === 'pending').length;
  const withdrawn = monthly.filter(b => b.status === 'withdrawn').length;
  // Only a bid that actually results in the officer receiving the shift is scoreable.
  // Pending bids and admin non-selection/rejection are neutral and do not lower performance.
  const scoredTotal = accepted;
  const score = accepted > 0 ? 100 : null;
  return { total: monthly.length, scoredTotal, accepted, rejected, pending, withdrawn, score };
}

const trainingRecordCompleted = row => row?.completed === true ||
  ['completed','complete','approved','passed','verified'].includes(String(row?.status||'').toLowerCase());
const normTraining = value=>String(value||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const validOfficerCredentials = user => (Array.isArray(user?.officer_certifications)?user.officer_certifications:[])
 .filter(cert=>{
   if(['expired','revoked','rejected','pending'].includes(String(cert.status||'').toLowerCase()))return false;
   const expiry=String(cert.expiration_date||'').slice(0,10);
   if(expiry && /^\d{4}-\d{2}-\d{2}$/.test(expiry) && expiry<easternDateKey(new Date()))return false;
   return cert.manually_verified===true || (['active','completed','approved','verified'].includes(String(cert.status||'').toLowerCase())&&Boolean(cert.certificate_number||cert.cert_file_url));
 });
const trainingMatchesCredential=(course,credentials)=>{
 const keys=[course?.course_id,course?.training_name,course?.title,course?.name].map(normTraining).filter(Boolean);
 if(!keys.length)return false;
 return credentials.some(cert=>{
   const names=[cert.course_id,cert.training_name,cert.certification_type].map(normTraining).filter(Boolean);
   return names.some(name=>keys.includes(name));
 });
};
export function calculateTrainingScore(user, modules = [], completions = [], assignments = []) {
  if (!user?.email) return { completed: 0, pending: 0, total: 0, percentage: null, pendingNames: [] };
  const aliases=new Set([user.email,user.work_email,user.pathfinder_email,user.microsoft_email,user.outlook_email,...(user.email_aliases||[])].map(emailKey).filter(Boolean));
  const belongs=row=>aliases.has(emailKey(row?.officer_email)) || (user?.id&&String(row?.officer_id||row?.user_id||'')===String(user.id));
  const credentials=validOfficerCredentials(user);
  const assignedModules = modules.filter(module => module.active !== false && (
    (module.assigned_to || []).some(email => aliases.has(emailKey(email))) ||
    (module.assigned_divisions || []).includes(user.division) ||
    (module.assigned_ranks || []).includes(user.rank) ||
    module.required === true
  ));
  const completedIds = new Set(completions.filter(item => trainingRecordCompleted(item) && belongs(item)).map(item => String(item.training_module_id)));
  const completedModule=module=>completedIds.has(String(module.id)) || trainingMatchesCredential(module,credentials);
  const moduleCompleted = assignedModules.filter(completedModule).length;
  const officerAssignments = assignments.filter(belongs);
  const assignmentDone=item=>trainingRecordCompleted(item) || trainingMatchesCredential(item,credentials);
  const assignmentApproved = officerAssignments.filter(assignmentDone).length;
  const assignmentPending = officerAssignments.filter(item => !assignmentDone(item)).length;
  const completed = moduleCompleted + assignmentApproved;
  const total = assignedModules.length + officerAssignments.length;
  const pending = Math.max(0, total - completed);
  const pendingNames = [
    ...assignedModules.filter(module => !completedModule(module)).map(module => module.title || 'Training module'),
    ...officerAssignments.filter(item => !assignmentDone(item)).map(item => `${item.training_name || 'Compliance item'} (${String(item.status || 'pending').replaceAll('_', ' ')})`),
  ];
  return { completed, pending, total, percentage: total ? Math.round((completed / total) * 100) : null, assignmentApproved, assignmentPending, complianceApproved: assignmentApproved, compliancePending: assignmentPending, pendingNames };
}

export function calculateQrPatrol(timeEntries = [], scans = [], checkpoints = [], monthStart, monthEnd) {
  const completedEntries = timeEntries.filter(entry => entry.clock_in && entry.clock_out && (!monthStart || easternDateKey(entry.clock_in) >= monthStart) && (!monthEnd || easternDateKey(entry.clock_in) <= monthEnd));
  const siteKey = value => String(value || '').split(' - ')[0].split(':')[0].trim().toLowerCase();
  const scansInWorkedTime = scans.filter(scan => {
    const stamp = new Date(scan.scanned_at).getTime();
    const localDate = scan.scanned_date || easternDateKey(scan.scanned_at);
    if (!Number.isFinite(stamp) || (monthStart && localDate < monthStart) || (monthEnd && localDate > monthEnd)) return false;
    return completedEntries.some(entry => stamp >= new Date(entry.clock_in).getTime() && stamp <= new Date(entry.clock_out).getTime());
  });

  let completedRounds = 0;
  let missedRounds = 0;
  completedEntries.forEach(entry => {
    const start = new Date(entry.clock_in);
    const end = new Date(entry.clock_out);
    const site = siteKey(entry.location);
    const required = checkpoints.filter(cp => cp.is_active !== false && cp.is_required !== false && siteKey(cp.property_site) === site);
    if (!required.length) return;
    const shiftScans = scansInWorkedTime.filter(scan => {
      const stamp = new Date(scan.scanned_at);
      return stamp >= start && stamp <= end && siteKey(scan.property_site) === site;
    });
    let windowStart = new Date(start);
    let guard = 0;
    while (windowStart < end && guard < 24) {
      guard++;
      const windowEnd = new Date(Math.min(end.getTime(), windowStart.getTime() + 30 * 60 * 1000));
      const scannedIds = new Set(shiftScans.filter(scan => scan.scan_status === 'success' && new Date(scan.scanned_at) >= windowStart && new Date(scan.scanned_at) <= windowEnd).map(scan => String(scan.checkpoint_id)));
      if (required.every(cp => scannedIds.has(String(cp.id)))) completedRounds++; else missedRounds++;
      windowStart = new Date(windowStart.getTime() + 60 * 60 * 1000);
    }
  });
  const totalRounds = completedRounds + missedRounds;
  return { totalScans: scansInWorkedTime.length, successScans: scansInWorkedTime.filter(scan => scan.scan_status === 'success').length, completedRounds, missedRounds, score: totalRounds ? Math.round((completedRounds / totalRounds) * 100) : null };
}

export function calculateClientFeedback(feedback = [], monthStart, monthEnd) {
  const monthly = feedback.filter(item => {
    const date = item.shift_date || easternDateKey(item.feedback_date || item.created_date);
    return date && (!monthStart || date >= monthStart) && (!monthEnd || date <= monthEnd) && Number(item.rating) > 0;
  });
  const avgRating = monthly.length ? monthly.reduce((sum, item) => sum + Number(item.rating || 0), 0) / monthly.length : null;
  const score = avgRating == null ? null : Math.round((avgRating / 5) * 100);
  const positive = monthly.filter(item => item.commendation === true || Number(item.rating) >= 4).length;
  const complaints = monthly.filter(item => item.complaint === true).length;
  return { count: monthly.length, avgRating, score, positive, complaints, items: monthly };
}

export function calculateSupervisorRating(reviews = [], monthStart, monthEnd) {
  const monthly = reviews.filter(review => {
    const date = review.review_date || easternDateKey(review.created_date);
    const effectiveRating = review.hr_approved === true && Number(review.final_rating) > 0
      ? Number(review.final_rating)
      : Number(review.overall_rating);
    return date && (!monthStart || date >= monthStart) && (!monthEnd || date <= monthEnd) && effectiveRating > 0;
  }).map(review => ({
    ...review,
    effective_rating: review.hr_approved === true && Number(review.final_rating) > 0
      ? Number(review.final_rating)
      : Number(review.overall_rating),
  }));
  const avgRating = monthly.length ? monthly.reduce((sum, review) => sum + Number(review.effective_rating || 0), 0) / monthly.length : null;
  return { count: monthly.length, avgRating, score: avgRating == null ? null : Math.round((avgRating / 5) * 100), items: monthly };
}

export function calculateRecognition(commendations = [], feedback = [], monthStart, monthEnd) {
  const monthlyCommendations = commendations.filter(item => {
    const date = easternDateKey(item.commendation_date || item.created_date);
    return date && (!monthStart || date >= monthStart) && (!monthEnd || date <= monthEnd);
  });
  const positiveFeedback = feedback.filter(item => {
    const date = item.shift_date || easternDateKey(item.feedback_date || item.created_date);
    return date && (!monthStart || date >= monthStart) && (!monthEnd || date <= monthEnd) && item.commendation === true;
  });
  const points = monthlyCommendations.reduce((sum, item) => sum + Number(item.points_awarded || 1), 0);
  const count = monthlyCommendations.length + positiveFeedback.length;
  // Recognition can lift the overall score when it exists; absence of recognition is never a deduction.
  return { count, points, commendations: monthlyCommendations, positiveFeedback, score: count ? 100 : null };
}

const siteKey = value => String(value || '').split(' - ')[0].split(':')[0].trim().toLowerCase();

function propertyForSite(site, locations = []) {
  const key = siteKey(site);
  return locations.find(loc => siteKey(loc.site_name) === key) || null;
}

function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371e3;
  const p1 = Number(lat1) * Math.PI / 180;
  const p2 = Number(lat2) * Math.PI / 180;
  const dLat = (Number(lat2) - Number(lat1)) * Math.PI / 180;
  const dLng = (Number(lng2) - Number(lng1)) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pointInPolygon(lat, lng, polygon = []) {
  const pts = (polygon || []).map(point => Array.isArray(point) ? [Number(point[0]), Number(point[1])] : [Number(point?.lat), Number(point?.lng)]).filter(pair => pair.every(Number.isFinite));
  if (pts.length < 3) return false;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [latI, lngI] = pts[i];
    const [latJ, lngJ] = pts[j];
    const intersects = ((lngI > lng) !== (lngJ > lng)) && (lat < ((latJ - latI) * (lng - lngI)) / ((lngJ - lngI) || Number.EPSILON) + latI);
    if (intersects) inside = !inside;
  }
  return inside;
}

function callMatchesProperty(call, site, locations = []) {
  if (call?.property_site && siteKey(call.property_site) === siteKey(site)) return true;
  const property = propertyForSite(site, locations);
  if (!property) return false;
  if (matchesPropertyMonitoringAddress(call, property)) return true;
  const lat = Number(call?.latitude);
  const lng = Number(call?.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    const polygon = property.property_monitoring_polygon?.length >= 3 ? property.property_monitoring_polygon : property.geofence_polygon;
    if (String(property.property_monitoring_boundary_type || '').toLowerCase() === 'polygon' && Array.isArray(polygon) && polygon.length >= 3) {
      if (pointInPolygon(lat, lng, polygon)) return true;
    }
    if (Number.isFinite(Number(property.latitude)) && Number.isFinite(Number(property.longitude))) {
      const radius = Number(property.property_monitoring_radius_meters || property.geofence_radius_meters || 100);
      if (distanceMeters(lat, lng, Number(property.latitude), Number(property.longitude)) <= radius) return true;
    }
  }
  const haystack = `${call?.location || ''} ${call?.address || ''}`.trim().toLowerCase();
  if (!haystack) return false;
  const names = [property.site_name, property.address, site].filter(Boolean).map(v => String(v).trim().toLowerCase());
  return names.some(name => name && (haystack.includes(name) || (haystack.length >= 5 && name.includes(haystack))));
}

function localWallMinute(dateKey, timeKey) {
  return wallClockMinute(dateKey, timeKey);
}

export function calculateJobDutyCompliance({
  officer = null,
  timeEntries = [],
  schedules = [],
  dailyReports = [],
  incidentReports = [],
  dispatchCalls = [],
  callOuts = [],
  qrScans = [],
  allTimeEntries = [],
  qrCheckpoints = [],
  dutyRules = [],
  locations = [],
  exemptions = [],
  monthStart,
  monthEnd,
} = {}) {
  const officerEmail = emailKey(officer?.email);
  const exemptKeys = new Set((exemptions || []).map(value => String(value)).filter(Boolean));
  const isExempt = key => Boolean(key) && exemptKeys.has(String(key));
  const evaluatedShifts = timeEntries.filter(entry => {
    if (!entry?.clock_in || entry?.archived === true || entry?.performance_exception === true) return false;
    if (officerEmail && emailKey(entry.officer_email) !== officerEmail) return false;
    const d = easternDateKey(entry.clock_in);
    return d && (!monthStart || d >= monthStart) && (!monthEnd || d <= monthEnd);
  });

  // Officers who never use the time clock (command staff, salaried posts) still owe
  // the duties of every shift they were scheduled to work. When an elapsed scheduled
  // shift has no overlapping clock-in and no recorded absence, score it from the
  // published schedule instead of silently ignoring the shift.
  const scheduleSessions = [];
  if (Array.isArray(schedules) && schedules.length) {
    const nowParts = dateParts(new Date());
    const nowWall = nowParts
      ? wallClockMinute(
          `${nowParts.year}-${String(nowParts.month).padStart(2, '0')}-${String(nowParts.day).padStart(2, '0')}`,
          `${String(nowParts.hour).padStart(2, '0')}:${String(nowParts.minute).padStart(2, '0')}`,
        )
      : null;
    const absentDates = new Set(
      (callOuts || [])
        .filter(item => item?.voided !== true && item?.active !== false
          && ['called_out', 'sent_home'].includes(String(item?.call_out_type || '').toLowerCase()))
        .map(item => String(item?.call_out_date || '').slice(0, 10))
        .filter(Boolean)
    );
    for (const schedule of schedules) {
      if (!schedule?.id || schedule.archived === true || schedule.is_open === true) continue;
      // Never charge another officer's scheduled shift to this officer.
      if (!officerEmail || emailKey(schedule.officer_email) !== officerEmail) continue;
      if (!schedule.shift_date || !schedule.start_time || !schedule.end_time) continue;
      if (monthStart && schedule.shift_date < monthStart) continue;
      if (monthEnd && schedule.shift_date > monthEnd) continue;
      const start = wallClockMinute(schedule.shift_date, schedule.start_time);
      let end = wallClockMinute(schedule.shift_date, schedule.end_time);
      if (start == null || end == null) continue;
      const crossesMidnight = end <= start;
      if (crossesMidnight) end += 1440;
      // Only a fully elapsed shift can be owed.
      if (nowWall == null) continue;
      const scheduleEndDate = crossesMidnight ? addDaysToDateKey(schedule.shift_date, 1) : schedule.shift_date;
      const todayDate = easternDateKey(new Date());
      if (scheduleEndDate > todayDate || (scheduleEndDate === todayDate && end % 1440 > nowWall % 1440)) continue;
      if (absentDates.has(String(schedule.shift_date).slice(0, 10))) continue;
      const coveredByClockIn = evaluatedShifts.some(entry => {
        const inWall = wallClockMinute(easternDateKey(entry.clock_in), easternTimeKey(entry.clock_in));
        const outWall = entry.clock_out
          ? wallClockMinute(easternDateKey(entry.clock_out), easternTimeKey(entry.clock_out))
          : (nowWall || inWall);
        return inWall != null && outWall != null && inWall < end && outWall > start;
      });
      if (coveredByClockIn) continue;
      const clockIn = easternWallToIso(schedule.shift_date, schedule.start_time);
      const clockOut = easternWallToIso(
        crossesMidnight ? addDaysToDateKey(schedule.shift_date, 1) : schedule.shift_date,
        schedule.end_time,
      );
      if (!clockIn || !clockOut) continue;
      scheduleSessions.push({
        id: `schedule-${schedule.id}`,
        officer_email: schedule.officer_email || officer?.email || '',
        location: schedule.location || '',
        clock_in: clockIn,
        clock_out: clockOut,
        schedule_id: schedule.id,
        from_schedule: true,
      });
    }
  }
  // A published shift with no time-clock evidence is an attendance-review matter,
  // NOT evidence the officer performed a shift and owed a DAR or incident report.
  // Only verified worked sessions can generate report-compliance findings.
  const evaluatedAll = evaluatedShifts;

  const activeRules = dutyRules.filter(rule => rule.active !== false);
  const ruleFor = site => activeRules.find(rule => siteKey(rule.property_site) === siteKey(site)) || null;

  // DAR is a shift/session obligation, not a TimeEntry-row obligation. Switch Site
  // creates a second TimeEntry for the destination property, so merge contiguous
  // entries for the same officer into one duty session before counting DARs.
  const sortedEntries = [...evaluatedAll].sort((a, b) => new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime());
  const darSessions = [];
  const darSessionByEntry = new Map();
  for (const entry of sortedEntries) {
    const start = new Date(entry.clock_in).getTime();
    const end = entry.clock_out ? new Date(entry.clock_out).getTime() : Date.now();
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const prior = darSessions[darSessions.length - 1];
    const priorEntry = prior?.entries?.[prior.entries.length - 1] || null;
    const priorSwitchTo = String(priorEntry?.notes || '').match(/\bswitched to\s+([^\n\r]+)/i)?.[1] || '';
    const currentSwitchFrom = String(entry?.notes || '').match(/\bswitched from\s+([^\n\r]+)/i)?.[1] || '';
    const explicitSwitchPair = Boolean(
      priorEntry
      && priorSwitchTo
      && currentSwitchFrom
      && siteKey(priorSwitchTo) === siteKey(entry.location)
      && siteKey(currentSwitchFrom) === siteKey(priorEntry.location)
      // A historical Time Clock bug could save the destination punch one calendar
      // day late. The explicit reciprocal Switch Site notes are authoritative for
      // pairing, but cap recovery at 30 hours so unrelated future shifts never merge.
      && start >= prior.end_ms
      && start - prior.end_ms <= 30 * 60 * 60 * 1000
    );
    const canMerge = prior && (start <= prior.end_ms + 20 * 60 * 1000 || explicitSwitchPair);
    const session = canMerge ? prior : {
      id: `session-${String(entry.id || start)}`,
      start_ms: start,
      end_ms: end,
      entries: [],
      sites: new Set(),
      dates: new Set(),
      active: !entry.clock_out,
    };
    if (!canMerge) darSessions.push(session);
    session.entries.push(entry);
    session.end_ms = Math.max(session.end_ms, end);
    session.active = session.active || !entry.clock_out;
    session.sites.add(siteKey(entry.location));
    session.dates.add(easternDateKey(entry.clock_in));
    darSessionByEntry.set(String(entry.id || ''), session);
  }

  const reportCreditsOfficer = report => {
    const attachedEmails = new Set((report?.attached_officer_emails || []).map(emailKey));
    const attachedIds = new Set((report?.attached_officer_ids || []).map(value => String(value)));
    return !officer
      || emailKey(report?.officer_email || report?.created_by || report?.created_by_email) === officerEmail
      || String(report?.created_by_id || '') === String(officer?.id || '')
      || attachedEmails.has(officerEmail)
      || attachedIds.has(String(officer?.id || ''));
  };

  // Incident compliance is tied to the property call itself. A submitted report linked to that call satisfies the call for all officers who were actively working that property at the time.
  const officerIncidents = incidentReports;
  const countedIncidentCalls = new Set();
  const officerCallOuts = callOuts.filter(item => !officer || emailKey(item.officer_email) === officerEmail);
  const allWorkedEntries = allTimeEntries.length ? allTimeEntries : timeEntries;
  const scannerWasWorkingAtSite = (scan, site, stamp) => allWorkedEntries.some(work => {
    if (!work?.clock_in || emailKey(work.officer_email) !== emailKey(scan.officer_email)) return false;
    const start = new Date(work.clock_in).getTime();
    const end = work.clock_out ? new Date(work.clock_out).getTime() : Date.now();
    return Number.isFinite(start) && Number.isFinite(end) && stamp >= start && stamp <= end && siteKey(work.location) === site;
  });
  const shiftDetails = [];
  const usedDarIds = new Set();
  let darRequired = 0, darCompleted = 0, darExcused = 0;
  let incidentRequired = 0, incidentCompleted = 0, incidentExcluded = 0, incidentExcused = 0;
  let qrRequired = 0, qrCompleted = 0, qrExcludedInvalid = 0, qrExcused = 0;

  evaluatedAll.forEach(entry => {
    const shiftDate = easternDateKey(entry.clock_in);
    const site = siteKey(entry.location);
    const rule = site ? ruleFor(site) : null;
    const shiftStartMs = new Date(entry.clock_in).getTime();
    const isActiveShift = !entry.clock_out;
    const shiftEndMs = entry.clock_out ? new Date(entry.clock_out).getTime() : Date.now();
    const ruleEffectiveDate = String(rule?.effective_date || rule?.created_date || '').slice(0, 10);
    const ruleIsEffective = Boolean(rule && (!ruleEffectiveDate || shiftDate >= ruleEffectiveDate));
    const detail = {
      shift_id: entry.id,
      shift_date: shiftDate,
      active: isActiveShift,
      property: propertyForSite(site, locations)?.site_name || String(entry.location || '').split(' - ')[0].split(':')[0] || 'Assigned post',
      daily_activity: { required: false, completed: false, report_id: null },
      incidents: { required: 0, completed: 0, excluded: 0, items: [] },
      qr: { required: 0, completed: 0, missed: 0, excluded_invalid: 0, excluded_items: [], required_checkpoint_names: [] },
    };

    // Count one DAR per continuous duty session. A Switch Site continuation
    // may contain several TimeEntry rows but it is still one duty period.
    const session = darSessionByEntry.get(String(entry.id || ''));
    const sessionLead = session?.entries?.[0] === entry;
    const requiresDar = Boolean(sessionLead && session && !session.active);
    if (requiresDar) {
      const darKey = `dar:${session?.id || entry.id || shiftDate}`;
      const darIsExempt = isExempt(darKey);
      detail.daily_activity.key = darKey;
      if (darIsExempt) {
        darExcused++;
        detail.daily_activity.excused = true;
      } else {
        darRequired++;
        detail.daily_activity.required = true;
      }
      detail.daily_activity.session_entry_ids = session.entries.map(item => item.id).filter(Boolean);
      detail.daily_activity.session_sites = [...session.sites].filter(Boolean);
      const matchingDar = darIsExempt ? null : dailyReports.find(report => {
        if ((String(report?.status||'').toLowerCase()==='rejected'||(String(report?.status||'').toLowerCase()==='draft'&&report.team_credit_source!=='schedule')) || usedDarIds.has(String(report?.id || ''))) return false;
        const reportId = String(report?.id || '');
        const shiftIds = new Set(session.entries.map(item => String(item.id || '')));
        if (report?.shift_id && shiftIds.has(String(report.shift_id))) return true;

        const reportSite = siteKey(report?.location);
        const reportDate = String(report?.report_date || '').slice(0, 10);
        const teamWindowMatch=report.team_credit_source==='schedule'&&Date.parse(report.team_window_start)<session.end_ms&&Date.parse(report.team_window_end)>session.start_ms;
        const siteDateMatch = session.sites.has(reportSite) && (teamWindowMatch || session.dates.has(reportDate));
        if(report.team_credit_source==='schedule'&&report.team_window_start&&!teamWindowMatch)return false;
        if (!siteDateMatch) return false;

        // A team DAR submitted by any officer working this post/session satisfies
        // the shared operational reporting requirement. Attached officers are
        // explicitly credited even when they moved sites before submission.
        return reportCreditsOfficer(report) || (report.team_credit_source!=='schedule'&&Boolean(reportId));
      });
      if (matchingDar) {
        usedDarIds.add(String(matchingDar.id));
        darCompleted++;
        detail.daily_activity.completed = true;
        detail.daily_activity.started = ['draft','in_progress'].includes(String(matchingDar.status||'').toLowerCase());
        detail.daily_activity.report_id = matchingDar.id;
        detail.daily_activity.report_author = matchingDar.officer_email || matchingDar.created_by_email || matchingDar.created_by || '';
        detail.daily_activity.shared_report = !reportCreditsOfficer(matchingDar);
      }
    }

    const calls = dispatchCalls.filter(call => {
      const stamp = new Date(call.time_received || call.created_date).getTime();
      if (!Number.isFinite(stamp) || stamp < shiftStartMs || stamp > shiftEndMs) return false;
      // Public CAD feeds are situational awareness, not an officer assignment.
      // An off-property agency response near a post must not create a missing
      // officer incident report. Only a verified internal unit dispatch is eligible.
      const assignedUnits = Array.isArray(call.assigned_units) ? call.assigned_units.map(v => String(v).toLowerCase()) : [];
      const officerIdentifiers = [officer?.id, officer?.unit_number, officer?.email].filter(Boolean).map(v => String(v).toLowerCase());
      const explicitlyAssigned = officerIdentifiers.some(id => assignedUnits.includes(id));
      if (!explicitlyAssigned) return false;
      if (call.source_channel || call.external_call_id || ['richmond','henrico','chesterfield','pulsepoint'].includes(String(call.source || '').toLowerCase())) return false;
      return callMatchesProperty(call, site, locations);
    });
    const allowedTypes = Array.isArray(rule?.incident_required_call_types) ? rule.incident_required_call_types.map(v => String(v).toLowerCase()) : [];
    // JobDutyRule defaults the property-call incident requirement to true, and the
    // duty-rule screen already reports an unconfigured site as "Required". A property
    // call during a shift therefore requires a report unless a rule explicitly opts
    // out, so sites without a rule row are no longer silently exempt.
    const requireIncident = Boolean(site)
      && (rule ? ruleIsEffective && rule.incident_report_required_for_property_calls !== false : true);

    if (requireIncident) {
      calls.forEach(call => {
        const callType = String(call.incident || call.incident_type || call.call_type || call.type || '').toLowerCase();
        if (allowedTypes.length && !allowedTypes.includes(callType)) return;
        const identity = String(call.original_call_id || call.id || call.call_id || '');
        if (!identity || countedIncidentCalls.has(identity)) return;
        countedIncidentCalls.add(identity);
        const incidentKey = `incident:${identity}`;
        if (isExempt(incidentKey)) {
          incidentExcused++;
          detail.incidents.items.push({
            call_id: identity,
            key: incidentKey,
            call_number: call.bps_reference || call.agency_cad_number || call.call_id || identity,
            call_type: call.incident || call.incident_type || 'Call for service',
            call_location: call.location || detail.property,
            status: 'excused',
          });
          return;
        }
        if (call.performance_decision?.excluded === true) {
          incidentExcluded++;
          detail.incidents.excluded++;
          detail.incidents.items.push({ call_id: identity, call_number: call.bps_reference || call.agency_cad_number || call.call_id || identity, call_type: call.incident || call.incident_type || 'Call for service', call_location: call.location || detail.property, status: 'excluded_admin', reason: call.performance_decision.reason === 'off_property' ? 'Off property' : 'Offsite', decision_by: call.performance_decision.created_by, decision_at: call.performance_decision.created_date });
          return;
        }
        const callDate = easternDateKey(call.time_received || call.created_date);
        const callTime = easternTimeKey(call.time_received || call.created_date);
        const callWall = localWallMinute(callDate, callTime);
        const reassignment = officerCallOuts.find(item => {
          if (!['reassigned', 'sent_home', 'called_out'].includes(item.call_out_type)) return false;
          if (siteKey(item.original_location || item.location) !== site) return false;
          const outWall = localWallMinute(item.call_out_date, item.call_out_time || '00:00');
          return outWall != null && callWall != null && callWall >= outWall;
        });
        if (reassignment) {
          incidentExcluded++;
          detail.incidents.excluded++;
          detail.incidents.items.push({ call_id: call.id, call_number: call.bps_reference || call.agency_cad_number || call.call_id || '', status: 'excluded_reassignment', reason: reassignment.call_out_type === 'reassigned' ? `Excluded after reassignment to ${reassignment.destination_location || 'another assignment'}` : `Excluded after officer was ${reassignment.call_out_type === 'sent_home' ? 'sent home' : 'called out'}` });
          return;
        }
        incidentRequired++;
        detail.incidents.required++;
        const callNumbers = [call.call_id, call.agency_cad_number, call.bps_reference].filter(Boolean).map(String);
        const report = officerIncidents.filter(ir => String(ir.status||'').toLowerCase()!=='rejected'&&(String(ir.status||'').toLowerCase()!=='draft'||ir.team_credit_source==='schedule')).find(ir =>
          String(ir.linked_call_id || '') === String(call.id || '') ||
          callNumbers.includes(String(ir.linked_call_number || '')) ||
          callNumbers.includes(String(ir.call_number || ''))
        );
        const callNumber = call.bps_reference || call.agency_cad_number || call.call_id || '';
        const callTypeLabel = call.incident || call.incident_type || call.call_type || 'Call for service';
        const callLocation = call.location || call.property_site || detail.property || '';
        const callTimestamp = call.time_received || call.created_date || '';
        if (report && String(report.status||'').toLowerCase()!=='rejected'&&(String(report.status||'').toLowerCase()!=='draft'||report.team_credit_source==='schedule')) {
          incidentCompleted++;
          detail.incidents.completed++;
          detail.incidents.items.push({
            call_id: call.id,
            key: incidentKey,
            call_number: callNumber,
            status: ['draft','in_progress'].includes(String(report.status||'').toLowerCase())?'in_progress':'completed',
            call_type: callTypeLabel,
            call_location: callLocation,
            call_time: callTimestamp,
            report_id: report.id,
            report_number: report.report_number || report.id,
            report_status: report.status,
          });
        } else {
          detail.incidents.items.push({
            call_id: call.id,
            key: incidentKey,
            call_number: callNumber,
            status: 'missing',
            call_type: callTypeLabel,
            call_location: callLocation,
            call_time: callTimestamp,
            report_id: null,
            report_number: '',
            report_status: 'missing',
          });
        }
      });
    }

    const ruleCreatedMs = rule?.created_date ? new Date(rule.created_date).getTime() : NaN;
    const effectiveQrRule = ruleIsEffective ? rule : null;
    const propertyCheckpoints = qrCheckpoints.filter(cp => {
      if (cp.is_active === false || siteKey(cp.property_site) !== site) return false;
      const created = cp.created_date ? new Date(cp.created_date).getTime() : NaN;
      return !Number.isFinite(created) || created <= shiftEndMs;
    });
    const explicitIds = new Set((effectiveQrRule?.required_checkpoint_ids || []).map(String));
    const mandatoryLabels = new Set((effectiveQrRule?.mandatory_location_labels || []).map(v => String(v).trim().toLowerCase()));
    let requiredCheckpoints = propertyCheckpoints.filter(cp => {
      if (explicitIds.size) return explicitIds.has(String(cp.id));
      if (mandatoryLabels.size) return mandatoryLabels.has(String(cp.location_label || '').trim().toLowerCase());
      return cp.is_required !== false;
    });
    // A duty rule can remain active after a checkpoint master row is removed. Do not
    // silently turn that into QR 0/0. Preserve explicit required checkpoint IDs and
    // recover their display names from historical scan snapshots when possible.
    if (explicitIds.size) {
      const knownIds = new Set(requiredCheckpoints.map(cp => String(cp.id)));
      for (const checkpointId of explicitIds) {
        if (knownIds.has(checkpointId)) continue;
        const snapshot = qrScans.find(scan => String(scan.checkpoint_id || '') === checkpointId && siteKey(scan.property_site) === site);
        requiredCheckpoints.push({
          id: checkpointId,
          checkpoint_name: snapshot?.checkpoint_name_snapshot || snapshot?.location_label_snapshot || `Checkpoint ${checkpointId.slice(-6)}`,
          location_label: snapshot?.location_label_snapshot || '',
          created_date: effectiveQrRule?.created_date || null,
          is_required: true,
          is_active: true,
        });
      }
    }
    // QR compliance cannot be scored when the site has no active checkpoint
    // records. A numeric scans-per-shift rule without a scannable code created
    // impossible obligations (for example Sherrill's false 0/32 result).
    const qrIsRequired = requiredCheckpoints.length > 0
      && (effectiveQrRule ? effectiveQrRule.qr_required === true : true);
    if (qrIsRequired) {
      const frequency = Math.max(1, Number(effectiveQrRule?.qr_frequency_minutes || 60));
      const windowMinutes = Math.max(1, Number(effectiveQrRule?.qr_window_minutes || 30));
      const siteSuccessfulScans = qrScans.filter(scan => {
        const stamp = new Date(scan.scanned_at).getTime();
        return scan.scan_status === 'success' && Number.isFinite(stamp) && stamp >= shiftStartMs && stamp <= shiftEndMs && siteKey(scan.property_site) === site;
      });
      const successful = siteSuccessfulScans.filter(scan => {
        const stamp = new Date(scan.scanned_at).getTime();
        return scannerWasWorkingAtSite(scan, site, stamp);
      });
      const excludedInvalid = siteSuccessfulScans.filter(scan => {
        const stamp = new Date(scan.scanned_at).getTime();
        return !scannerWasWorkingAtSite(scan, site, stamp);
      });
      qrExcludedInvalid += excludedInvalid.length;
      detail.qr.excluded_invalid = excludedInvalid.length;
      detail.qr.excluded_items = excludedInvalid.map(scan => ({
        scan_id: scan.id,
        officer_email: scan.officer_email,
        checkpoint_name: scan.checkpoint_name_snapshot || scan.location_label_snapshot || scan.checkpoint_id,
        scanned_at: scan.scanned_at,
        reason: 'Scanner was not clocked in at this property when the scan occurred',
      }));

      let obligationCount = 0;
      let obligationCompleted = 0;
      const missedObligations = [];
      const activationMs = Number.isFinite(ruleCreatedMs) && effectiveQrRule ? Math.max(shiftStartMs, ruleCreatedMs) : shiftStartMs;
      let windowStartMs = activationMs;
      let roundNumber = 1;
      while (windowStartMs < shiftEndMs && roundNumber <= 48) {
        const naturalWindowEndMs = windowStartMs + windowMinutes * 60000;
        const windowEndMs = Math.min(shiftEndMs, naturalWindowEndMs);
        // On an active shift, the current open QR window is pending rather than missed.
        if (isActiveShift && naturalWindowEndMs > Date.now()) break;
        for (const cp of requiredCheckpoints) {
          const cpCreatedMs = cp.created_date ? new Date(cp.created_date).getTime() : NaN;
          if (Number.isFinite(cpCreatedMs) && cpCreatedMs > windowEndMs) continue;
          obligationCount++;
          const scan = successful.find(item => {
            const stamp = new Date(item.scanned_at).getTime();
            return String(item.checkpoint_id) === String(cp.id) && stamp >= windowStartMs && stamp <= windowEndMs;
          });
          if (scan) obligationCompleted++;
          else missedObligations.push({
            round: roundNumber,
            checkpoint_id: cp.id,
            checkpoint_name: cp.checkpoint_name || cp.location_label || cp.id,
            window_start: new Date(windowStartMs).toISOString(),
            window_end: new Date(windowEndMs).toISOString(),
          });
        }
        windowStartMs += frequency * 60000;
        roundNumber++;
      }

      const ruleCoveredWholeShift = !Number.isFinite(ruleCreatedMs) || ruleCreatedMs <= shiftStartMs;
      const minimumPerShift = isActiveShift || !ruleCoveredWholeShift ? 0 : Math.max(0, Number(effectiveQrRule?.qr_scans_per_shift || 0));
      const requiredCount = Math.max(obligationCount, minimumPerShift);
      // Any successful site scan can satisfy only the extra minimum above the checkpoint/window obligations.
      const extraRequired = Math.max(0, minimumPerShift - obligationCount);
      const extraAvailable = Math.max(0, successful.length - obligationCompleted);
      const completedCount = Math.min(requiredCount, obligationCompleted + Math.min(extraRequired, extraAvailable));
      const qrKey = `qr:${entry.id || shiftDate}`;
      // An administrator can exempt the QR obligations of a shift (checkpoints not
      // available, equipment failure, post closed). Exempt obligations are removed
      // from the required total instead of being silently credited as completed.
      const qrExcusedForShift = isExempt(qrKey) ? Math.max(0, requiredCount - completedCount) : 0;
      qrExcused += qrExcusedForShift;
      qrRequired += requiredCount - qrExcusedForShift;
      qrCompleted += completedCount;
      detail.qr.key = qrKey;
      detail.qr.excused = qrExcusedForShift;
      detail.qr.required = requiredCount;
      detail.qr.completed = completedCount;
      detail.qr.missed = Math.max(0, requiredCount - completedCount - qrExcusedForShift);
      detail.qr.required_checkpoint_names = requiredCheckpoints.map(cp => cp.checkpoint_name || cp.location_label || cp.id);
      detail.qr.missed_obligations = missedObligations;
      detail.qr.frequency_minutes = frequency;
      detail.qr.window_minutes = windowMinutes;
    }

    shiftDetails.push(detail);
  });

  const darScore = darRequired ? Math.round((darCompleted / darRequired) * 100) : null;
  const incidentScore = incidentRequired ? Math.round((incidentCompleted / incidentRequired) * 100) : null;
  const qrScore = qrRequired ? Math.round((qrCompleted / qrRequired) * 100) : null;
  const totalRequired = darRequired + incidentRequired + qrRequired;
  const commandExempt = false;
  const totalMissed = Math.max(0, darRequired - darCompleted)
    + Math.max(0, incidentRequired - incidentCompleted)
    + Math.max(0, qrRequired - qrCompleted);
  // Job Duty must move when additional required duties are missed. A pure completion
  // ratio makes 0/8 and 0/15 both equal 0%, which hides the difference in performance.
  // Each missed required duty lowers Job Duty by 5 points, capped at zero.
  // Every missed required duty counts, at every rank, so an officer with
  // outstanding DARs, incident reports or QR obligations can never display 100%.
  const countedMissed = totalMissed;
  const score = totalRequired > 0 ? Math.max(0, 100 - (countedMissed * 5)) : null;

  return {
    score,
    commandExempt,
    countedMissed,
    exempted: darExcused + incidentExcused + qrExcused,
    dailyActivity: { commandExempt, required: darRequired, completed: darCompleted, excused: darExcused, missed: Math.max(0, darRequired - darCompleted), score: darScore },
    incidentReports: { commandExempt, required: incidentRequired, completed: incidentCompleted, excused: incidentExcused, excluded: incidentExcluded, missed: Math.max(0, incidentRequired - incidentCompleted), score: incidentScore },
    qrCompliance: { required: qrRequired, completed: qrCompleted, excused: qrExcused, missed: Math.max(0, qrRequired - qrCompleted), excludedInvalid: qrExcludedInvalid, score: qrScore },
    shifts: shiftDetails,
    dutySessions: darSessions.map(session => ({
      id: session.id,
      start_ms: session.start_ms,
      end_ms: session.end_ms,
      active: session.active,
      entry_ids: session.entries.map(entry => entry.id).filter(Boolean),
      sites: [...session.sites].filter(Boolean),
      dates: [...session.dates].filter(Boolean),
    })),
  };
}

export function calculateDarCompliance({ officer = null, timeEntries = [], dailyReports = [], monthStart, monthEnd } = {}) {
  const officerEmail = emailKey(officer?.email);
  const completedShifts = timeEntries.filter(entry => {
    if (!entry?.clock_in || !entry?.clock_out || entry?.archived === true) return false;
    if (officerEmail && emailKey(entry.officer_email) !== officerEmail) return false;
    const date = easternDateKey(entry.clock_in);
    return date && (!monthStart || date >= monthStart) && (!monthEnd || date <= monthEnd);
  });
  const officerReports = dailyReports.filter(report => {
    if (String(report?.status || '').toLowerCase() === 'draft') return false;
    return !officer || emailKey(report.officer_email || report.created_by || report.created_by_email) === officerEmail || String(report.created_by_id || '') === String(officer?.id || '');
  });
  const usedReportIds = new Set();
  const details = completedShifts.map(entry => {
    const date = easternDateKey(entry.clock_in);
    const site = siteKey(entry.location);
    const report = officerReports.find(row => {
      const id = String(row?.id || '');
      if (id && usedReportIds.has(id)) return false;
      if (row?.shift_id && String(row.shift_id) === String(entry.id)) return true;
      return !row?.shift_id && String(row?.report_date || '') === date && siteKey(row?.location) === site;
    });
    if (report?.id) usedReportIds.add(String(report.id));
    return {
      shift_id: entry.id,
      shift_date: date,
      property: String(entry.location || '').split(' - ')[0].split(':')[0] || 'Assigned post',
      completed: Boolean(report),
      report_id: report?.id || null,
    };
  });
  const required = details.length;
  const completed = details.filter(item => item.completed).length;
  const missed = Math.max(0, required - completed);
  return { required, completed, missed, score: required ? Math.round((completed / required) * 100) : null, details };
}

export function calculateCallOutAttendance(callOuts = [], schedules = [], monthStart, monthEnd, officer = null, exemptions = []) {
  const exemptKeys = new Set((exemptions || []).map(value => String(value)).filter(Boolean));
  const today = easternDateKey(new Date());
  const nowTime = easternTimeKey(new Date());
  const nowWall = wallClockMinute(today, nowTime);
  const monthlySchedules = schedules.filter(schedule => {
    const calledOut = schedule.attendance_status === 'called_out' || callOuts.some(item => item.original_shift_id === schedule.id && item.call_out_type === 'called_out' && item.voided !== true && item.active !== false);
    if ((schedule.archived === true && !calledOut) || schedule.is_open === true || !schedule.shift_date || !schedule.start_time) return false;
    if (monthStart && schedule.shift_date < monthStart) return false;
    if (monthEnd && schedule.shift_date > monthEnd) return false;
    const startWall = wallClockMinute(schedule.shift_date, schedule.start_time);
    return startWall != null && nowWall != null && startWall <= nowWall;
  });
  const recorded = callOuts.filter(item => {
    if (item.call_out_type !== 'called_out' || item.voided === true || item.active === false) return false;
    const date = item.call_out_date || easternDateKey(item.created_date);
    return date && (!monthStart || date >= monthStart) && (!monthEnd || date <= monthEnd);
  });
  // An administrator can exempt a call-out (approved leave, documented emergency).
  // The exempted call-out is removed from both the numerator cost and the scheduled
  // denominator so the officer is neither rewarded nor penalized for it.
  const excusedItems = recorded.filter(item => exemptKeys.has(`call_out:${item.id}`));
  const applicable = recorded.filter(item => !exemptKeys.has(`call_out:${item.id}`));
  const commandExempt = false;
  if (monthlySchedules.length === 0) return { score: null, rawScore: null, commandExempt, count: applicable.length, scheduled: 0, items: applicable, excusedItems };
  const denominator = Math.max(0, monthlySchedules.length - excusedItems.length);
  if (denominator === 0) return { score: null, rawScore: null, commandExempt, count: applicable.length, scheduled: 0, items: applicable, excusedItems };
  // Every recorded call-out lowers attendance at every rank. There is no automatic
  // 100% for command staff; the score always comes from the verified call-out rows.
  const score = Math.max(0, Math.round(((denominator - Math.min(denominator, applicable.length)) / denominator) * 100));
  return { score, rawScore: score, commandExempt, count: applicable.length, scheduled: monthlySchedules.length, items: applicable, excusedItems };
}

/** Average one verified score per officer. Missing/N/A officers do not enter
 * the numerator or denominator. 0% is a real score and MUST be included.
 * This is an equal-officer company metric, not a shift-weighted ratio. */
export function averageScoredOfficers(rows = [], scoreOf = row => row?.score, totalOfficers = rows.length) {
  const scores = (rows || []).map(row => scoreOf(row)).filter(value =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100
  );
  const total = Math.max(0, Number.isFinite(totalOfficers) ? totalOfficers : rows.length);
  const precise = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null;
  return {
    rate: precise == null ? null : Math.round(precise),
    preciseRate: precise == null ? null : Math.round(precise * 10) / 10,
    scoredOfficers: scores.length,
    unscoredOfficers: Math.max(0, total - scores.length),
    totalOfficers: total,
    scoreSum: scores.reduce((sum, score) => sum + score, 0),
  };
}

const boundedMetricScore = value => value == null ? null : Math.max(0, Math.min(100, Math.round(value)));

export function buildOverallPerformance({ punctuality, trainingScore = null, jobDuty = null, callOutAttendance = null, bidStanding, clientFeedback, supervisorRating, recognition }) {
  // Configured weights remain 55/15/15/3/3/3/3/3. A category with no actual
  // scoreable record is omitted rather than being displayed or counted as a fake
  // 100%. Explicit Major-and-above command credit is the policy exception.
  // The remaining categories are re-normalized across their configured
  // weights, so missing data is neutral without inventing performance records.
  const configured = [
    { label: 'Attendance', score: punctuality?.total > 0 && punctuality?.rate != null ? boundedMetricScore(punctuality.rate) : null, baseWeight: 55 },
    { label: 'Job Duty / Performance', score: jobDuty?.score != null ? boundedMetricScore(jobDuty.score) : null, baseWeight: 15 },
    { label: 'Call-Out Attendance', score: callOutAttendance?.score != null ? boundedMetricScore(callOutAttendance.score) : null, baseWeight: 15 },
    { label: 'Training Completion', score: boundedMetricScore(trainingScore), baseWeight: 3 },
    { label: 'Bid Standing', score: boundedMetricScore(bidStanding?.score), baseWeight: 3 },
    { label: 'Client Feedback', score: boundedMetricScore(clientFeedback?.score), baseWeight: 3 },
    { label: 'Supervisor Rating', score: boundedMetricScore(supervisorRating?.score), baseWeight: 3 },
    { label: 'Recognition', score: recognition?.score != null ? boundedMetricScore(recognition.score) : null, baseWeight: 3 },
  ];

  // Require at least one core operational metric before producing an overall grade.
  // Optional 3% categories alone can never manufacture a company/officer ranking.
  const coreScoreable = configured.slice(0, 3).filter(item => item.score != null);
  if (!coreScoreable.length) {
    return { score: null, categories: [], omitted: configured.filter(item => item.score == null).map(item => item.label) };
  }
  const scoreable = configured.filter(item => item.score != null);
  const activeWeight = scoreable.reduce((sum, item) => sum + item.baseWeight, 0);
  const score = Math.round(scoreable.reduce((sum, item) => sum + (item.score * item.baseWeight), 0) / activeWeight);
  const categories = scoreable.map(item => ({ label: item.label, score: item.score,
    weight: item.baseWeight, effectiveWeight: Math.round(item.baseWeight * 1000 / activeWeight) / 10 }));
  return {
    score,
    categories,
    omitted: configured.filter(item => item.score == null).map(item => item.label),
  };
}