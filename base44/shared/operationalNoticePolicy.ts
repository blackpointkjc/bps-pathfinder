import {activeApprovedStaff,rolesOf} from './businessRolePolicy.ts';
// Platform admin and CAD-view access are not operational command assignments.
export function commandDispatchNoticeRecipient(user:any){
 if(!activeApprovedStaff(user)||!user.email)return false;
 const roles=rolesOf(user);
 return user.dispatch_role===true||user.is_supervisor===true||['dispatch','dispatcher','supervisor','full_access'].some(role=>roles.has(role));
}
