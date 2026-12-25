import { createPageUrl } from '@/utils';
import { canAccessPage } from './workspaceAccess.js';

// An alert must never silently take a field-only or dispatch-only identity into full CAD.
export function roleCallDestination(user,preferred='CommandDashboard'){
 if(canAccessPage(user,preferred))return preferred;
 return ['OfficerDispatchQueue','DispatchCenter','CommandDashboard'].find(page=>canAccessPage(user,page))||null;
}
export function cadDestination(page,search,location=window.location) {
 if(page==='DispatchCenter'||page==='DispatcherShiftReports'||page==='OfficerDispatchQueue'){const incoming=new URLSearchParams(search||'');return createPageUrl(page)+(incoming.size?'?'+incoming.toString():'');}
 const routes={CommandDashboard:['live','command'],OfficerDispatchQueue:['live','officerqueue'],Navigation:['live','map'],UnitStatus:['live','units'],BOLOAlerts:['alerts','bolo'],CallHistory:['history','history']};
 const target=routes[page],current=new URLSearchParams(location.search||'');
 if(target){
  const incoming=new URLSearchParams(search||'');
  incoming.set('section',target[0]);incoming.set('tool',target[1]);
  return createPageUrl('CADCenter')+'?'+incoming.toString();
 }
 const incoming=new URLSearchParams(search||'');
 return createPageUrl(page)+(incoming.size?'?'+incoming.toString():'');
}
