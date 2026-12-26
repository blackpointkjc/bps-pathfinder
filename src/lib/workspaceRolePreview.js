// Workspace role samples affect presentation only. The signed-in actor
// remains the authenticated identity for all live tools and backend requests.
import {activeWorkspaceAccount,exclusiveIdentity,canAccessPage} from './workspaceAccess.js';
import {canAccessAccounting} from './accountingAccess.js';
import {hasWholeAppAccess,isFullAccessOwner,hasIAAccess} from './portalAccess.js';

const profiles=[
 ['officer','Officer',{rank:'Officer',additional_roles:['officer']}],
 ['supervisor','Supervisor',{rank:'Sergeant',additional_roles:['supervisor','officer'],is_supervisor:true}],
 ['trainer','Trainer',{rank:'Trainer',additional_roles:['trainer']}],
 ['student','Student',{rank:'Student',user_type:'student',additional_roles:['student']}],
 ['hr','Human Resources',{rank:'Human Resources',additional_roles:['hr']}],
 ['standards','Professional Standards',{rank:'Investigator',additional_roles:['ia']}],
 ['client','Client',{rank:'Client',user_type:'client',additional_roles:['client']}],
 ['visitor','Visitor',{rank:'Visitor',user_type:'visitor',additional_roles:['visitor']}],
];

export function canPreviewWorkspace(actor){
 // Only Colonel Hiers's existing owner account can enter or inspect role previews.
 return activeWorkspaceAccount(actor)&&isFullAccessOwner(actor)&&!exclusiveIdentity(actor)&&(actor.role==='admin'||hasWholeAppAccess(actor));
}
export function workspacePreviewOptions(actor){
 if(!canPreviewWorkspace(actor))return [];
 const basic=[{id:'admin',label:'Admin'},...profiles.filter(([id])=>id!=='standards'||hasIAAccess(actor)).map(([id,label])=>({id,label}))];
 if(canAccessAccounting(actor))basic.push({id:'accounting',label:'Accounting'});
 return basic;
}
export function workspacePreviewProfile(actor,role){
 if(!role||role==='admin'||!workspacePreviewOptions(actor).some(option=>option.id===role))return null;
 const item=profiles.find(([id])=>id===role);
 const sample={id:'workspace-role-preview:'+role,role:'user',portal_approved:true,first_name:'Role',last_name:'preview',additional_roles:[]};
 if(role==='accounting')return {...sample,rank:'Accounting',additional_roles:['accounting']};
 return item?{...sample,...item[2],additional_roles:[...item[2].additional_roles]}:null;
}
// The admin tab is the real signed-in workspace; historical preview_role=admin
// and removed role URLs resolve there rather than creating a second admin persona.
export function activeWorkspacePreviewRole(actor,role){
 return workspacePreviewProfile(actor,role)?role:'';
}
export function workspacePreviewHref(to,role,module){
 if(!role)return to;
 const [pathAndQuery,hash]=String(to).split('#');
 const [path,query]=pathAndQuery.split('?');
 const params=new URLSearchParams(query||'');
 params.set('preview_role',role);
 if(module&&module!=='overview')params.set('preview_module',module);
 return path+'?'+params.toString()+(hash?'#'+hash:'');
}
export function workspacePreviewHomeHref(role,module){
 if(!role)return '/Home';
 const params=new URLSearchParams({preview_role:role});
 if(module&&module!=='overview')params.set('module',module);
 return '/Home?'+params.toString();
}
// Only the three portal identities need an explicit admin review entry,
// because those pages normally require the corresponding exclusive identity.
// No new database identity or jurisdiction is granted. Accounting, IA and
// dispatch keep their existing independent authorization rules.
export function portalReviewRole(actor,page){
 if(!canPreviewWorkspace(actor))return '';
 return ['student','client','visitor'].find(role=>{
  const sample=workspacePreviewProfile(actor,role);
  return page!=='Home'&&sample&&canAccessPage(sample,page);
 })||'';
}
