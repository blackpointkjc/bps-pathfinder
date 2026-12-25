import { useMemo, useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, LayoutGrid, LogOut, RadioTower, Search, Shield, Star, X } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { operationsModules, searchOperations } from '@/lib/operationsWorkspace';
import { favoriteAccountKey, favoriteTools, readFavoritePages, toggleFavoritePage, writeFavoritePages } from '@/lib/workspaceFavorites';
import { canAccessPage, workspaceTitle } from '@/lib/workspaceAccess';
import { createPageUrl } from '@/utils';
import '@/components/workspace/operations-workspace.css';

const PRIORITY=['OfficerDispatchQueue','TimeClock','Schedule','DispatchCenter','IncidentReports','SupervisorTasks','HRManageCompanyEmployees','AdminDashboard','AdminTrainingCompliance','OfficerInbox','ClientDashboard','AdminSupportStaffClock','ProfessionalStandards','AccountingPayroll'];
const href=tool=>createPageUrl(tool.targetPage||tool.page)+(tool.query?'?'+tool.query:'');
const nameOf=user=>[user?.rank,user?.last_name].filter(Boolean).join(' ')||user?.full_name||user?.email||'Pathfinder user';
const browserStorage=()=>{try{return typeof localStorage==='undefined'?null:localStorage}catch{return null}};

function FavoriteButton({tool,selected,onToggle}){
 const label=(selected?'Remove ':'Add ')+tool.label+(selected?' from favorites':' to favorites');
 return <button type="button" className="ops-pin" aria-label={label} aria-pressed={selected} onClick={()=>onToggle(tool.page)} title={label}><Star size={17} fill={selected?'currentColor':'none'}/></button>;
}
function ToolTile({tool,selected,onToggle}){
 const Icon=tool.icon;
 return <article className="ops-tool-tile" data-favorite={selected}><Link to={href(tool)}><span className="ops-tool-icon"><Icon size={19}/></span><span><strong>{tool.label}</strong>{tool.detail&&<small>{tool.detail}</small>}</span><ChevronRight className="ops-tile-arrow" size={17}/></Link><FavoriteButton tool={tool} selected={selected} onToggle={onToggle}/></article>;
}
function ModuleShortcut({tool,selected,onToggle}){
 return <div className="ops-module-shortcut"><Link to={href(tool)}>{tool.label}<ArrowRight size={14}/></Link><FavoriteButton tool={tool} selected={selected} onToggle={onToggle}/></div>;
}

