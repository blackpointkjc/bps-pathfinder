// Calendar dates are Eastern, not the viewer device's UTC offset.
export const payrollToday=(now=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
export function payrollPeriodStatus(period,today=payrollToday()){
 if(period.status==='closed'||period.end_date<today)return 'closed';
 return period.start_date<=today&&period.end_date>=today?'current':'upcoming';
}
export function groupPayrollPeriods(periods,today=payrollToday()){
 const sorted=[...periods].sort((a,b)=>String(a.start_date).localeCompare(String(b.start_date)));
 return {active:sorted.filter(p=>payrollPeriodStatus(p,today)!=='closed'),archive:sorted.filter(p=>payrollPeriodStatus(p,today)==='closed').reverse()};
}
