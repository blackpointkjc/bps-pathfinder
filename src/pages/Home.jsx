import {useWorkspaceToolUsage} from '@/lib/useWorkspaceToolUsage';
import {frequentTools} from '@/lib/workspaceToolUsage';
import {FIELD_TASKS} from '@/lib/mobileFieldLayout';
import {useMobileFieldLayout} from '@/hooks/useMobileFieldLayout';
import {UnreadBadge} from '@/lib/workspaceUnread.js';
import {useMemo,useState,useEffect} from 'react';
import {Link,useLocation,useNavigate} from 'react-router-dom';
import {ArrowRight,ArrowUpRight,ChevronLeft,ChevronRight,LayoutGrid,LogOut,RadioTower,Search,Shield,Star,X,History,Clock3,ScanLine,FileText,Calendar,Map as MapIcon} from 'lucide-react';
import {useAuth} from '@/lib/AuthContext';
import {searchOperations} from '@/lib/operationsWorkspace';
import {consolidatedOperationsModules,consolidatedFavorites,consolidatedUsage,familyToolIndex,familyPages} from '@/lib/operationsToolFamilies';
import {useWorkspaceFavorites} from '@/lib/useWorkspaceFavorites';
import {canAccessPage,workspaceTitle} from '@/lib/workspaceAccess';
import {createPageUrl} from '@/utils';
import '@/components/workspace/operations-workspace.css';

const PRIORITY=['OfficerDispatchQueue','TimeClock','Schedule','DispatchCenter','IncidentReports','SupervisorTasks','HRManageCompanyEmployees','AdminDashboard','AdminTrainingCompliance','OfficerInbox','ClientDashboard','AdminSupportStaffClock','ProfessionalStandards','AccountingPayroll'];
const href=tool=>createPageUrl(tool.targetPage||tool.page)+(tool.query?'?'+tool.query:'');
const nameOf=user=>[user?.rank,user?.last_name].filter(Boolean).join(' ')||user?.full_name||user?.email||'Pathfinder user';

