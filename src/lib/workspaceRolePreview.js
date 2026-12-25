// UI-only role samples. Never install these profiles into AuthContext, a
// directory preview session, query keys, storage, or any Base44 request.
import {activeWorkspaceAccount,exclusiveIdentity,roleSet} from './workspaceAccess.js';
import {hasWholeAppAccess,isFullAccessOwner} from './portalAccess.js';
import {canAccessDispatchCenter} from './dispatchPermissions.js';

const profiles=[
 ['officer','Officer',{rank:'Officer',additional_roles:['officer']}],
 ['supervisor','Supervisor',{rank:'Sergeant',additional_roles:['supervisor','officer'],is_supervisor:true}],
 ['admin','Admin',{role:'admin',rank:'System Administrator',additional_roles:[]}],
 ['trainer','Trainer',{rank:'Trainer',additional_roles:['trainer']}],
 ['student','Student',{rank:'Student',user_type:'student',additional_roles:['student']}],
 ['hr','Human Resources',{rank:'Human Resources',additional_roles:['hr']}],
 ['cad','CAD',{rank:'CAD Operator',additional_roles:['cad_access']}],
 ['dispatch','Dispatch',{rank:'Dispatcher',additional_roles:['dispatch']}],
 ['support','Support Staff',{rank:'Support Staff',additional_roles:['support']}],
 ['standards','Professional Standards',{rank:'Investigator',additional_roles:['ia']}],
 ['client','Client',{rank:'Client',user_type:'client',additional_roles:['client']}],
 ['visitor','Visitor',{rank:'Visitor',user_type:'visitor',additional_roles:['visitor']}],
];

export function canPreviewWorkspace(actor){
 return activeWorkspaceAccount(actor)&&!exclusiveIdentity(actor)&&(roleSet(actor).has('admin')||hasWholeAppAccess(actor))&&(actor.role==='admin'||hasWholeAppAccess(actor));
}
export function workspacePreviewOptions(actor){
 if(!canPreviewWorkspace(actor))return [];
 const basic=profiles.map(([id,label])=>({id,label}));
 if(hasWholeAppAccess(actor))basic.splice(3,0,{id:'full-admin',label:'Full-access admin'});
 if(isFullAccessOwner(actor))basic.push({id:'accounting',label:'Accounting'});
 return basic;
}
export function workspacePreviewProfile(actor,role){
 if(!workspacePreviewOptions(actor).some(option=>option.id===role))return null;
 const item=profiles.find(([id])=>id===role);
 const sample={id:'workspace-role-preview:'+role,role:'user',portal_approved:true,first_name:'Role',last_name:'preview',additional_roles:[]};
 if(role==='full-admin')return {...sample,id:actor.id,role:actor.role,rank:'System Administrator',additional_roles:['full_access',...(canAccessDispatchCenter(actor)?['dispatch']:[])]};
 if(role==='accounting')return {...sample,id:actor.id,rank:'Accounting',additional_roles:['accounting']};
 return item?{...sample,...item[2],additional_roles:[...item[2].additional_roles]}:null;
}
