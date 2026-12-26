import { hasAccountingAccess } from '../../shared/businessRolePolicy.ts';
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

const DAY = 24 * 60 * 60 * 1000;
const parseDate = (value: string) => new Date(`${value}T12:00:00Z`);
const fmt = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (value: string, days: number) => fmt(new Date(parseDate(value).getTime() + days * DAY));
const diffDays = (a: string, b: string) => Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / DAY);

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const user = await base44.auth.me().then(__portalAppIdentity);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const roles = new Set((user.additional_roles || []).map((r: string) => String(r).toLowerCase()));
    const allowed = hasAccountingAccess(user);
    if (!allowed) return Response.json({ error: 'Accounting access required' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    if (body?.action === 'save' && body?.period) {
      const period = body.period;
      const { id, ...periodData } = period;
      const saved = id
        ? await base44.asServiceRole.entities.PayrollPeriod.update(id, periodData)
        : await base44.asServiceRole.entities.PayrollPeriod.create(periodData);
      return Response.json({ success: true, saved });
    }
    if (body?.action === 'delete' && body?.id) {
      await base44.asServiceRole.entities.PayrollPeriod.delete(body.id);
      return Response.json({ success: true });
    }

    const periods = await base44.asServiceRole.entities.PayrollPeriod.list('start_date', 1000);
    const sorted = [...(periods || [])].sort((a: any, b: any) => String(a.start_date).localeCompare(String(b.start_date)));
    if (sorted.length < 3) {
      return Response.json({ error: 'Enter the first three payroll periods before generating the rolling schedule.' }, { status: 400 });
    }

    const seed = sorted.slice(0, 3);
    const startIntervals = [diffDays(seed[0].start_date, seed[1].start_date), diffDays(seed[1].start_date, seed[2].start_date)];
    const cycleDays = Math.round((startIntervals[0] + startIntervals[1]) / 2);
    const periodLength = Math.round(seed.reduce((sum: number, p: any) => sum + diffDays(p.start_date, p.end_date) + 1, 0) / 3);
    const depositOffset = Math.round(seed.reduce((sum: number, p: any) => sum + diffDays(p.end_date, p.deposit_date), 0) / 3);
    if (cycleDays < 7 || cycleDays > 31 || periodLength < 7 || periodLength > 31) {
      return Response.json({ error: 'The first three periods do not form a reliable repeating pattern.' }, { status: 400 });
    }

    const now = new Date();
    const horizon = new Date(Date.UTC(now.getUTCFullYear() + 2, now.getUTCMonth(), now.getUTCDate(), 12));
    const existingStarts = new Set(sorted.map((p: any) => p.start_date));
    const generated: any[] = [];
    let cursor = sorted[sorted.length - 1];
    let nextNumber = Number(cursor.period_number || 0) + 1;
    let guard = 0;

    while (parseDate(cursor.end_date) < horizon && guard++ < 100) {
      const startDate = addDays(cursor.start_date, cycleDays);
      const endDate = addDays(startDate, periodLength - 1);
      const depositDate = addDays(endDate, depositOffset);
      const year = Number(startDate.slice(0, 4));
      if (nextNumber > 27) nextNumber = 1;
      const periodName = `PP ${String(nextNumber).padStart(2, '0')}-${year}`;
      const today = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
      const row = {
        period_name: periodName,
        start_date: startDate,
        end_date: endDate,
        deposit_date: depositDate,
        year,
        period_number: nextNumber,
        status: today < startDate ? 'upcoming' : today <= endDate ? 'current' : 'closed',
      };
      if (!existingStarts.has(startDate)) {
        generated.push(row);
        existingStarts.add(startDate);
      }
      cursor = row;
      nextNumber += 1;
    }

    if (generated.length) await base44.asServiceRole.entities.PayrollPeriod.bulkCreate(generated);

    const all = await base44.asServiceRole.entities.PayrollPeriod.list('start_date', 1000);
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
    await Promise.all((all || []).map((period: any) => {
      const status = period.status==='closed'||today>period.end_date?'closed':today<period.start_date?'upcoming':'current';
      return period.status === status ? Promise.resolve() : base44.asServiceRole.entities.PayrollPeriod.update(period.id, { status });
    }));

    return Response.json({ success: true, created: generated.length, through: generated.at(-1)?.end_date || cursor.end_date, pattern: { cycleDays, periodLength, depositOffset } });
  } catch (error) {
    console.error('maintainRollingPayrollPeriods failed', error);
    return Response.json({ error: error?.message || 'Unable to maintain payroll periods' }, { status: 500 });
  }
});