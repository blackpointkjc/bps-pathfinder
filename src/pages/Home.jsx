import {useWorkspaceToolUsage} from '@/lib/useWorkspaceToolUsage';
import {frequentTools} from '@/lib/workspaceToolUsage';
import {FIELD_TASKS} from '@/lib/mobileFieldLayout';
import {useMobileFieldLayout} from '@/hooks/useMobileFieldLayout';
import {UnreadBadge} from '@/lib/workspaceUnread.js';
import {useMemo,useState,useEffect} from 'react';
import {Link,useLocation,useNavigate} from 'react-router-dom';
import {ArrowUpRight,LogOut,RadioTower,Search,Shield,Star,X,History,Clock3,ScanLine,FileText,Calendar,Map as MapIcon} from 'lucide-react';
import {useAuth} from '@/lib/AuthContext';
import {departmentOperationsModules,operationalWorkspaceLaunches,isOperationalWorkspacePage} from '@/lib/departmentWorkspace';
import {consolidatedFavorites,consolidatedUsage,familyToolIndex,familyPages,searchConsolidatedOperations} from '@/lib/operationsToolFamilies';
import {useWorkspaceFavorites} from '@/lib/useWorkspaceFavorites';
import {canAccessPage,workspaceTitle} from '@/lib/workspaceAccess';
import {createPageUrl} from '@/utils';
import '@/components/workspace/operations-workspace.css';
import DepartmentFunctionDirectory from '../components/workspace/DepartmentFunctionDirectory.jsx';
import WorkspaceFavoriteButton from '../components/workspace/WorkspaceFavoriteButton.jsx';

const PRIORITY=['TimeClock','Schedule','IncidentReports','SupervisorTasks','HRManageCompanyEmployees','AdminDashboard','AdminTrainingCompliance','OfficerInbox','ClientDashboard','AdminSupportStaffClock','ProfessionalStandards','AccountingPayroll'];
const href=tool=>createPageUrl(tool.targetPage||tool.page)+(tool.query?'?'+tool.query:'');
const nameOf=user=>[user?.rank,user?.last_name].filter(Boolean).join(' ')||user?.full_name||user?.email||'Pathfinder user';

