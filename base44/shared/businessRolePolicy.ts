const normalize=value=>String(value??'').trim().toLowerCase();
export const rolesOf=user=>new Set([user?.role,...(Array.isArray(user?.additional_roles)?user.additional_roles:[])].map(normalize));
export function activeApprovedStaff(user){
 if(!user||user.is_service===true||user.disabled===true||user.portal_approved===false||user.termination_date)return false;
 if(user.portal_approved!==true&&normalize(user.role)!=='admin')return false;
 const blocked=['pending','denied','suspended','terminated','inactive','disabled','archived','former','locked'];
 if([user.account_status,user.employment_status].some(v=>blocked.includes(normalize(v))))return false;
 const roles=rolesOf(user);
 return !['client','student','visitor','pending'].some(r=>roles.has(r)||[user.user_type,user.account_type,user.rank].map(normalize).includes(r));
}
export const hasAccountingAccess=user=>activeApprovedStaff(user)&&rolesOf(user).has('accounting');
export const hasAccountAdministration=user=>activeApprovedStaff(user)&&normalize(user.role)==='admin'&&rolesOf(user).has('full_access');
export const hasLinkedRecordsAccess=user=>activeApprovedStaff(user)&&(normalize(user.role)==='admin'||['cad_access','dispatch','dispatcher'].some(r=>rolesOf(user).has(r)));
export const hasLinkedRecordsManagement=user=>activeApprovedStaff(user)&&normalize(user.role)==='admin';

export function derivePrivateRecordGrants(user){
 const grants=rolesOf(user);
 const staff=activeApprovedStaff(user)&&['admin','officer','supervisor','cad_access','dispatch','dispatcher','hr','accounting','trainer','support','ia'].some(r=>grants.has(r));
 return {pathfinder_staff_access:staff,pathfinder_command_access:staff&&['admin','supervisor','cad_access','dispatch','dispatcher','hr','accounting','ia','full_access'].some(r=>grants.has(r))};
}
