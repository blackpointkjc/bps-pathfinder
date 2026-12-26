const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import {verifiedPS} from './psVerification.ts';
import { createClientFromRequest } from 'npm:@base44/sdk';
import { buildPerformanceMetrics, reviewPayloadFromMetrics } from './metrics.ts';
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

const rolesOf = (user: any) => new Set((user?.additional_roles || []).map((role: unknown) => String(role).toLowerCase()));
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function readRowsWithRetry(label: string, loader: () => Promise<any[]>, optional = false) {
  let lastError: any = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const rows = await loader();
      return Array.isArray(rows) ? rows : [];
    } catch (error) {
      lastError = error;
      if (attempt < 2) await delay(450 * (attempt + 1));
    }
  }
  console.error(`managePerformanceReviews could not load ${label}`, lastError);
  if (optional) return [];
  throw lastError || new Error(`Unable to load ${label}`);
}
const emailKey = (value: unknown) => String(value || '').trim().toLowerCase();
const dateOnly = (value = new Date()) => value.toISOString().slice(0, 10);
const displayName = (user: any) => `${user?.first_name || ''} ${user?.last_name || ''}`.trim() || user?.full_name || user?.email || 'Supervisor';
const active = (user: any) => user && user.employment_status !== 'terminated' && user.employment_status !== 'on_leave' && !user.termination_date;
const RANK_ORDER = ['colonel', 'lt colonel', 'major', 'captain', 'lieutenant', 'first sergeant', 'sergeant', 'corporal', 'senior officer', 'officer', 'unarmed officer'];
const normalizeRank = (value: unknown) => {
  const normalized = String(value || '').trim().toLowerCase().replace(/\./g, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return normalized === 'lieutenant colonel' ? 'lt colonel' : normalized;
};
const rankLevel = (user: any) => RANK_ORDER.indexOf(normalizeRank(user?.rank));
const reviewerOutranks = (reviewer: any, officer: any) => {
  const reviewerLevel = rankLevel(reviewer);
  const officerLevel = rankLevel(officer);
  return reviewerLevel >= 0 && officerLevel >= 0 && reviewerLevel < officerLevel;
};
const rating = (value: unknown, fallback = 3) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(5, Math.max(1, Math.round(number))) : fallback;
};

async function resolveOfficer(base44: any, officerId: unknown, officerEmail: unknown) {
  const users = await readRowsWithRetry(
    'users',
    () => base44.asServiceRole.entities.User.list(undefined, 5000),
  );
  const teams = await readRowsWithRetry(
    'Teams identities',
    () => base44.asServiceRole.entities.MicrosoftTeamsIdentity.list('-updated_at', 2000),
    true,
  );
  const outlook = await readRowsWithRetry(
    'Outlook identities',
    () => base44.asServiceRole.entities.OutlookMailboxLink.list('-last_verified_at', 2000),
    true,
  );
  const id = String(officerId || '');
  const email = emailKey(officerEmail);
  if (id) {
    const match = (users || []).find((user: any) => String(user.id || '') === id);
    if (match) return { officer: match, users };
  }
  const linkedId = [
    ...(teams || []).filter((row: any) => [row.pathfinder_email, row.microsoft_email].some(value => emailKey(value) === email)),
    ...(outlook || []).filter((row: any) => [row.pathfinder_email, row.outlook_email].some(value => emailKey(value) === email)),
  ].map((row: any) => String(row.user_id || '')).find(Boolean);
  const officer = (users || []).find((user: any) =>
    (linkedId && String(user.id || '') === linkedId) ||
    [user.email, user.work_email, user.microsoft_email, user.outlook_email].some(value => emailKey(value) === email)
  );
  return { officer, users };
}

function randomIndex(length: number) {
  if (length <= 1) return 0;
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0] % length;
}

function chooseRotatingSupervisor(officer: any, users: any[], reviews: any[]) {
  const higherRanked = (users || []).filter((user: any) =>
    active(user) &&
    String(user.id || '') !== String(officer.id || '') &&
    rolesOf(user).has('supervisor') &&
    reviewerOutranks(user, officer)
  );
  if (!higherRanked.length) return null;

  const directSupervisor = higherRanked.find((user: any) => String(user.id || '') === String(officer.supervisor_id || ''));
  if (directSupervisor) return directSupervisor;

  // Without an explicit valid reporting-line assignment, use the closest
  // higher operational rank, then rotate only among reviewers at that rank.
  const closestLevel = Math.max(...higherRanked.map(rankLevel));
  const eligible = higherRanked.filter((user: any) => rankLevel(user) === closestLevel);
  const stats = new Map(eligible.map((user: any) => [String(user.id), { count: 0, last: 0 }]));
  for (const review of reviews || []) {
    const id = String(review.assigned_supervisor_id || '');
    const current = stats.get(id);
    if (!current) continue;
    current.count += 1;
    current.last = Math.max(current.last, new Date(review.supervisor_task_created_at || review.created_date || 0).getTime() || 0);
  }
  const minimumCount = Math.min(...eligible.map((user: any) => stats.get(String(user.id))?.count || 0));
  const leastUsed = eligible.filter((user: any) => (stats.get(String(user.id))?.count || 0) === minimumCount);
  const oldest = Math.min(...leastUsed.map((user: any) => stats.get(String(user.id))?.last || 0));
  const next = leastUsed.filter((user: any) => (stats.get(String(user.id))?.last || 0) === oldest);
  return next[randomIndex(next.length)];
}

