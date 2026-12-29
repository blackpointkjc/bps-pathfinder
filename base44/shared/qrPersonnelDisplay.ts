const norm=v=>String(v||'').trim().toLowerCase();
export function findQRPerson(users,reference){
 const ref=norm(reference);if(!ref)return null;
 return (users||[]).find(u=>[u.id,u.email,u.work_email,u.pathfinder_email,u.microsoft_email,u.outlook_email,...(Array.isArray(u.email_aliases)?u.email_aliases:[])].some(v=>norm(v)===ref))||null;
}
export function qrPersonnelLabel(person,fallback='Personnel identity unavailable'){
 const rank=String(person?.rank||'').trim(),last=String(person?.last_name||'').trim();
 return rank&&last?rank+' '+last:fallback;
}
export function qrReportOfficerLabel(report,users){
 const person=findQRPerson(users,report.officer_email);
 return qrPersonnelLabel(person,qrPersonnelLabel({rank:report.officer_rank,last_name:report.officer_last_name}));
}
