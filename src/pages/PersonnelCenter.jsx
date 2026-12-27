import { lazy, Suspense } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Users, Network, Building2, Shield, ArrowUpRight, Award, ClipboardList, BookOpen, UserCog } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { canAccessPage } from '@/lib/workspaceAccess';
import { workspacePreviewProfile, workspacePreviewHref, workspacePreviewHomeHref } from '@/lib/workspaceRolePreview';
import { personnelViewUrl } from '@/lib/personnelCenter';
import './personnel-center.css';

const views=[
 {id:'people',label:'Personnel',icon:Users,pages:['HRManageCompanyEmployees','ManageCompanyEmployees','OfficerRoster'],components:[lazy(()=>import('./HRManageCompanyEmployees')),lazy(()=>import('./ManageCompanyEmployees')),lazy(()=>import('./OfficerRoster'))]},
 {id:'assignments',label:'Assignments',icon:Network,pages:['AdminPlatoonAssignments'],components:[lazy(()=>import('./AdminPlatoonAssignments'))]},
 {id:'organization',label:'Regions & divisions',icon:Building2,pages:['AdminDivisions','DivisionDirectory'],components:[lazy(()=>import('./AdminDivisions')),lazy(()=>import('./DivisionDirectory'))]},
 {id:'command',label:'Chain of command',icon:Shield,pages:['RankStructure'],components:[lazy(()=>import('./RankStructure'))]},
 {id:'promotions',label:'Promotions',icon:Award,pages:['AdminPromotions'],components:[lazy(()=>import('./AdminPromotions'))]},
 {id:'workforce',label:'HR operations',icon:ClipboardList,pages:['HROverview'],components:[lazy(()=>import('./HROverview'))],secondary:true},
 {id:'duties',label:'Rank duties',icon:BookOpen,pages:['RankDuties'],components:[lazy(()=>import('./RankDuties'))],secondary:true},
 {id:'availability',label:'Officer availability',icon:UserCog,pages:['AdminOfficerManagement'],components:[lazy(()=>import('./AdminOfficerManagement'))],secondary:true},
 {id:'roster-records',label:'Roster records',icon:ClipboardList,pages:['AdminOfficerRoster'],components:[lazy(()=>import('./AdminOfficerRoster'))],secondary:true},
 {id:'account-controls',label:'Account & duty controls',icon:UserCog,pages:['Personnel'],components:[lazy(()=>import('./Personnel'))],secondary:true},
];
export default function PersonnelCenter(){
 const {user:actor}=useAuth();const [params]=useSearchParams();const previewRole=params.get('preview_role')||'';const previewModule=params.get('preview_module')||'';const preview=workspacePreviewProfile(actor,previewRole);const user=preview||actor;
 const requestedSource=params.get('source_page')||'';
 const available=views.flatMap(view=>{
  const explicit=view.id===params.get('view')&&view.pages.includes(requestedSource)?view.pages.indexOf(requestedSource):-1;
  const index=explicit>=0?(canAccessPage(user,requestedSource)?explicit:-1):view.id==='people'&&user?.role==='admin'&&canAccessPage(user,'ManageCompanyEmployees')?1:view.pages.findIndex(page=>canAccessPage(user,page));
  return index<0?[]:[{...view,Component:view.components[index],source: view.pages[index]}];
 });
 const current=available.find(view=>view.id===params.get('view'))||available.find(view=>!view.secondary)||available[0];
 if(requestedSource&&(!canAccessPage(user,requestedSource)||!available.some(view=>view.source===requestedSource)))return <div className="p-4">This personnel tool is not available to your role.</div>;
 if(!current)return <div className="p-4">Personnel access is not available.</div>;
 const Component=current.Component;
 const contextView={workforce:'people',duties:'command',availability:'assignments','roster-records':'people','account-controls':'people'};
 const group=contextView[current.id]||current.id;
 const related=available.filter(view=>view.secondary&&(view.id===current.id||contextView[view.id]===group||(group==='people'&&view.id==='availability')));
 const navLink=view=><Link key={view.id} to={workspacePreviewHref(personnelViewUrl(view.id),preview?previewRole:'',previewModule)} aria-current={current.id===view.id?'page':undefined}><view.icon size={16}/><span>{view.label}</span>{view.secondary&&<ArrowUpRight size={13}/>}</Link>;
 return <main className="personnel-center">
  <header className="personnel-heading"><div className="personnel-mark"><Users size={24}/></div><div><h1>Personnel &amp; organization</h1><p>Employee records, structure and reporting assignments.</p></div><Link className="personnel-back" to={workspacePreviewHomeHref(preview?previewRole:'',previewModule)}>Workspace <ArrowUpRight size={14}/></Link></header>
  <nav className="personnel-primary" aria-label="Personnel center">{available.filter(view=>!view.secondary).map(navLink)}</nav>
  {related.length>0&&<div className="personnel-utilities" aria-label="Related operations">{related.map(navLink)}</div>}
  <div className="personnel-center-panel"><Suspense fallback={<div className="personnel-loading">Loading {current.label.toLowerCase()}…</div>}><Component key={current.id+':'+current.source} embedded={current.id==='account-controls'}/></Suspense></div>
 </main>;
}