export default function Home(){
 const {user,logout}=useAuth();
 const location=useLocation();const navigate=useNavigate();
 const params=new URLSearchParams(location.search);const category=params.get('module')||'overview';
 const [search,setSearch]=useState('');
 useEffect(()=>{setSearch('')},[location.search]);
 const modules=useMemo(()=>operationsModules(user),[user]);
 const tools=useMemo(()=>modules.flatMap(m=>m.tools),[modules]);
 const byPage=useMemo(()=>new Map(tools.map(tool=>[tool.page,tool])),[tools]);
 const account=favoriteAccountKey(user);
 const [favoriteState,setFavoriteState]=useState(()=>({account,pages:readFavoritePages(browserStorage(),account)}));
 const current=useRef(favoriteState);
 const [favoriteMessage,setFavoriteMessage]=useState('');
 const [storageWarning,setStorageWarning]=useState(false);
 // The account may change without an unmount. Never render or write another user's favorites.
 const pins=favoriteState.account===account?favoriteState.pages:readFavoritePages(browserStorage(),account);
 useEffect(()=>{
  const next={account,pages:readFavoritePages(browserStorage(),account)};
  current.current=next;setFavoriteState(next);setFavoriteMessage('');setStorageWarning(false);
  const refresh=event=>{
   if(event.key===null||event.key==='pf-workspace-favorites:v1:'+account){
    const refreshed={account,pages:readFavoritePages(browserStorage(),account)};
    current.current=refreshed;setFavoriteState(refreshed);
   }
  };
  if(typeof window!=='undefined')window.addEventListener('storage',refresh);
  return()=>{if(typeof window!=='undefined')window.removeEventListener('storage',refresh)};
 },[account]);
 const pin=page=>{
  if(!byPage.has(page))return;
  const before=current.current.account===account?current.current.pages:readFavoritePages(browserStorage(),account);
  const next={account,pages:toggleFavoritePage(before,page)};
  // Write from the interaction, not from a render/state updater. Rapid clicks
  // use the latest ref and never lose a selection or truncate the list.
  current.current=next;
  setFavoriteState(next);
  const saved=writeFavoritePages(browserStorage(),account,next.pages);
  setStorageWarning(!saved);
  setFavoriteMessage(byPage.get(page).label+(next.pages.includes(page)?' added to Favorites.':' removed from Favorites.'));
 };
 const favorites=favoriteTools(pins,tools);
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
     <div className="ops-favorites-status" role="status" aria-live="polite">{favoriteMessage}{storageWarning?' Favorites are available for this session, but could not be saved on this device.':''}</div>
     {favorites.length?<div className="ops-quick-grid">{favorites.map(renderTile)}</div>:<div className="ops-favorites-empty"><Star size={18}/><span>No favorites yet. Select the star beside any tool.</span></div>}
   </section>
   {overview&& <>{(cad||dispatch)&&<section className="ops-command-launch" aria-label="Emergency communications and CAD">
      <div className="ops-command-copy"><div className="ops-command-icon"><RadioTower size={26}/></div><div><h2>Computer-aided dispatch</h2><p>Incident command, live unit status and field response.</p></div></div>
      <div className="ops-command-actions">{cad&&<Link className="ops-command-primary" to={createPageUrl('CADCenter')}>Open CAD console <ArrowUpRight size={18}/></Link>}{dispatch&&<Link className="ops-command-secondary" to={createPageUrl('DispatchCenter')}>Dispatch workstation <ArrowRight size={17}/></Link>}</div>
    </section>}
    {!favorites.length&&quick.length>0&&<section className="ops-quick-section"><div className="ops-section-title"><h2>Quick access</h2><span>Suggested tools</span></div><div className="ops-quick-grid">{quick.map(renderTile)}</div></section>}
    <section><div className="ops-section-title"><h2>Department functions</h2><span>{tools.length} tools available</span></div><div className="ops-module-grid">{modules.map(module=>{const Icon=module.icon;return <article className="ops-module" key={module.id}><button type="button" className="ops-module-heading" onClick={()=>choose(module.id)}><span className="ops-module-icon"><Icon size={22}/></span><span><h3>{module.title}</h3><small>{module.tools.length} tools</small></span><ChevronRight size={19}/></button><p>{module.description}</p><div className="ops-module-shortcuts">{module.tools.slice(0,3).map(tool=><ModuleShortcut key={tool.page} tool={tool} selected={starred.has(tool.page)} onToggle={pin}/>)}</div>{module.tools.length>3&&<button className="ops-module-more" type="button" onClick={()=>choose(module.id)}>View all {module.tools.length} tools <ArrowRight size={15}/></button>}</article>})}</div></section>
   </>}
   {!overview&&<section className="ops-tool-directory"><nav className="ops-directory-tabs" aria-label="Department functions"><button type="button" onClick={()=>choose('overview')}><ChevronLeft size={15}/> Overview</button><button type="button" aria-pressed={!q&&category==='all'} onClick={()=>choose('all')}>All tools</button>{modules.map(m=><button key={m.id} type="button" aria-pressed={!q&&category===m.id} onClick={()=>choose(m.id)}>{m.title}</button>)}</nav>
    <div className="ops-section-title"><h2>{q?'Search results':selected?.title||'All tools'}</h2><span>{results.reduce((n,m)=>n+m.tools.length,0)} results</span></div>
    {!results.length&&<div className="ops-directory-empty">No authorized tools match this search.</div>}
    {results.map(module=><section key={module.id} className="ops-directory-group">{(!selected||q)&&<h3>{module.title}</h3>}<div className="ops-directory-grid">{module.tools.map(renderTile)}</div></section>)}
   </section>}
  </div>
 </div>;
}