function ToolTile({tool,selected,onToggle}){
 const Icon=tool.icon;
 return <article className="ops-tool-tile" data-favorite={selected}><Link to={href(tool)} title={tool.detail?tool.label+' · '+tool.detail:tool.label}><span className="ops-tool-icon"><Icon size={17}/></span><strong>{tool.label}{tool.matchedLabel&&tool.matchedLabel!==tool.label?<small className="ops-search-match">{tool.matchedLabel}</small>:null} <UnreadBadge pages={familyPages(tool)}/></strong></Link><WorkspaceFavoriteButton tool={tool} selected={selected} onToggle={onToggle}/></article>;
}
export default function Home(){
 const {user,logout}=useAuth();
 const mobileField=useMobileFieldLayout();
 const location=useLocation();const navigate=useNavigate();
 const params=new URLSearchParams(location.search);const category=params.get('module')||'overview';
 const [search,setSearch]=useState('');
 useEffect(()=>{setSearch('')},[location.search]);
 const modules=useMemo(()=>departmentOperationsModules(user),[user]);
 const tools=useMemo(()=>modules.flatMap(m=>m.tools),[modules]);
 const byPage=useMemo(()=>familyToolIndex(tools),[tools]);
 const {pins,status:favoriteStatus,message:favoriteMessage,toggle,retry}=useWorkspaceFavorites(user);
 const pin=page=>{const tool=byPage.get(page);if(!tool)return;const selected=familyPages(tool).filter(p=>pins.includes(p));if(selected.length)selected.forEach(p=>toggle(p,tool.label));else toggle(tool.page,tool.label)};
 const favorites=consolidatedFavorites(pins,tools);
 const rawUsage=useWorkspaceToolUsage(user);
 const usage=consolidatedUsage(rawUsage,tools);
 const starred=new Set(favorites.map(t=>t.page));
 const frequent=frequentTools(usage,tools,[...starred]);
 const quick=[...new Set(PRIORITY.map(p=>byPage.get(p)).filter(Boolean))].slice(0,6);
 const q=search.trim();
 const selected=modules.find(m=>m.id===category);
 const results=q?searchConsolidatedOperations(modules,q):selected?[selected]:modules;
 const overview=!q&&(!category||category==='overview'||(!selected&&category!=='all'));
 const choose=id=>{setSearch('');navigate({pathname:createPageUrl('Home'),search:id==='overview'?'':'?module='+id});};
 const {cad,dispatch,cadUnread,dispatchUnread}=operationalWorkspaceLaunches(user);
 const fieldTasks=FIELD_TASKS.filter(([page])=>!isOperationalWorkspacePage(page)&&canAccessPage(user,page));
 const renderTile=tool=><ToolTile key={tool.page} tool={tool} selected={starred.has(tool.page)} onToggle={pin}/>;
 return <div className="ops-workspace ops-workspace-compact ops-workspace-v3" aria-label={workspaceTitle(user)}>
  <div className="ops-workspace-inner">
   <header className="ops-welcome">
    <div className="ops-welcome-heading"><span className="ops-brand-mark"><Shield size={21}/></span><div><h1>{workspaceTitle(user)}</h1><p>Pathfinder · Black Point Security</p></div></div>
    <div className="ops-searchbar"><label><Search size={18}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find a tool…" aria-label="Search all authorized department tools"/>{search&&<button onClick={()=>setSearch('')} type="button" aria-label="Clear search"><X size={16}/></button>}</label></div>
    <div className="ops-account"><div>{user?.profile_photo_url?<img src={user.profile_photo_url} alt=""/>:<span className="ops-avatar">{(user?.first_name?.[0]||user?.full_name?.[0]||'P').toUpperCase()}</span>}</div><div><strong>{nameOf(user)}</strong><small>{user?.unit_number?'Unit '+user.unit_number:user?.email}</small></div><button type="button" onClick={()=>logout(true)} title="Sign out" aria-label="Sign out"><LogOut size={16}/></button></div>
   </header>
   {(cad||dispatch)&&<section className="ops-command-launch" aria-label="Operational workspaces"><div className="ops-command-actions">{cad&&<Link className="ops-command-primary" to={createPageUrl(cad)}><RadioTower size={17}/> Open CAD <UnreadBadge pages={cadUnread}/><ArrowUpRight size={15}/></Link>}{dispatch&&<Link className="ops-command-secondary" to={createPageUrl(dispatch)}><RadioTower size={17}/> Open Dispatch <UnreadBadge pages={dispatchUnread}/><ArrowUpRight size={15}/></Link>}</div></section>}
   {mobileField&&overview&&fieldTasks.length>0&&<section className="ops-field-actions" aria-label="Officer field tools"><h2>Field tools</h2><div>{fieldTasks.map(([page,label,icon])=>{const Icon=({calls:RadioTower,clock:Clock3,scan:ScanLine,report:FileText,calendar:Calendar,map:MapIcon})[icon];return <Link key={page} to={createPageUrl(page)}><Icon size={21}/><strong>{label}</strong><UnreadBadge page={page}/></Link>})}</div></section>}
   <div className="ops-overview-grid" data-overview={overview}>
    <section className="ops-favorites ops-favorites-band" aria-label="Favorites" data-has-secondary={frequent.length>0||(!favorites.length&&quick.length>0)}>
      <div className="ops-favorite-main">
      <div className="ops-section-title"><h2><Star size={16} fill="currentColor"/> Favorites</h2><span>{favorites.length} saved {favorites.length===1?'tool':'tools'}</span></div>
      {favorites.length?<div className="ops-quick-grid">{favorites.map(renderTile)}</div>:<div className="ops-favorites-empty"><Star size={17}/><span>{favoriteStatus==='loading'?'Loading favorites…':'Star any tool to add it here.'}</span></div>}
      <div className="ops-favorites-status" role="status" aria-live="polite">{favoriteStatus==='saving'?'Saving favorites…':favoriteStatus==='retry'||favoriteStatus==='retry-memory'?<>Favorites sync pending. <button className="ops-favorite-retry" type="button" onClick={retry}>Retry</button></>:favoriteMessage&&favoriteStatus==='saved'?favoriteMessage:''}</div>
      </div>
      {frequent.length>0&&<div className="ops-frequent-tools" aria-label="Frequently used tools"><div className="ops-section-title"><h3><History size={15}/> Frequently used</h3></div><div className="ops-quick-grid">{frequent.map(renderTile)}</div></div>}
      {!favorites.length&&!frequent.length&&quick.length>0&&<div className="ops-frequent-tools"><div className="ops-section-title"><h3>Quick access</h3></div><div className="ops-quick-grid">{quick.map(renderTile)}</div></div>}
    </section>
    <DepartmentFunctionDirectory modules={modules} results={results} category={category} query={q} overview={overview} starred={starred} onToggle={pin} onChoose={choose} onClearSearch={()=>setSearch('')}/>

   </div>
  </div>
 </div>;
}
