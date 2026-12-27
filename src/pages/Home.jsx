import WorkspaceActionDashboard from '../components/workspace/WorkspaceActionDashboard.jsx';
import {useWorkspaceToolUsage} from '@/lib/useWorkspaceToolUsage';
import {frequentTools} from '@/lib/workspaceToolUsage';
import {FIELD_TASKS} from '@/lib/mobileFieldLayout';
import {useMobileFieldLayout} from '@/hooks/useMobileFieldLayout';
import {UnreadBadge,WorkspaceUnreadContext,useWorkspaceUnread} from '@/lib/workspaceUnread.js';
import {useMemo,useState,useEffect} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {ArrowUpRight,Eye,LogOut,RadioTower,Search,Shield,Star,X,History,Clock3,ScanLine,FileText,Calendar,Map as MapIcon} from 'lucide-react';
import {useAuth} from '@/lib/AuthContext';
import {operationalWorkspaceLaunches,isOperationalWorkspacePage} from '@/lib/departmentWorkspace';
import {consolidatedFavorites,consolidatedUsage,familyToolIndex,familyPages} from '@/lib/operationsToolFamilies';
import {roleWorkspaceDirectories} from '@/lib/roleWorkspaceDirectory';
import {searchAuthorizedPages} from '@/lib/pageSearch';
import {useWorkspaceFavorites} from '@/lib/useWorkspaceFavorites';
import {canAccessPage,workspaceTitle} from '@/lib/workspaceAccess';
import {workspacePreviewOptions,workspacePreviewProfile} from '@/lib/workspaceRolePreview';
import {createPageUrl} from '@/utils';
import '@/components/workspace/operations-workspace.css';
import DepartmentFunctionDirectory from '../components/workspace/DepartmentFunctionDirectory.jsx';
import WorkspaceFavoriteButton from '../components/workspace/WorkspaceFavoriteButton.jsx';
import WorkspaceDestination,{WorkspaceRolePreviewContext} from '../components/workspace/WorkspaceDestination.jsx';
import WorkspaceRolePreviewBar from '../components/workspace/WorkspaceRolePreviewBar.jsx';

const PRIORITY=['TimeClock','Schedule','IncidentReports','SupervisorTasks','HRManageCompanyEmployees','AdminDashboard','AdminTrainingCompliance','OfficerInbox','ClientDashboard','AdminSupportStaffClock','ProfessionalStandards','AccountingPayroll','StudentPortal','VisitorPortal'];
const href=tool=>{const params=new URLSearchParams(tool.query||'');if(tool.role)params.set('area',tool.role);return createPageUrl(tool.targetPage||tool.page)+(params.size?'?'+params.toString():'');};
const nameOf=user=>[user?.rank,user?.last_name].filter(Boolean).join(' ')||user?.full_name||user?.email||'Pathfinder user';

