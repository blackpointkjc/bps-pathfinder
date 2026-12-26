// Canonical regional reporting policy. Kept byte-identical in deployed
// function bundles and the browser preview (verified by regression tests).
const chain=['colonel','lt colonel','major','captain','lieutenant','first sergeant','sergeant','corporal','senior officer','officer','unarmed officer'];
const norm=v=>String(v||'').trim().toLowerCase();
const level=v=>{const name=norm(v).replace(/\./g,'').replace(/\s*\(.*\)\s*$/,'').replace(/\s+/g,' ');return chain.indexOf(['lieutenant colonel','lt col'].includes(name)?'lt colonel':name==='armed officer'?'officer':name);};
const numeric=v=>Number(v)>0&&Number.isFinite(Number(v))?Number(v):Number.MAX_SAFE_INTEGER;
const label=p=>[p.rank,p.last_name||p.first_name].filter(Boolean).join(' ')+(p.unit_number?' · Unit '+p.unit_number:'');
const roles=p=>new Set([p?.role,...(Array.isArray(p?.additional_roles)?p.additional_roles:[])].map(norm));
export function activeReportingMember(p){
 const r=roles(p),rank=level(p?.rank);
 return !!p?.id&&rank>=0&&!p.termination_date&&p.disabled!==true&&!['terminated','suspended','not_employee'].includes(norm(p.employment_status))&&!['terminated','suspended','disabled','pending','denied'].includes(norm(p.account_status))&&!['client','student','visitor','pending'].some(x=>r.has(x))&&(r.has('officer')||rank<=2);
}
export function eligibleReportingSupervisors(person,roster=[]){
 const rank=level(person?.rank),region=norm(person?.division),platoon=norm(person?.platoon);
 if(rank<=0)return [];
 const higher=roster.filter(p=>p.id!==person.id&&activeReportingMember(p)&&level(p.rank)<rank);
 if(rank<=2)return higher.filter(p=>level(p.rank)<=2);
 if(!region||!platoon||platoon==='command')return [];
 const field=higher.filter(p=>level(p.rank)>=3&&norm(p.division)===region&&norm(p.platoon)===platoon);
 if(field.length){const nearest=Math.max(...field.map(p=>level(p.rank)));return field.filter(p=>level(p.rank)===nearest);}
 // The highest field commander still reports to company command. Never
 // clear a valid appointed command supervisor just because there is no
 // higher field rank in that platoon.
 const company=higher.filter(p=>level(p.rank)<=2);
 const regional=company.filter(p=>norm(p.division)===region);
 const existing=company.find(p=>p.id===person.supervisor_id);
 return existing?[existing,...regional.filter(p=>p.id!==existing.id)]:regional.length?regional:company;
}
function choose(person,roster){
 const candidates=eligibleReportingSupervisors(person,roster);
 const current=candidates.find(p=>p.id===person.supervisor_id);
 if(current)return current;
 if(!candidates.length)return null;
 const nearest=Math.max(...candidates.map(p=>level(p.rank)));
 const affinity=p=>norm(person.substation)&&norm(p.substation)===norm(person.substation)?0:norm(person.subdivision)&&norm(p.subdivision)===norm(person.subdivision)?1:2;
 const load=p=>roster.filter(r=>r.id!==person.id&&r.supervisor_id===p.id).length;
 return candidates.filter(p=>level(p.rank)===nearest).sort((a,b)=>affinity(a)-affinity(b)||load(a)-load(b)||numeric(a.badge_number)-numeric(b.badge_number)||numeric(a.unit_number)-numeric(b.unit_number)||String(a.id).localeCompare(String(b.id)))[0]||null;
}
export function autoReportingSelection(person,roster=[]){
 const supervisor=choose(person,roster);
 return {supervisor,next:supervisor?choose(supervisor,roster):null};
}
export function reportingFields({supervisor,next}){
 return {supervisor_id:supervisor?.id||'',supervisor_email:supervisor?.email||'',supervisor_name:supervisor?label(supervisor):'',next_level_supervisor_id:next?.id||'',next_level_supervisor_email:next?.email||'',next_level_supervisor_name:next?label(next):''};
}
export function reportingRepairPlan(roster,include=()=>true){
 const copy=roster.map(p=>({...p})),members=copy.filter(p=>activeReportingMember(p)&&include(p)).sort((a,b)=>level(a.rank)-level(b.rank)||numeric(a.badge_number)-numeric(b.badge_number)||String(a.id).localeCompare(String(b.id)));
 const changes=[];
 for(const p of members){const patch=reportingFields(autoReportingSelection(p,copy));if(Object.entries(patch).some(([key,value])=>String(p[key]||'')!==String(value||''))){changes.push({id:p.id,patch});Object.assign(p,patch);}}
 return {changes,memberCount:members.length};
}
export async function syncPersonnelReporting(entities,before,after){
 const roster=await entities.User.list('-updated_date',1500);
 if(!Array.isArray(roster)||roster.length>=1500)throw Error('Personnel roster could not be fully verified');
 const affected=new Set([before,after].filter(Boolean).map(p=>norm(p.division)+'|'+norm(p.platoon)));
 const command=[before,after].some(p=>p&&level(p.rank)>=0&&level(p.rank)<=2);
 const result=reportingRepairPlan(roster,p=>command||affected.has(norm(p.division)+'|'+norm(p.platoon))||p.supervisor_id===after?.id||p.next_level_supervisor_id===after?.id);
 if(result.changes.length>100)throw Error('Reporting repair exceeds 100 changes; use the regional repair tool');
 for(const change of result.changes)await entities.User.update(change.id,change.patch);
 return result.changes.length;
}

export const previewAutomaticSupervisor=(person,roster)=>autoReportingSelection(person,roster).supervisor;
