// @ts-nocheck
// Rank determines operational supervision. Access roles grant tools, not rank.
const clean=value=>String(value||'').trim().toLowerCase();
const ranks=['corporal','sergeant','first sergeant','lieutenant','captain','major','lt colonel','colonel'];
export function supervisoryRankIndex(value){
 const name=clean(value).replace(/\./g,'').replace(/\s+/g,' ').replace(/\s*\(.*\)\s*$/,'');
 const aliases={'cpl':'corporal','sgt':'sergeant','1st sgt':'first sergeant','first sgt':'first sergeant','lt':'lieutenant','cpt':'captain','capt':'captain','maj':'major','lt col':'lt colonel','lieutenant colonel':'lt colonel','col':'colonel'};
 return ranks.indexOf(aliases[name]||name);
}
export function canBeAssignedSupervisor(person){
 const identities=[person?.role,person?.rank,person?.user_type,...(Array.isArray(person?.additional_roles)?person.additional_roles:[])].map(clean);
 return !!person?.email && supervisoryRankIndex(person.rank)>=0 && person.disabled!==true && !person.termination_date && person.portal_approved!==false &&
  !['terminated','inactive','archived','suspended','former','not_employee'].includes(clean(person.employment_status)) &&
  !['terminated','inactive','disabled','suspended','pending','denied'].includes(clean(person.account_status)) &&
  !identities.some(x=>['client','student','visitor','pending'].includes(x));
}
export const compareSupervisorRank=(a,b)=>supervisoryRankIndex(a?.rank)-supervisoryRankIndex(b?.rank)||clean(a?.last_name).localeCompare(clean(b?.last_name))||clean(a?.email).localeCompare(clean(b?.email));