function ToolTile({tool,selected,onToggle}){
 const Icon=tool.icon;
 return <article className="ops-tool-tile" data-favorite={selected}><WorkspaceDestination tool={tool} to={href(tool)} title={tool.detail?tool.label+' · '+tool.detail:tool.label}><span className="ops-tool-icon"><Icon size={17}/></span><strong>{tool.label}{tool.matchedLabel&&tool.matchedLabel!==tool.label?<small className="ops-search-match">{tool.matchedLabel}</small>:null} <UnreadBadge pages={familyPages(tool)}/></strong></WorkspaceDestination><WorkspaceFavoriteButton tool={tool} selected={selected} onToggle={onToggle}/></article>;
}
export default function Home(){
 const {user:signedInUser,logout}=useAuth();
 const liveUnread=useWorkspaceUnread();
 const mobileField=useMobileFieldLayout();
 const location=useLocation();const navigate=useNavigate();
 const params=new URLSearchParams(location.search);const requestedRole=params.get('preview_role')||'';const category=params.get('module')||'overview';
 const previewUser=useMemo(()=>workspacePreviewProfile(signedInUser,requestedRole),[signedInUser,requestedRole]);
 const isPreview=Boolean(previewUser);
 const user=previewUser||signedInUser;
 const options=workspacePreviewOptions(signedInUser);
 const [previewPanelOpen,setPreviewPanelOpen]=useState(()=>isPreview);
 useEffect(()=>{if(isPreview)setPreviewPanelOpen(true);},[isPreview]);
 const showPreviewPanel=options.length>0&&previewPanelOpen;
 const [previewPins,setPreviewPins]=useState({});
 const [search,setSearch]=useState('');
 useEffect(()=>{setSearch('')},[location.search]);
 const areas=useMemo(()=>roleWorkspaceDirectories(user),[user]);
 const area=areas.find(a=>a.id===params.get('area'))||areas[0];
 const modules=area?.modules||[];
 const tools=useMemo(()=>modules.flatMap(m=>m.tools),[modules]);
 const allTools=useMemo(()=>areas.flatMap(a=>a.modules.flatMap(m=>m.tools)),[areas]);
 const byPage=useMemo(()=>familyToolIndex(allTools),[allTools]);
 const liveFavorites=useWorkspaceFavorites(isPreview?null:signedInUser);
 const pins=isPreview?(previewPins[requestedRole]||[]):liveFavorites.pins;
 const favoriteStatus=isPreview?'local':liveFavorites.status;
 const favoriteMessage=isPreview?'':liveFavorites.message;
 const retry=liveFavorites.retry;
 const toggle=(page,label)=>{if(isPreview){setPreviewPins(current=>{const old=current[requestedRole]||[];return {...current,[requestedRole]:old.includes(page)?old.filter(p=>p!==page):[page,...old]}});return;}liveFavorites.toggle(page,label);};
 const pin=page=>{const tool=byPage.get(page);if(!tool)return;const selected=familyPages(tool).filter(p=>pins.includes(p));if(selected.length)selected.forEach(p=>toggle(p,tool.label));else toggle(tool.page,tool.label)};
 const favorites=consolidatedFavorites(pins,tools);
 const accountUsage=useWorkspaceToolUsage(isPreview?null:signedInUser);
 const rawUsage=isPreview?{}:accountUsage;
 const usage=consolidatedUsage(rawUsage,tools);
 const starred=new Set(favorites.map(t=>t.page));
 const frequent=frequentTools(usage,tools,[...starred]);
 const quick=[...new Set(PRIORITY.map(p=>tools.find(t=>familyPages(t).includes(p))).filter(Boolean))].slice(0,6);
 const q=search.trim();
 const selected=modules.find(m=>m.id===category);
 const results=q?searchAuthorizedPages(user,q):selected?[selected]:modules;
 const overview=!q&&(!category||category==='overview'||(!selected&&category!=='all'));
 const choose=id=>{setSearch('');const next=new URLSearchParams();if(isPreview)next.set('preview_role',requestedRole);if(area)next.set('area',area.id);if(id!=='overview')next.set('module',id);navigate({pathname:createPageUrl('Home'),search:next.toString()?'?'+next.toString():''});};
 const chooseArea=id=>{setSearch('');const next=new URLSearchParams();if(isPreview)next.set('preview_role',requestedRole);next.set('area',id);navigate({pathname:createPageUrl('Home'),search:'?'+next.toString()});};
 const chooseRole=role=>{setSearch('');setPreviewPins({});if(role==='admin')setPreviewPanelOpen(false);const next=new URLSearchParams();if(role!=='admin'&&options.some(o=>o.id===role))next.set('preview_role',role);navigate({pathname:createPageUrl('Home'),search:next.toString()?'?'+next.toString():''});};
 const previewContext=isPreview?{role:requestedRole,module:category}:null;
 const {cad,dispatch,cadUnread,dispatchUnread}=operationalWorkspaceLaunches(user);
 const fieldTasks=area?.id==='officer'?FIELD_TASKS.filter(([page])=>tools.some(t=>t.page===page)&&canAccessPage(user,page)):[];
 const renderTile=tool=><ToolTile key={tool.page} tool={tool} selected={starred.has(tool.page)} onToggle={pin}/>;
 return <WorkspaceRolePreviewContext.Provider value={previewContext}><WorkspaceUnreadContext.Provider value={isPreview?{counts:{},visit:()=>{}}:liveUnread}><div className="ops-workspace ops-workspace-compact ops-workspace-v3" aria-label={workspaceTitle(user)}>
  <div className="ops-workspace-inner">
   <header className="ops-welcome">
    <div className="ops-welcome-heading"><span className="ops-brand-mark"><Shield size={21}/></span><div><h1>{workspaceTitle(user)}</h1><p>Pathfinder · Black Point Security</p></div></div>
    <div className="ops-searchbar"><label><Search size={18}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search pages and page content…" aria-label="Search all authorized pages and page content"/>{search&&<button onClick={()=>setSearch('')} type="button" aria-label="Clear search"><X size={16}/></button>}</label></div>
    <div className="ops-account"><div>{user?.profile_photo_url?<img src={user.profile_photo_url} alt=""/>:<span className="ops-avatar">{(user?.first_name?.[0]||user?.full_name?.[0]||'P').toUpperCase()}</span>}</div><div><strong>{nameOf(user)}</strong><small>{user?.unit_number?'Unit '+user.unit_number:user?.email}</small></div>{options.length>0&&<button type="button" className="ops-private-preview-toggle" aria-label={showPreviewPanel?'Hide private workspace preview':'Open private workspace preview'} aria-expanded={showPreviewPanel} aria-controls={showPreviewPanel?'private-workspace-role-preview':undefined} title={showPreviewPanel?'Hide private preview':'Private workspace preview'} onClick={()=>setPreviewPanelOpen(open=>!open)}><Eye size={16}/></button>}{!isPreview&&<button type="button" onClick={()=>logout(true)} title="Sign out" aria-label="Sign out"><LogOut size={16}/></button>}</div>
   </header>
   {areas.length>1&&<nav className="ops-role-directory" aria-label="Authorized workspaces">{areas.map(item=><button type="button" key={item.id} onClick={()=>chooseArea(item.id)} aria-pressed={area?.id===item.id}>{item.label}</button>)}</nav>}
   {showPreviewPanel&&<WorkspaceRolePreviewBar options={options} role={isPreview?requestedRole:''} onChoose={chooseRole}/>}
   {(cad||dispatch)&&<section className="ops-command-launch" aria-label="Operational workspaces"><div className="ops-command-actions">{cad&&<WorkspaceDestination tool={{page:cad,label:"Open CAD"}} className="ops-command-primary" to={createPageUrl(cad)}><RadioTower size={17}/> Open CAD <UnreadBadge pages={cadUnread}/><ArrowUpRight size={15}/></WorkspaceDestination>}{dispatch&&<WorkspaceDestination tool={{page:dispatch,label:"Open Dispatch"}} className="ops-command-secondary" to={createPageUrl(dispatch)}><RadioTower size={17}/> Open Dispatch <UnreadBadge pages={dispatchUnread}/><ArrowUpRight size={15}/></WorkspaceDestination>}</div></section>}
   {mobileField&&overview&&fieldTasks.length>0&&<section className="ops-field-actions" aria-label="Officer field tools"><h2>Field tools</h2><div>{fieldTasks.map(([page,label,icon])=>{const Icon=({calls:RadioTower,clock:Clock3,scan:ScanLine,report:FileText,calendar:Calendar,map:MapIcon})[icon];return <WorkspaceDestination key={page} tool={{page,label}} to={createPageUrl(page)}><Icon size={21}/><strong>{label}</strong><UnreadBadge page={page}/></WorkspaceDestination>})}</div></section>}
   {overview&&<WorkspaceActionDashboard user={user} preview={isPreview} area={area?.id}/>}
   <div className="ops-overview-grid" data-overview={overview}>
    <section className="ops-favorites ops-favorites-band" aria-label="Favorites" data-has-secondary={frequent.length>0||(!favorites.length&&quick.length>0)}>
      <div className="ops-favorite-main">
      <div className="ops-section-title"><h2><Star size={16} fill="currentColor"/> Favorites</h2><span>{favorites.length} {isPreview?'preview':'saved'} {favorites.length===1?'tool':'tools'}</span></div>
      {favorites.length?<div className="ops-quick-grid">{favorites.map(renderTile)}</div>:<div className="ops-favorites-empty"><Star size={17}/><span>{favoriteStatus==='loading'?'Loading favorites…':'Star any tool to add it here.'}</span></div>}
      <div className="ops-favorites-status" role="status" aria-live="polite">{favoriteStatus==='saving'?'Saving favorites…':favoriteStatus==='retry'||favoriteStatus==='retry-memory'?<>Favorites sync pending. <button className="ops-favorite-retry" type="button" onClick={retry}>Retry</button></>:favoriteMessage&&favoriteStatus==='saved'?favoriteMessage:''}</div>
      </div>
      {frequent.length>0&&<div className="ops-frequent-tools" aria-label="Frequently used tools"><div className="ops-section-title"><h3><History size={15}/> Frequently used</h3></div><div className="ops-quick-grid">{frequent.map(renderTile)}</div></div>}
      {!favorites.length&&!frequent.length&&quick.length>0&&<div className="ops-frequent-tools"><div className="ops-section-title"><h3>Quick access</h3></div><div className="ops-quick-grid">{quick.map(renderTile)}</div></div>}
    </section>
    <DepartmentFunctionDirectory title={area?.label?area.label+' functions':'Department functions'} modules={modules} results={results} category={category} query={q} overview={overview} starred={starred} onToggle={pin} onChoose={choose} onClearSearch={()=>setSearch('')}/>

   </div>
  </div>
 </div></WorkspaceUnreadContext.Provider></WorkspaceRolePreviewContext.Provider>;
}
