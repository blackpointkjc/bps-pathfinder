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

    const me = await base44.auth.me().then(__portalAppIdentity);
    if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const roles = new Set((me.additional_roles || []).map((r: string) => String(r).toLowerCase()));
    if (!hasAccountingAccess(me)) {
      return Response.json({ error: 'Accounting access required' }, { status: 403 });
    }

    const input = await req.json().catch(() => ({}));
    const lowerStatus=(v:any)=>String(v||'').toLowerCase();
    const scope = String(input?.scope || 'full').trim().toLowerCase();
    // Load only the tables required by the active accounting screen; a full
    // 14-table read used to block every tab and exacerbate API 429s.
    const scopeTables: Record<string,string[]> = {
      payroll_settings: ['configs'],
      payroll: ['users','periods','payrollEntries','configs','timeEntries'],
      invoices: ['users','invoices','locations','configs'],
      expenses: ['users','expenseReports','companyExpenses','recurringBills'],
      profit: ['users','configs','payrollEntries','timeEntries','invoices','locations','expenseReports','companyExpenses','ptoUsage','schedules'],
      overview: ['users','periods','payrollEntries','expenseReports','companyExpenses','recurringBills','invoices','timeEntries','locations','schedules'],
      finance: ['users','periods','payrollEntries','configs','timeEntries','invoices','locations','expenseReports','companyExpenses','recurringBills','ptoUsage','schedules'],
      full: ['users','periods','payrollEntries','configs','timeEntries','invoices','locations','expenseReports','companyExpenses','recurringBills','timeOffRequests','ptoUsage','schedules'],
    };
    const selected = scopeTables[scope] || scopeTables.full;
    const loadErrors: string[] = [];
    const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    const tableLoads: Record<string, { label:string; load:() => Promise<any[]> }> = {
      users: {label:'employee directory',load:()=>base44.asServiceRole.entities.User.list('last_name',1500)},
      periods: {label:'payroll periods',load:()=>base44.asServiceRole.entities.PayrollPeriod.list('-start_date',160)},
      payrollEntries: {label:'payroll entries',load:()=>base44.asServiceRole.entities.PayrollEntry.list('-created_date',1500)},
      configs: {label:'payroll configuration',load:()=>base44.asServiceRole.entities.PayrollConfig.list('config_name',50)},
      timeEntries: {label:'time entries',load:()=>base44.asServiceRole.entities.TimeEntry.list('-clock_in',5000)},
      invoices: {label:'client invoices',load:()=>base44.asServiceRole.entities.Invoice.list('-created_date',500)},
      locations: {label:'locations',load:()=>base44.asServiceRole.entities.Location.list('site_name',100)},
      expenseReports: {label:'expense reimbursements',load:()=>base44.asServiceRole.entities.ExpenseReport.list('-created_date',2000)},
      companyExpenses: {label:'company expenses',load:()=>base44.asServiceRole.entities.CompanyExpense.list('-expense_date',2000)},
      recurringBills: {label:'recurring monthly bills',load:()=>base44.asServiceRole.entities.RecurringCompanyBill.list('next_due_date',1000)},
      timeOffRequests: {label:'time-off requests',load:()=>base44.asServiceRole.entities.TimeOffRequest.list('-created_date',2000)},
      ptoUsage: {label:'PTO usage',load:()=>base44.asServiceRole.entities.PTOUsage.list('-usage_date',5000)},
      schedules: {label:'schedules',load:()=>base44.asServiceRole.entities.Schedule.list('-shift_date',5000)},
    };
    const result: Record<string,any[]> = {};
    // Bounded concurrency improves latency without dumping every entity call
    // into the Base44 rate limiter simultaneously.
    let cursor = 0;
    const worker = async () => {
      while (cursor < selected.length) {
        const key = selected[cursor++];
        const source = tableLoads[key];
        let loaded = false;
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            const rows = await source.load();
            result[key] = Array.isArray(rows) ? rows : [];
            loaded = true;
            break;
          } catch (error:any) {
            const throttled=Number(error?.status||error?.response?.status)===429 || /rate limit|too many requests|\b429\b/i.test(String(error?.message||error));
            if (attempt < 3) {
              await delay(throttled ? 1200 * (attempt + 1) : 650 * (attempt + 1));
              continue;
            }
            console.error(`getAccountingData could not load ${source.label}`,error?.message || error);
          }
        }
        if (!loaded) {
          if (!loadErrors.includes(source.label)) loadErrors.push(source.label);
          result[key] = [];
        }
      }
    };
    await Promise.all(Array.from({length:scope==='invoices'?1:Math.min(2,selected.length)},()=>worker()));
    const {
      users=[], periods=[], payrollEntries=[], configs=[], timeEntries=[], invoices=[],
      locations=[], expenseReports=[], companyExpenses=[], recurringBills=[], timeOffRequests=[],
      ptoUsage=[], schedules=[],
    } = result;

    const clients = (users || []).filter((u: any) => {
      const r = new Set((u.additional_roles || []).map((x: string) => String(x).toLowerCase()));
      return !u.termination_date && (r.has('client') || String(u.rank || '').toLowerCase() === 'client' || String(u.user_type || '').toLowerCase() === 'client');
    });

    // A location's assigned_client_email can be an internal administrator and
    // must never automatically become the outgoing billing recipient.
    // Show only verified billing contacts and explicitly client-role accounts.
    const knownClients = new Set(clients.map((c:any)=>String(c.email||'').toLowerCase()));
    for (const site of locations || []) {
      const email=String(site.billing_contact_email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || knownClients.has(email)) continue;
      clients.push({email,full_name:String(site.assigned_client_name || site.client_name || email), billing_contact_only:true});
      knownClients.add(email);
    }

    // Server-calculated financial roll-up. Display only what was retrieved;
    // source failures are returned as partial and never silently treated as $0.
    let financialSummary: any = null;
    if (scope === 'overview' || scope === 'finance' || scope === 'full' || scope === 'profit') {
      const now = new Date();
      const easternDay = (date:Date) => new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
      const today=easternDay(now);
      const current = periods.find((p:any)=>p.start_date<=today&&p.end_date>=today);
      const requestedStart=String(input?.start_date||'');
      const requestedEnd=String(input?.end_date||'');
      if((requestedStart&&!/^\d{4}-\d{2}-\d{2}$/.test(requestedStart))||(requestedEnd&&!/^\d{4}-\d{2}-\d{2}$/.test(requestedEnd)))return Response.json({error:'Valid financial start and end dates are required'},{status:400});
      const rangeStart=requestedStart||'1900-01-01';
      const rangeEnd=requestedEnd||today;
      if(rangeEnd<rangeStart)return Response.json({error:'End date must be on or after start date'},{status:400});
      const inRange=(value:any)=>{const raw=String(value||'');if(!raw)return false;const day=/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw:easternDay(new Date(raw));return day>=rangeStart&&day<=rangeEnd;};
      const overlaps=(start:any,end:any)=>String(end||'')>=rangeStart&&String(start||'')<=rangeEnd;
      const siteOf=(v:any)=>String(v||'').split(/\s*(?::|\s-\s)\s*/)[0].trim();
      const locationBySite=new Map(locations.map((row:any)=>[siteOf(row.site_name),row]));
      let serviceHours=0,earnedRevenue=0,onDuty=0,unverifiedRates=0;
      const approvedInvoiceRates=new Map<string,number>();
      for (const invoice of invoices) {
        // An already-reconciled invoice itemizes the approved rate per shift;
        // the older `billing_rate_verified_at` flag was only populated by manual
        // overrides. It is not required for a valid, reviewed invoice.
        if (invoice.billing_review_required===true || ['void','cancelled'].includes(String(invoice.status||'').toLowerCase())) continue;
        let shifts:any[]=[];
        try {shifts=JSON.parse(invoice.shifts||'[]');}catch{}
        for(const shift of (Array.isArray(shifts)?shifts:[])) {
          if(shift.clockIn && Number(shift.rate||invoice.billing_rate_verified_value)>0) approvedInvoiceRates.set(`${siteOf(invoice.site_name)}|${shift.clockIn}`,Number(shift.rate||invoice.billing_rate_verified_value));
        }
      }
      for (const entry of timeEntries) {
        if (!entry?.clock_in || entry.archived===true) continue;
        const day=easternDay(new Date(entry.clock_in));
        if(day<rangeStart||day>rangeEnd) continue;
        const start=Date.parse(entry.clock_in),end=entry.clock_out?Date.parse(entry.clock_out):Date.now();
        if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)continue;
        const breaks=(Array.isArray(entry.break_periods)?entry.break_periods:[]).reduce((sum:number,row:any)=>{
          const a=Date.parse(row.start), b=row.end?Date.parse(row.end):(entry.on_break?end:NaN);
          return Number.isFinite(a)&&Number.isFinite(b)&&b>a?sum+Math.max(0,Math.min(b,end)-Math.max(a,start)):sum;
        },0);
        const hours=Math.max(0,(end-start-breaks)/3600000);
        const site=siteOf(entry.location);
        const location=locationBySite.get(site) as any;
        const scheduled=schedules.find((shift:any)=>shift.archived!==true&&String(shift.officer_email||'').toLowerCase()===String(entry.officer_email||'').toLowerCase()&&siteOf(shift.location)===site&&String(shift.shift_date||'').slice(0,10)===day);
        const unarmed=/\bunarmed\b/i.test(`${scheduled?.site_details||''} ${scheduled?.special_instructions||''}`);
        const type=String(scheduled?.shift_type||'normal').toLowerCase();
        let field=unarmed?'site_bill_rate_unarmed':'site_bill_rate';
        if(type==='holiday_coverage')field=unarmed?'site_bill_rate_holiday_unarmed':'site_bill_rate_holiday_armed';
        else if(type==='rush_coverage')field=unarmed?'site_bill_rate_rush_unarmed':'site_bill_rate_rush_armed';
        const history=(Array.isArray(location?.site_rate_history)?location.site_rate_history:[]).filter((item:any)=>item.effective_date&&Number(item.rate)>0).sort((a:any,b:any)=>String(a.effective_date).localeCompare(String(b.effective_date)));
        const historical=history.filter((item:any)=>String(item.effective_date)<=day).at(-1);
        const standard=Number(historical?.rate)||Number(location?.site_bill_rate)||0;
        const special=type==='holiday_coverage'||type==='rush_coverage'||unarmed;
        const laterRateChange=history.some((item:any)=>String(item.effective_date)>day);
        const approved=approvedInvoiceRates.get(`${site}|${entry.clock_in}`);
        const rate=approved|| (special?(Number(location?.[field])||standard):standard);
        if (!location || rate<=0 || (!approved && ((history.length>0&&!historical) || (special&&laterRateChange)))) unverifiedRates++;
        serviceHours+=hours;earnedRevenue+=hours*rate;
        if(!entry.clock_out)onDuty++;
      }
      // One reconciled company-wide ledger is shared by the dashboard,
      // invoice center, payroll center and profitability. Duplicates for the
      // exact same site/service period count only once in financial totals.
      const canonical = new Map<string,any>();
      for (const invoice of invoices) {
        if(['void','cancelled'].includes(String(invoice.status||'').toLowerCase())) continue;
        const key=`${siteOf(invoice.site_name).toLowerCase()}|${invoice.period_start}|${invoice.period_end}`;
        const current=canonical.get(key);
        const priority=(record:any)=>String(record.status||'').toLowerCase()==='paid'?4:['sent','pending','partial','overdue'].includes(String(record.status||'').toLowerCase())?3:1;
        if(!current||priority(invoice)>priority(current)||(priority(invoice)===priority(current)&&String(invoice.created_date||'')<String(current.created_date||''))) canonical.set(key,invoice);
      }
      const uniqueInvoices=[...canonical.values()].filter((invoice:any)=>invoice.period_start&&invoice.period_end?overlaps(invoice.period_start,invoice.period_end):inRange(invoice.created_date));
      // The report's invoice-review warning must follow the actual unresolved
      // invoice ledger, not inferred provisional shift rates. Otherwise it can
      // linger even after every affected invoice was reconciled.
      const unresolvedInvoices=uniqueInvoices.filter((invoice:any)=>invoice.billing_review_required===true).length;
      // A historical row labeled Sent does not prove email delivery. Only
      // provider-accepted issues or payments explicitly recorded by Accounting
      // are recognized in receivables; unknown legacy sending stays in review.
      const billableInvoices=uniqueInvoices.filter((row:any)=>{
        const state=String(row.status||'').toLowerCase();
        return state==='paid'||Number(row.amount_paid||0)>0||(['sent','pending','partial','overdue'].includes(state)&&String(row.delivery_status||'').toLowerCase()==='accepted');
      });
      const billedTotal=billableInvoices.reduce((sum:number,row:any)=>sum+Number(row.total_amount||0),0);
      const clientPayments=billableInvoices.reduce((sum:number,row:any)=>{
        const paid=Number(row.amount_paid||0);
        return sum+(paid>0?Math.min(Number(row.total_amount||0),paid):String(row.status||'').toLowerCase()==='paid'?Number(row.total_amount||0):0);
      },0);
      const outstanding=Math.max(0,billedTotal-clientPayments);
      const lateFees=billableInvoices.reduce((sum:number,row:any)=>sum+Number(row.late_fee_amount||0),0);
      const relevantPayroll=(payrollEntries||[]).filter((row:any)=>overlaps(row.pay_period_start,row.pay_period_end));
      const recordedPayroll=relevantPayroll.reduce((sum:number,row:any)=>sum+Number(row.gross_pay||0),0);
      const approvedPayroll=relevantPayroll.filter((row:any)=>['approved','paid'].includes(lowerStatus(row.status))).reduce((sum:number,row:any)=>sum+Number(row.gross_pay||0),0);
      const payrollPaid=relevantPayroll.filter((row:any)=>lowerStatus(row.status)==='paid').reduce((sum:number,row:any)=>sum+Number(row.gross_pay||0),0);
      const pendingPayroll=Math.max(0,recordedPayroll-approvedPayroll);
      const reimbursable=(expenseReports||[]).filter((row:any)=>['approved','reimbursed','paid'].includes(lowerStatus(row.status))&&inRange(row.expense_date||row.created_date)).reduce((sum:number,row:any)=>sum+Number(row.amount||0),0);
      // PAYROLL- and OFFICER-EXP- are financial mirror rows; including them
      // again here double counts the wages/reimbursements already listed above.
      const operating=(companyExpenses||[]).filter((row:any)=>['paid','unpaid'].includes(lowerStatus(row.status))&&inRange(row.expense_date||row.created_date)&&!['PAYROLL-','OFFICER-EXP-'].some(prefix=>String(row.reference_number||'').startsWith(prefix))).reduce((sum:number,row:any)=>sum+Number(row.amount||0),0);
      const unpaid=companyExpenses.filter((row:any)=>lowerStatus(row.status)==='unpaid'&&inRange(row.expense_date||row.created_date)&&!['PAYROLL-','OFFICER-EXP-'].some(prefix=>String(row.reference_number||'').startsWith(prefix))).reduce((sum:number,row:any)=>sum+Number(row.amount||0),0);
      const formatAmount=(amount:number)=>Math.round(amount*100)/100;
      const complete=loadErrors.length===0;
      financialSummary={period_start:rangeStart,period_end:rangeEnd,
        service_hours:formatAmount(serviceHours),period_service_hours:formatAmount(serviceHours),
        earned_service_revenue:formatAmount(earnedRevenue),on_duty:onDuty,
        billed_total:formatAmount(billedTotal),late_fees:formatAmount(lateFees),client_payments:formatAmount(clientPayments),
        outstanding_client_invoices:formatAmount(outstanding),unpaid_company_bills:formatAmount(unpaid),
        payroll_total:formatAmount(recordedPayroll),approved_payroll_expense:formatAmount(approvedPayroll),
        pending_payroll_approval:formatAmount(pendingPayroll),payroll_paid:formatAmount(payrollPaid),
        operating_expenses:formatAmount(operating+reimbursable),
        // Profit forecasts all earned labor, including generated checks that still
        // await approval; only approved wages enter the posted payroll ledger.
        estimated_profit:formatAmount(earnedRevenue-recordedPayroll-operating-reimbursable),
        unverified_rate_shifts:unresolvedInvoices,profit_is_estimate:unresolvedInvoices>0||unverifiedRates>0||pendingPayroll>0,invoice_count:uniqueInvoices.length,
        unverified_sent_count:uniqueInvoices.filter((row:any)=>['sent','pending','partial','overdue'].includes(String(row.status||'').toLowerCase())&&String(row.delivery_status||'').toLowerCase()!=='accepted').length,
        invoice_review_count:unresolvedInvoices,
        invoice_draft_count:uniqueInvoices.filter((row:any)=>String(row.status||'').toLowerCase()==='draft').length,
        expense_count:companyExpenses.length,
        as_of:new Date().toISOString(),complete,load_errors:loadErrors,
      };
    }

    return Response.json({
      success: true,
      scope,
      as_of: new Date().toISOString(),
      financialSummary,
      partial: loadErrors.length > 0,
      load_errors: loadErrors,
      users: users || [],
      clients,
      timeEntries: timeEntries || [],
      payrollEntries: payrollEntries || [],
      payroll_entries: payrollEntries || [],
      config: scope==='payroll_settings'&&configs?.[0]?Object.fromEntries(['id','config_name','overtime_threshold_hours','overtime_multiplier','holiday_multiplier'].map(key=>[key,configs[0][key]])):configs?.[0]||null,
      payrollPeriods: periods || [],
      payroll_periods: periods || [],
      periods: periods || [],
      invoices: invoices || [],
      locations: locations || [],
      expenseReports: expenseReports || [],
      companyExpenses: companyExpenses || [],
      recurringBills: recurringBills || [],
      timeOffRequests: timeOffRequests || [],
      ptoUsage: ptoUsage || [],
      schedules: schedules || [],
    });
  } catch (error:any) {
    console.error('getAccountingData failed', error);
    return Response.json({ error: error?.message || 'Unable to load accounting data' }, { status: 500 });
  }
});
