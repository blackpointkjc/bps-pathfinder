import {canAccessPage} from './workspaceAccess.js';

// Old Admin Center bookmarks used a nested HR section and tool. Translate only
// explicit HR links; leave ordinary Admin Center and all unrelated routes alone.
export function legacyHrTimeDestination(pathname,search,user){
 if(!canAccessPage(user,'HRCenter'))return null;
 const path=String(pathname||'').replace(/\/+$/,'').toLowerCase();
 const incoming=new URLSearchParams(search||'');
 const legacyAdmin=path==='/admincenter'&&incoming.get('admin_center')==='hr';
 const legacyHr=path==='/hrcenter'&&(incoming.has('hr_section')||incoming.has('hr_tool'));
 if(!legacyAdmin&&!legacyHr)return null;
 const section=incoming.get('hr_section')||incoming.get('section');
 const tool=incoming.get('hr_tool')||incoming.get('tool');
 const params=new URLSearchParams();
 params.set('section',tool==='timeentries'?'support':section||'support');
 if(tool)params.set('tool',tool);else if(!section||section==='support')params.set('tool','timeentries');
 for(const key of ['entry_id','record_id','queue_task','queue_kind']){
  const value=incoming.get(key);if(value)params.set(key,value);
 }
 return '/HRCenter?'+params.toString();
}