async function notify(base44: any, recipient: string, title: string, message: string, reviewId: string) {
  if (!recipient) return;
  await base44.asServiceRole.entities.Notification.create({
    recipient_email: recipient,
    type: 'training_reminder',
    title,
    message,
    priority: 'high',
    related_id: reviewId,
    source_name: 'Performance Reviews',
  }).catch(() => null);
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

    const me = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 });
if(!await verifiedPS(base44,me,req))return Response.json({error:'Additional email verification required for Professional Standards',code:'PS_VERIFICATION_REQUIRED'},{status:403});
await base44.asServiceRole.entities.PSAudit.create({actor_id:me.id,actor_name:me.email,action:'legacy_workflow_access',details:'managePerformanceReviews'});
    const roles = rolesOf(me);
    if (me.role !== 'admin' && me.ps_role !== 'reviewer' && !roles.has('hr') && !roles.has('full_access')) {
      return Response.json({ error: 'HR access required' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'preview');

    if (action === 'list') {
      const reviews = await readRowsWithRetry(
        'performance reviews',
        () => base44.asServiceRole.entities.PerformanceReview.list('-review_date', 2000),
      );
      return Response.json({ success: true, reviews: reviews || [] });
    }

    if (action === 'approve_pay_adjustment') {
      if(me.role!=='admin'&&!roles.has('hr')&&!roles.has('full_access'))return Response.json({error:'HR payroll approval required'},{status:403});
      const review = await base44.asServiceRole.entities.PerformanceReview.get(String(body.review_id || ''));
      if (!review) return Response.json({ error: 'Performance review not found.' }, { status: 404 });
      const newRate = Number(review.suggested_hourly_rate);
      if (!Number.isFinite(newRate) || newRate <= 0) {
        return Response.json({ error: 'This review does not contain a valid pay recommendation.' }, { status: 400 });
      }
      const users = await readRowsWithRetry(
        'users',
        () => base44.asServiceRole.entities.User.list(undefined, 5000),
      );
      const officer = (users || []).find((user: any) =>
        (review.officer_id && String(user.id || '') === String(review.officer_id))
        || emailKey(user.email) === emailKey(review.officer_email)
      );
      if (!officer?.id) return Response.json({ error: 'Officer account not found.' }, { status: 404 });
      const now = new Date().toISOString();
      await base44.asServiceRole.entities.PerformanceReview.update(review.id, {
        pay_adjustment_approved: true,
        pay_adjustment_approved_by: me.email,
        pay_adjustment_date: now,
      });
      await base44.asServiceRole.entities.User.update(officer.id, { hourly_rate: newRate });
      await notify(base44, officer.email, 'Pay Adjustment Approved', `HR approved your new hourly rate of $${newRate.toFixed(2)}.`, review.id);
      return Response.json({ success: true, hourly_rate: newRate, officer_id: officer.id });
    }

    if (action === 'approve') {
      const review = await base44.asServiceRole.entities.PerformanceReview.get(String(body.review_id || ''));
      if (!review) return Response.json({ error: 'Performance review not found.' }, { status: 404 });
      if (review.workflow_stage !== 'hr_approval_pending') {
        return Response.json({ error: 'This review is not waiting for HR approval.' }, { status: 409 });
      }
      const finalRatings = {
        punctuality_rating: rating(body.ratings?.punctuality_rating, review.punctuality_rating),
        professionalism_rating: rating(body.ratings?.professionalism_rating, review.professionalism_rating),
        uniform_appearance_rating: rating(body.ratings?.uniform_appearance_rating, review.uniform_appearance_rating),
        communication_rating: rating(body.ratings?.communication_rating, review.communication_rating),
        initiative_rating: rating(body.ratings?.initiative_rating, review.initiative_rating),
        overall_rating: rating(body.ratings?.overall_rating, review.overall_rating),
      };
      const now = new Date().toISOString();
      await base44.asServiceRole.entities.PerformanceReview.update(review.id, {
        ...finalRatings,
        final_rating: finalRatings.overall_rating,
        workflow_stage: 'approved',
        hr_approved: true,
        hr_approved_by: me.email,
        hr_approved_at: now,
        hr_approval_notes: String(body.hr_approval_notes || '').trim(),
      });
      await Promise.all([
        notify(base44, review.officer_email, 'Performance Review Approved', 'HR approved your completed performance review. The final rating is now available in My Reviews & Feedback.', review.id),
        notify(base44, review.assigned_supervisor_email, 'Performance Review Approved by HR', `HR approved ${review.officer_name}'s completed performance review.`, review.id),
      ]);
      return Response.json({ success: true, workflow_stage: 'approved', final_ratings: finalRatings });
    }

    const start = String(body.review_period_start || '').slice(0, 10);
    const end = String(body.review_period_end || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
      return Response.json({ error: 'Select a valid review start and end date.' }, { status: 400 });
    }
    const { officer, users } = await resolveOfficer(base44, body.officer_id, body.officer_email);
    if (!officer || !active(officer)) return Response.json({ error: 'Active officer could not be found.' }, { status: 404 });

    const metrics = await buildPerformanceMetrics(base44, officer, start, end);
    if (action === 'preview') return Response.json({ success: true, metrics });
    if (action !== 'create') return Response.json({ error: 'Unsupported action.' }, { status: 400 });

    const existingReviews = await readRowsWithRetry(
      'review assignment history',
      () => base44.asServiceRole.entities.PerformanceReview.list('-supervisor_task_created_at', 5000),
    );
    const assignedSupervisor = chooseRotatingSupervisor(officer, users || [], existingReviews || []);
    const commonPayload = {
      ...reviewPayloadFromMetrics(metrics, body.review || {}),
      review_type: 'manual',
      review_date: dateOnly(),
      reviewer_email: me.email,
      reviewer_name: displayName(me),
      supervisor_review_completed: false,
      officer_acknowledged: false,
      officer_signature_obtained: false,
      hr_approved: false,
    };

    if (!assignedSupervisor) {
      const assignmentIssue = `No active supervisor currently outranks ${officer.rank || 'this officer'}.`;
      const review = await base44.asServiceRole.entities.PerformanceReview.create({
        ...commonPayload,
        workflow_stage: 'higher_reviewer_required',
        higher_reviewer_required: true,
        assignment_issue: assignmentIssue,
        supervisor_review_pending: false,
      });
      const adminRecipients = new Set((users || [])
        .filter((user: any) => active(user) && user.email && (user.role === 'admin' || rolesOf(user).has('hr') || rolesOf(user).has('full_access')))
        .map((user: any) => emailKey(user.email))
        .filter((email: string) => email && email !== emailKey(officer.email)));
      await Promise.all([
        notify(base44, officer.email, 'Higher-Ranking Reviewer Required', `Your performance review for ${start} through ${end} was created, but it cannot be assigned until an active reviewer above ${officer.rank || 'your rank'} is available.`, review.id),
        ...[...adminRecipients].map((recipient) => notify(base44, recipient, 'Performance Review Needs Higher-Ranking Reviewer', `${review.officer_name}'s review cannot be sent downward. Add or assign an active reviewer above ${officer.rank || 'the officer rank'}.`, review.id)),
      ]);
      return Response.json({ success: true, review, metrics, assigned_supervisor: null, warning: assignmentIssue });
    }

    const payload = {
      ...commonPayload,
      assigned_supervisor_id: assignedSupervisor.id,
      assigned_supervisor_email: assignedSupervisor.email,
      assigned_supervisor_name: displayName(assignedSupervisor),
      supervisor_task_created_at: new Date().toISOString(),
      assignment_round: (existingReviews || []).filter((item: any) => String(item.assigned_supervisor_id || '') === String(assignedSupervisor.id)).length + 1,
      workflow_stage: 'supervisor_pending',
      higher_reviewer_required: false,
      assignment_issue: '',
      supervisor_review_pending: true,
    };
    const review = await base44.asServiceRole.entities.PerformanceReview.create(payload);
    await Promise.all([
      notify(base44, assignedSupervisor.email, 'Performance Review Assigned', `HR assigned you ${review.officer_name}'s performance review because your rank is above the officer's. Submit your ratings and feedback in Supervisor Center.`, review.id),
      notify(base44, officer.email, 'Performance Review Started', `HR started your performance review for ${start} through ${end}. It was assigned up the chain of command to ${displayName(assignedSupervisor)}.`, review.id),
    ]);
    return Response.json({ success: true, review, metrics, assigned_supervisor: { id: assignedSupervisor.id, name: displayName(assignedSupervisor) } });
  } catch (error) {
    console.error('managePerformanceReviews failed', error);
    return Response.json({ error: error?.message || 'Unable to manage performance reviews' }, { status: 500 });
  }
});
