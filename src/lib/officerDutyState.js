const stamp = row => Date.parse(row?.status_since || row?.last_updated || '') || 0;
export const dutyFields = ['status','status_since','last_updated','dispatch_duty_active','dispatch_duty_locked','current_call_id','current_call_info'];
export function mergeDutyState(previous, patch) {
  if (!previous) return previous;
  const next = {...previous,...patch};
  if (stamp(patch) && stamp(previous) > stamp(patch)) {
    for (const key of dutyFields) if (key in patch) next[key] = previous[key];
  }
  return next;
}
export function dutyEventPatch(user, detail) {
  if (!user?.id || !detail?.status || (!detail.officer_id && !detail.email)) return null;
  if (detail.officer_id ? String(detail.officer_id)!==String(user.id) :
    ![user.email,user.auth_email,user.work_email,...(user.email_aliases||[])].some(e=>e&&String(e).toLowerCase()===String(detail.email).toLowerCase())) return null;
  const patch={status:detail.status};
  if(detail.last_updated) Object.assign(patch,{status_since:detail.last_updated,last_updated:detail.last_updated});
  for(const key of ['dispatch_duty_active','dispatch_duty_locked']) if(typeof detail[key]==='boolean') patch[key]=detail[key];
  return patch;
}
export function resolveRosterDuty(directory, live) {
  // Explicit false is a valid release. Never OR two snapshots together.
  const source=live && (!directory?.status || stamp(live)>=stamp(directory)) ? live : directory;
  return {
    status:source?.status || directory?.status || live?.status || 'Out of Service',
    dispatch_duty_active:source?.dispatch_duty_active ?? (String(source?.status||'').toLowerCase()==='dispatch'),
    dispatch_duty_locked:source?.dispatch_duty_locked ?? false,
  };
}
