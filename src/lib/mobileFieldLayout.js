// Treat phone-sized viewports and touch tablets as field devices. Do not
// change the desktop workstation or its persisted zoom preferences.
export const FIELD_VIEWPORT_QUERY = '(max-width: 799px), (max-width: 1366px) and (pointer: coarse)';
export const mobileFieldZoom = (field, desktopZoom) => field ? 1 : desktopZoom;
export function fieldNavigation(canAccess, home = 'Home') {
  const items = [{ page: home, label: 'Home', icon: 'home' }];
  // Personal assignments take priority for officers who also have CAD access.
  const personal=['OfficerDispatchQueue','My calls','calls'];
  const primary = [...(canAccess('TimeClock')?[personal]:[]),['DispatchCenter','Dispatch','calls'],['CADCenter','CAD','calls'],personal,['ManageTimeEntries','Time records','clock']].find(([page]) => canAccess(page));
  if (primary) items.push({page:primary[0],label:primary[1],icon:primary[2]});
  const clock = ['TimeClock', 'AdminSupportStaffClock'].find(page => canAccess(page));
  if (clock) items.push({page:clock,label:'Clock',icon:'clock'});
  const extra = [['QRPatrolScan','Scan','scan'],['Navigation','Map','map'],['ShiftReports','Reports','report'],['ClientReports','Reports','report'],['Schedule','Schedule','calendar']].find(([page]) => canAccess(page));
  if (extra) items.push({page:extra[0],label:extra[1],icon:extra[2]});
  return items.slice(0,4);
}
export const FIELD_TASKS = [
 ['OfficerDispatchQueue','My assigned calls','calls'],
 ['TimeClock','Clock in / out','clock'],
 ['QRPatrolScan','Scan checkpoint','scan'],
 ['IncidentReports','Incident report','report'],
 ['DailyActivityReports','Daily activity','report'],
 ['Schedule','My schedule','calendar'],
 ['PostOrders','Post orders','report'],
 ['Navigation','Live map','map'],
];
