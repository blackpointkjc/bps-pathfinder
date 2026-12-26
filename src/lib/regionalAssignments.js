const key=value=>String(value||'').trim().toLowerCase();
export const isCompanyCommand=rank=>['colonel','lt colonel','lieutenant colonel','major'].includes(key(rank));
export function regionalPlatoons(platoons,region,current={}){
 const names=(platoons||[]).filter(row=>row.active!==false&&key(row.region)===key(region)).map(row=>row.name).filter(Boolean);
 if(key(current.division)===key(region)&&current.platoon&&current.platoon!=='Command')names.push(current.platoon);
 return [...new Set(names)].sort();
}
export function assignmentDraft(user={}){
 return {division:user.division||'',subdivision:user.subdivision||'',substation:user.substation||'',platoon:isCompanyCommand(user.rank)?'Command':user.platoon||''};
}
export function changeRegionalAssignment(user,draft,next){
 return {...draft,...next,platoon:isCompanyCommand(user.rank)?'Command':key(next.division)!==key(draft.division)?'':next.platoon??draft.platoon};
}
