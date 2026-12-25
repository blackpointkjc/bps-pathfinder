import {canAccessDispatchCenter} from './dispatchPermissions.js';
const roles=u=>new Set([u?.role,...(u?.additional_roles||[])].map(x=>String(x||'').trim().toLowerCase()));
export const isDispatchDuty=u=>Boolean(u&&(u.dispatch_duty_active===true||String(u.status||'').toLowerCase()==='dispatch'||(canAccessDispatchCenter(u)&&!roles(u).has('officer'))));
export const canManageDispatchDuty=u=>Boolean(u&&!u.disabled&&u.portal_approved!==false&&!['client','student','visitor','pending'].some(r=>roles(u).has(r)||String(u.user_type||'').toLowerCase()===r)&&[...roles(u)].some(r=>['admin','supervisor'].includes(r))||u&&!u.disabled&&u.portal_approved!==false&&u.is_supervisor===true);
