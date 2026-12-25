import {useWorkspaceToolUsage} from '@/lib/useWorkspaceToolUsage';
import {frequentTools} from '@/lib/workspaceToolUsage';
import {FIELD_TASKS} from '@/lib/mobileFieldLayout';
import {useMobileFieldLayout} from '@/hooks/useMobileFieldLayout';
import {UnreadBadge} from '@/lib/workspaceUnread.js';
import { useMemo, useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, LayoutGrid, LogOut, RadioTower, Search, Shield, Star, X, History, Clock3, ScanLine, FileText, Calendar, Map as MapIcon } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { operationsModules, searchOperations } from '@/lib/operationsWorkspace';
import { favoriteTools } from '@/lib/workspaceFavorites';
import { useWorkspaceFavorites } from '@/lib/useWorkspaceFavorites';
import { canAccessPage, workspaceTitle } from '@/lib/workspaceAccess';
import { createPageUrl } from '@/utils';
import '@/components/workspace/operations-workspace.css';

const PRIORITY=['OfficerDispatchQueue','TimeClock','Schedule','DispatchCenter','IncidentReports','SupervisorTasks','HRManageCompanyEmployees','AdminDashboard','AdminTrainingCompliance','OfficerInbox','ClientDashboard','AdminSupportStaffClock','ProfessionalStandards','AccountingPayroll'];
const href=tool=>createPageUrl(tool.targetPage||tool.page)+(tool.query?'?'+tool.query:'');
const nameOf=user=>[user?.rank,user?.last_name].filter(Boolean).join(' ')||user?.full_name||user?.email||'Pathfinder user';

function FavoriteButton({tool,selected,onToggle}){
 const label=(selected?'Remove ':'Add ')+tool.label+(selected?' from favorites':' to favorites');
 return <button type="button" className="ops-pin" aria-label={label} aria-pressed={selected} onClick={()=>onToggle(tool.page)} title={label}><Star size={17} fill={selected?'currentColor':'none'}/></button>;
}
function ToolTile({tool,selected,onToggle}){
 const Icon=tool.icon;
 return <article className="ops-tool-tile" data-favorite={selected}><Link to={href(tool)}><span className="ops-tool-icon"><Icon size={19}/></span><span><strong>{tool.label} <UnreadBadge page={tool.page}/></strong>{tool.detail&&<small>{tool.detail}</small>}</span><ChevronRight className="ops-tile-arrow" size={17}/></Link><FavoriteButton tool={tool} selected={selected} onToggle={onToggle}/></article>;
}
function ModuleShortcut({tool,selected,onToggle}){
 return <div className="ops-module-shortcut"><Link to={href(tool)}>{tool.label}<UnreadBadge page={tool.page}/><ArrowRight size={14}/></Link><FavoriteButton tool={tool} selected={selected} onToggle={onToggle}/></div>;
}