function FavoriteButton({tool,selected,onToggle}){
 const label=(selected?'Remove ':'Add ')+tool.label+(selected?' from favorites':' to favorites');
 return <button type="button" className="ops-pin" aria-label={label} aria-pressed={selected} onClick={()=>onToggle(tool.page)} title={label}><Star size={15} fill={selected?'currentColor':'none'}/></button>;
}
function ToolTile({tool,selected,onToggle}){
 const Icon=tool.icon;
 return <article className="ops-tool-tile" data-favorite={selected}><Link to={href(tool)} title={tool.detail?tool.label+' · '+tool.detail:tool.label}><span className="ops-tool-icon"><Icon size={17}/></span><strong>{tool.label} <UnreadBadge pages={familyPages(tool)}/></strong></Link><FavoriteButton tool={tool} selected={selected} onToggle={onToggle}/></article>;
}
function ModuleShortcut({tool,selected,onToggle}){
 return <div className="ops-module-shortcut"><Link to={href(tool)}>{tool.label}<UnreadBadge pages={familyPages(tool)}/></Link><FavoriteButton tool={tool} selected={selected} onToggle={onToggle}/></div>;
}
export default function Home(){
 const {user,logout}=useAuth();
 const mobileField=useMobileFieldLayout();
 const location=useLocation();const navigate=useNavigate();
 const params=new URLSearchParams(location.search);const category=params.get('module')||'overview';
 const [search,setSearch]=useState('');
 useEffect(()=>{setSearch('')},[location.search]);
 const modules=useMemo(()=>consolidatedOperationsModules(user),[user]);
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
 const results=q?searchOperations(modules,q):category==='all'?modules:selected?[selected]:[];
 const overview=!q&&(!category||category==='overview'||(!selected&&category!=='all'));
 const choose=id=>{setSearch('');navigate({pathname:createPageUrl('Home'),search:id==='overview'?'':'?module='+id});};
 const cad=canAccessPage(user,'CADCenter'),dispatch=canAccessPage(user,'DispatchCenter');
 const renderTile=tool=><ToolTile key={tool.page} tool={tool} selected={starred.has(tool.page)} onToggle={pin}/>;
 return <div className="ops-workspace ops-workspace-compact" aria-label={workspaceTitle(user)}>
  <div className="ops-workspace-inner">
   <header className="ops-welcome">
    <div className="ops-welcome-heading"><span className="ops-brand-mark"><Shield size={21}/></span><div><h1>{workspaceTitle(user)}</h1><p>Pathfinder · Black Point Security</p></div></div>
    <div className="ops-searchbar"><label><Search size={18}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find a tool…" aria-label="Search all authorized department tools"/>{search&&<button onClick={()=>setSearch('')} type="button" aria-label="Clear search"><X size={16}/></button>}</label><button type="button" className="ops-all-button" onClick={()=>choose(category==='all'?'overview':'all')}><LayoutGrid size={16}/>{category==='all'?'Overview':'All tools'}</button></div>
    <div className="ops-account"><div>{user?.profile_photo_url?<img src={user.profile_photo_url} alt=""/>:<span className="ops-avatar">{(user?.first_name?.[0]||user?.full_name?.[0]||'P').toUpperCase()}</span>}</div><div><strong>{nameOf(user)}</strong><small>{user?.unit_number?'Unit '+user.unit_number:user?.email}</small></div><button type="button" onClick={()=>logout(true)} title="Sign out" aria-label="Sign out"><LogOut size={16}/></button></div>
   </header>
   {overview&&(cad||dispatch)&&<section className="ops-command-launch" aria-label="Emergency communications and CAD"><div className="ops-command-copy"><div className="ops-command-icon"><RadioTower size={20}/></div><div><h2>CAD & dispatch</h2><p>Live calls and field operations</p></div></div><div className="ops-command-actions">{cad&&<Link className="ops-command-primary" to={createPageUrl('CADCenter')}>Open CAD console <UnreadBadge pages={['CADCenter','CommandDashboard','OfficerDispatchQueue','BOLOAlerts','UnitStatus','Navigation','CallHistory','CadResponseAnalytics']}/> <ArrowUpRight size={15}/></Link>}{dispatch&&<Link className="ops-command-secondary" to={createPageUrl('DispatchCenter')}>Dispatch workstation <UnreadBadge page="DispatchCenter"/><ArrowRight size={15}/></Link>}</div></section>}
   {mobileField&&overview&&FIELD_TASKS.some(([page])=>canAccessPage(user,page))&&<section className="ops-field-actions" aria-label="Officer field tools"><h2>Field tools</h2><div>{FIELD_TASKS.filter(([page])=>canAccessPage(user,page)).map(([page,label,icon])=>{const Icon=({calls:RadioTower,clock:Clock3,scan:ScanLine,report:FileText,calendar:Calendar,map:MapIcon})[icon];return <Link key={page} to={createPageUrl(page)}><Icon size={21}/><strong>{label}</strong><UnreadBadge page={page}/></Link>})}</div></section>}
   <div className="ops-overview-grid" data-overview={overview}>
    <section className="ops-favorites" aria-label="Favorites">
      <div className="ops-section-title"><h2><Star size={16} fill="currentColor"/> Favorites</h2><span>{favorites.length} saved tools</span></div>
      {favorites.length?<div className="ops-quick-grid">{favorites.map(renderTile)}</div>:<div className="ops-favorites-empty"><Star size={17}/><span>{favoriteStatus==='loading'?'Loading favorites…':'Star any tool to add it here.'}</span></div>}
      <div className="ops-favorites-status" role="status" aria-live="polite">{favoriteStatus==='saving'?'Saving favorites…':favoriteStatus==='retry'||favoriteStatus==='retry-memory'?<>Favorites sync pending. <button className="ops-favorite-retry" type="button" onClick={retry}>Retry</button></>:favoriteMessage&&favoriteStatus==='saved'?favoriteMessage:''}</div>
      {frequent.length>0&&<div className="ops-frequent-tools" aria-label="Frequently used tools"><div className="ops-section-title"><h3><History size={15}/> Frequently used</h3></div><div className="ops-quick-grid">{frequent.map(renderTile)}</div></div>}
      {!favorites.length&&!frequent.length&&quick.length>0&&<div className="ops-frequent-tools"><div className="ops-section-title"><h3>Quick access</h3></div><div className="ops-quick-grid">{quick.map(renderTile)}</div></div>}
    </section>
    {overview?<section className="ops-functions" aria-label="Department functions"><div className="ops-section-title"><h2>Department functions</h2><span>{tools.length} tools · {modules.length} functions</span></div><div className="ops-module-grid">{modules.map(module=>{const Icon=module.icon;return <article className="ops-module" key={module.id}><button type="button" className="ops-module-heading" onClick={()=>choose(module.id)} title={module.description}><span className="ops-module-icon"><Icon size={19}/></span><span><h3>{module.title} <UnreadBadge pages={module.tools.flatMap(familyPages)}/></h3><small>{module.tools.length} tools</small></span><ChevronRight size={16}/></button><div className="ops-module-shortcuts">{module.tools.slice(0,2).map(tool=><ModuleShortcut key={tool.page} tool={tool} selected={starred.has(tool.page)} onToggle={pin}/>)}</div>{module.tools.length>2&&<button className="ops-module-more" type="button" onClick={()=>choose(module.id)}>View {module.tools.length} tools <ArrowRight size={13}/></button>}</article>})}</div></section>
   :<section className="ops-tool-directory"><nav className="ops-directory-tabs" aria-label="Department functions"><button type="button" onClick={()=>choose('overview')}><ChevronLeft size={15}/> Overview</button><button type="button" aria-pressed={!q&&category==='all'} onClick={()=>choose('all')}>All tools</button>{modules.map(m=><button key={m.id} type="button" aria-pressed={!q&&category===m.id} onClick={()=>choose(m.id)}>{m.title} <UnreadBadge pages={m.tools.flatMap(familyPages)}/></button>)}</nav>
    <div className="ops-section-title"><h2>{q?'Search results':selected?.title||'All tools'}</h2><span>{results.reduce((n,m)=>n+m.tools.length,0)} results</span></div>
    {!results.length&&<div className="ops-directory-empty">No authorized tools match this search.</div>}
    {results.map(module=><section key={module.id} className="ops-directory-group">{(!selected||q)&&<h3>{module.title}</h3>}<div className="ops-directory-grid">{module.tools.map(renderTile)}</div></section>)}
   </section>}
   </div>
  </div>
 </div>;
}
