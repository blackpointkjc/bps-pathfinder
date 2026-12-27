// A history report is an administrator-only view of retained personal GPS data.
// Resolve the current employee record (not cached token roles) before reading it.
export function isLocationHistoryAdministrator(user: any) {
  const lower = (v: any) => String(v || '').trim().toLowerCase();
  const roles = [user?.role, ...(Array.isArray(user?.additional_roles) ? user.additional_roles : []), user?.user_type, user?.rank].map(lower);
  return user?.role === 'admin' && !user.disabled && !user.termination_date && user.portal_approved !== false
    && !roles.some(r => ['client','student','visitor'].includes(r))
    && ![user.account_status,user.employment_status].some(v => ['denied','suspended','terminated','disabled','inactive','pending'].includes(lower(v)))
    && !(String(user.id) === '6a72bbee2842d6338cbae513' && lower(user.rank) === 'support staff');
}
export async function canReadOfficerLocationHistory(sdk: any, caller: any) {
  if (!isLocationHistoryAdministrator(caller) || !caller?.id) return false;
  try {
    const current = await sdk.asServiceRole.entities.User.get(caller.id);
    return current?.id === caller.id && isLocationHistoryAdministrator(current);
  } catch { return false; }
}