export default function Home(){
 const {user,logout}=useAuth();
 const mobileField=useMobileFieldLayout();
 const location=useLocation();const navigate=useNavigate();
 const params=new URLSearchParams(location.search);const category=params.get('module')||'overview';
 const [search,setSearch]=useState('');
 useEffect(()=>{setSearch('')},[location.search]);
 const modules=useMemo(()=>operationsModules(user),[user]);
 const tools=useMemo(()=>modules.flatMap(m=>m.tools),[modules]);
 const byPage=useMemo(()=>new Map(tools.map(tool=>[tool.page,tool])),[tools]);
 const {pins,status:favoriteStatus,message:favoriteMessage,toggle,retry}=useWorkspaceFavorites(user);
 const pin=page=>{const tool=byPage.get(page);if(tool)toggle(page,tool.label)};
 const favorites=favoriteTools(pins,tools);
 const usage=useWorkspaceToolUsage(user);
 const frequent=frequentTools(usage,tools,pins);
 const starred=new Set(pins);
 const quick=PRIORITY.map(p=>byPage.get(p)).filter(Boolean).slice(0,6);
 const q=search.trim();
 const selected=modules.find(m=>m.id===category);
 const results=q?searchOperations(modules,q):category==='all'?modules:selected?[selected]:[];
 const overview=!q&&(!category||category==='overview'||(!selected&&category!=='all'));
 const choose=id=>{setSearch('');navigate({pathname:createPageUrl('Home'),search:id==='overview'?'':'?module='+id});};
 const cad=canAccessPage(user,'CADCenter');const dispatch=canAccessPage(user,'DispatchCenter');
 const renderTile=tool=><ToolTile key={tool.page} tool={tool} selected={starred.has(tool.page)} onToggle={pin}/>;
 return <div className="ops-workspace" aria-label={workspaceTitle(user)}>
  <div className="ops-workspace-inner">
   <header className="ops-welcome">
    <div className="ops-welcome-heading"><span className="ops-brand-mark"><Shield size={26}/></span><div><h1>{workspaceTitle(user)}</h1><p>Pathfinder · Black Point Security</p></div></div>
    <div className="ops-account"><div>{user?.profile_photo_url?<img src={user.profile_photo_url} alt=""/>:<span className="ops-avatar">{(user?.first_name?.[0]||user?.full_name?.[0]||'P').toUpperCase()}</span>}</div><div><strong>{nameOf(user)}</strong><small>{user?.unit_number?'Unit '+user.unit_number:user?.email}</small></div><button type="button" onClick={()=>logout(true)} title="Sign out" aria-label="Sign out"><LogOut size={18}/></button></div>
   </header>
   <div className="ops-searchbar"><label><Search size={21}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search tasks, forms, records and tools" aria-label="Search all authorized department tools"/>{search&&<button onClick={()=>setSearch('')} type="button" aria-label="Clear search"><X size={18}/></button>}</label><button type="button" className="ops-all-button" onClick={()=>choose(category==='all'?'overview':'all')}><LayoutGrid size={17}/>{category==='all'?'Overview':'All tools'}</button></div>
   <section className="ops-favorites" aria-label="Favorites">
     <div className="ops-section-title"><h2><Star size={19} fill="currentColor"/> Favorites</h2><span>{favorites.length?favorites.length+' saved '+(favorites.length===1?'tool':'tools'):'Star any tool to keep it here.'}</span></div>
     <div className="ops-favorites-status" role="status" aria-live="polite">{favoriteMessage}{favoriteStatus==='saving'?' Saving to your account…':favoriteStatus==='loading'?' Checking saved favorites…':favoriteStatus==='retry'||favoriteStatus==='retry-memory'?<> {favoriteStatus==='retry'?'Favorites are kept on this device; account sync will retry.':'Account sync failed and device storage is unavailable. Keep this workspace open and retry.'} <button className="ops-favorite-retry" type="button" onClick={retry}>Retry now</button></>:favoriteStatus==='saved'&&favoriteMessage?' Saved to your account.':''}</div>
     {favorites.length?<div className="ops-quick-grid">{favorites.map(renderTile)}</div>:<div className="ops-favorites-empty"><Star size={18}/><span>{favoriteStatus==='loading'?'Loading account favorites…':'No favorites yet. Select the star beside any tool.'}</span></div>}
     {frequent.length>0&&<div className="ops-frequent-tools" aria-label="Frequently used tools"><div className="ops-section-title"><h3><History size={17}/> Frequently used</h3><span>Automatically personalized</span></div><div className="ops-quick-grid">{frequent.map(renderTile)}</div></div>}
   </section>
   {mobileField&&overview&&FIELD_TASKS.some(([page])=>canAccessPage(user,page))&&<section className="ops-field-actions" aria-label="Officer field tools"><h2>Field tools</h2><div>{FIELD_TASKS.filter(([page])=>canAccessPage(user,page)).map(([page,label,icon])=>{const Icon=({calls:RadioTower,clock:Clock3,scan:ScanLine,report:FileText,calendar:Calendar,map:MapIcon})[icon];return <Link key={page} to={createPageUrl(page)}><Icon size={23}/><strong>{label}</strong><UnreadBadge page={page}/></Link>})}</div></section>}
   {overview&& <>{(cad||dispatch)&&<section className="ops-command-launch" aria-label="Emergency communications and CAD">
      <div className="ops-command-copy"><div className="ops-command-icon"><RadioTower size={26}/></div><div><h2>Computer-aided dispatch</h2><p>Incident command, live unit status and field response.</p></div></div>
      <div className="ops-command-actions">{cad&&<Link className="ops-command-primary" to={createPageUrl('CADCenter')}>Open CAD console <UnreadBadge pages={['CADCenter','CommandDashboard','OfficerDispatchQueue','BOLOAlerts','UnitStatus','Navigation','CallHistory','CadResponseAnalytics']}/> <ArrowUpRight size={18}/></Link>}{dispatch&&<Link className="ops-command-secondary" to={createPageUrl('DispatchCenter')}>Dispatch workstation <UnreadBadge page="DispatchCenter"/> <ArrowRight size={17}/></Link>}</div>
    </section>}
    {!favorites.length&&!frequent.length&&quick.length>0&&<section className="ops-quick-section"><div className="ops-section-title"><h2>Quick access</h2><span>Suggested tools</span></div><div className="ops-quick-grid">{quick.map(renderTile)}</div></section>}
    <section><div className="ops-section-title"><h2>Department functions</h2><span>{tools.length} tools available</span></div><div className="ops-module-grid">{modules.map(module=>{const Icon=module.icon;return <article className="ops-module" key={module.id}><button type="button" className="ops-module-heading" onClick={()=>choose(module.id)}><span className="ops-module-icon"><Icon size={22}/></span><span><h3>{module.title} <UnreadBadge pages={module.tools.map(t=>t.page)}/></h3><small>{module.tools.length} tools</small></span><ChevronRight size={19}/></button><p>{module.description}</p><div className="ops-module-shortcuts">{module.tools.slice(0,3).map(tool=><ModuleShortcut key={tool.page} tool={tool} selected={starred.has(tool.page)} onToggle={pin}/>)}</div>{module.tools.length>3&&<button className="ops-module-more" type="button" onClick={()=>choose(module.id)}>View all {module.tools.length} tools <ArrowRight size={15}/></button>}</article>})}</div></section>
   </>}
   {!overview&&<section className="ops-tool-directory"><nav className="ops-directory-tabs" aria-label="Department functions"><button type="button" onClick={()=>choose('overview')}><ChevronLeft size={15}/> Overview</button><button type="button" aria-pressed={!q&&category==='all'} onClick={()=>choose('all')}>All tools</button>{modules.map(m=><button key={m.id} type="button" aria-pressed={!q&&category===m.id} onClick={()=>choose(m.id)}>{m.title} <UnreadBadge pages={m.tools.map(t=>t.page)}/></button>)}</nav>
    <div className="ops-section-title"><h2>{q?'Search results':selected?.title||'All tools'}</h2><span>{results.reduce((n,m)=>n+m.tools.length,0)} results</span></div>
    {!results.length&&<div className="ops-directory-empty">No authorized tools match this search.</div>}
    {results.map(module=><section key={module.id} className="ops-directory-group">{(!selected||q)&&<h3>{module.title}</h3>}<div className="ops-directory-grid">{module.tools.map(renderTile)}</div></section>)}
   </section>}
  </div>
 </div>;
}
