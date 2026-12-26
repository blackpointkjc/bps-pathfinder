const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import {linkSubmittedReport} from './reportLink.ts';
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



const rolesOf = (user: any) => new Set((user?.additional_roles || []).map((role: unknown) => String(role).toLowerCase()));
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
const score = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 1 && number <= 5 ? Math.round(number) : null;
};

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
    if (isOutOfOffice(me)) return Response.json({error:'Assigned tasks are on hold until your return',held_until:me.out_of_office_return},{status:409});
    if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const roles = rolesOf(me);
    if (me.role !== 'admin' && !roles.has('supervisor') && !roles.has('full_access') && !(me.is_supervisor === true || ['corporal','first sergeant','sergeant','sgt','lieutenant','lt','lt colonel','lt col','lieutenant colonel','captain','major','colonel'].includes(String(me.rank || '').toLowerCase().replace(/[.]/g, '').trim()))) {
      return Response.json({ error: 'Supervisor access required' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const reviewId = String(body.reviewId || body.review_id || '');
    if (!reviewId) return Response.json({ error: 'reviewId required' }, { status: 400 });
    const review = await base44.asServiceRole.entities.PerformanceReview.get(reviewId);
    if (!review) return Response.json({ error: 'Review not found' }, { status: 404 });

    const stage = String(review.workflow_stage || (review.supervisor_review_pending ? 'supervisor_pending' : ''));
    if (stage !== 'supervisor_pending') {
      return Response.json({ error: 'This review is no longer waiting for supervisor ratings.' }, { status: 409 });
    }
    if (String(review.officer_id || '') === String(me.id || '')) {
      return Response.json({ error: 'You cannot submit the supervisor rating for your own performance review.' }, { status: 403 });
    }
    if (String(review.assigned_supervisor_id || '') !== String(me.id || '')) {
      return Response.json({ error: 'Only the assigned higher-ranking reviewer may submit this review.' }, { status: 403 });
    }

    const users = await base44.asServiceRole.entities.User.list(undefined, 5000);
    const officer = (users || []).find((user: any) => String(user.id || '') === String(review.officer_id || ''));
    if (!officer) {
      return Response.json({ error: 'The officer record for this review could not be verified.' }, { status: 409 });
    }
    if (!reviewerOutranks(me, officer)) {
      const assignmentIssue = `The assigned reviewer (${me.rank || 'unknown rank'}) does not outrank the officer (${officer.rank || 'unknown rank'}).`;
      await base44.asServiceRole.entities.PerformanceReview.update(review.id, {
        workflow_stage: 'higher_reviewer_required',
        higher_reviewer_required: true,
        assignment_issue: assignmentIssue,
        supervisor_review_pending: false,
        assigned_supervisor_id: '',
        assigned_supervisor_email: '',
        assigned_supervisor_name: '',
      }).catch(() => null);
      return Response.json({ error: 'This review cannot be completed by an equal or lower-ranked reviewer. A higher-ranking reviewer is required.' }, { status: 409 });
    }

    const ratings = {
      punctuality_rating: score(body.ratings?.punctuality_rating),
      professionalism_rating: score(body.ratings?.professionalism_rating),
      uniform_appearance_rating: score(body.ratings?.uniform_appearance_rating),
      communication_rating: score(body.ratings?.communication_rating),
      initiative_rating: score(body.ratings?.initiative_rating),
      overall_rating: score(body.ratings?.overall_rating),
    };
    if (Object.values(ratings).some(value => value == null)) {
      return Response.json({ error: 'Complete every supervisor rating from 1 through 5.' }, { status: 400 });
    }

    const now = new Date().toISOString();
    await base44.asServiceRole.entities.PerformanceReview.update(reviewId, {
      ...ratings,
      strengths: String(body.strengths ?? review.strengths ?? '').trim(),
      areas_for_improvement: String(body.areas_for_improvement ?? review.areas_for_improvement ?? '').trim(),
      goals: String(body.goals ?? review.goals ?? '').trim(),
      supervisor_notes: String(body.supervisorNotes ?? body.supervisor_notes ?? review.supervisor_notes ?? '').trim(),
      supervisor_rating_comments: String(body.supervisor_rating_comments ?? body.supervisorNotes ?? '').trim(),
      supervisor_submitted_at: now,
      supervisor_review_completed: true,
      supervisor_review_pending: false,
      supervisor_review_completed_by: me.email,
      supervisor_review_completed_date: now,
      workflow_stage: 'officer_pending',
      higher_reviewer_required: false,
      assignment_issue: '',
      officer_acknowledged: false,
      officer_signature_obtained: false,
    });

    await base44.asServiceRole.entities.Notification.create({
      recipient_email: review.officer_email,
      type: 'training_reminder',
      title: 'Performance Review Ready for Your Response',
      message: `${review.assigned_supervisor_name || 'Your supervisor'} submitted your performance ratings. Open My Reviews & Feedback to add your self-rating, comments, and electronic signature.`,
      priority: 'high',
      related_id: review.id,
      source_name: 'Performance Reviews',
    }).catch(() => null);

    const receipt=await linkSubmittedReport(base44.asServiceRole.entities,me,'PerformanceReview',await base44.asServiceRole.entities.PerformanceReview.get(reviewId));
    return Response.json({ success: true, workflow_stage: 'officer_pending',receipt });
  } catch (error) {
    console.error('completeSupervisorPerformanceReview failed', error);
    return Response.json({ error: error?.message || 'Unable to submit supervisor performance ratings' }, { status: 500 });
  }
});
