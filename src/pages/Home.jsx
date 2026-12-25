import { useMemo, useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Command, LayoutGrid, LogOut, RadioTower, Search, Shield, Star, X } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { operationsModules, searchOperations } from '@/lib/operationsWorkspace';
import { canAccessPage } from '@/lib/workspaceAccess';
import { createPageUrl } from '@/utils';
import '@/components/workspace/operations-workspace.css';

const PRIORITY=['OfficerDispatchQueue','TimeClock','Schedule','DispatchCenter','IncidentReports','SupervisorTasks','HRManageCompanyEmployees','AdminDashboard','AdminTrainingCompliance','OfficerInbox','ClientDashboard','AdminSupportStaffClock','ProfessionalStandards','AccountingPayroll'];
const href=tool=>createPageUrl(tool.targetPage||tool.page)+(tool.query?'?'+tool.query:'');
const nameOf=user=>[user?.rank,user?.last_name].filter(Boolean).join(' ')||user?.full_name||user?.email||'Pathfinder user';

export default function Home(){
 const {user,logout}=useAuth();
 const location=useLocation();const navigate=useNavigate();
 const params=new URLSearchParams(location.search);const category=params.get('module')||'overview';
 const [search,setSearch]=useState('');
 useEffect(()=>{setSearch('')},[location.search]);
 const modules=useMemo(()=>operationsModules(user),[user]);
 const tools=useMemo(()=>modules.flatMap(m=>m.tools),[modules]);
 const byPage=useMemo(()=>new Map(tools.map(tool=>[tool.page,tool])),[tools]);
 const storageKey='pf-workspace-pins:'+String(user?.id||user?.email||'none');
 const [pins,setPins]=useState([]);
 useEffect(()=>{try{const saved=JSON.parse(localStorage.getItem(storageKey)||'[]');setPins(Array.isArray(saved)?saved.filter(page=>typeof page==='string'):[])}catch{setPins([])}},[storageKey]);
 const pin=page=>setPins(previous=>{const next=previous.includes(page)?previous.filter(p=>p!==page):[...previous,page].slice(-8);try{localStorage.setItem(storageKey,JSON.stringify(next))}catch{}return next});
 const quick=[...new Set([...pins,...PRIORITY])].map(p=>byPage.get(p)).filter(Boolean).slice(0,6);
 const q=search.trim();
 const selected=modules.find(m=>m.id===category);
 const results=q?searchOperations(modules,q):category==='all'?modules:selected?[selected]:[];
 const overview=!q&&(!category||category==='overview'||(!selected&&category!=='all'));
 const choose=id=>{setSearch('');navigate({pathname:createPageUrl('Home'),search:id==='overview'?'':'?module='+id});};
 const cad=canAccessPage(user,'CADCenter');const dispatch=canAccessPage(user,'DispatchCenter');
 const ToolTile=({tool})=>{const Icon=tool.icon;return <article className="ops-tool-tile"><Link to={href(tool)}><span className="ops-tool-icon"><Icon size={19}/></span><span><strong>{tool.label}</strong>{tool.detail&&<small>{tool.detail}</small>}</span><ChevronRight className="ops-tile-arrow" size={17}/></Link><button type="button" className="ops-pin" aria-label={(pins.includes(tool.page)?'Unpin ':'Pin ')+tool.label} aria-pressed={pins.includes(tool.page)} onClick={()=>pin(tool.page)} title={pins.includes(tool.page)?'Remove from quick access':'Pin to quick access'}><Star size={16} fill={pins.includes(tool.page)?'currentColor':'none'}/></button></article>};
 return <div className="ops-workspace" aria-label="Pathfinder department workspace">
  <div className="ops-workspace-inner">
   <header className="ops-welcome">
    <div className="ops-welcome-heading"><span className="ops-brand-mark"><Shield size={26}/></span><div><h1>Department workspace</h1><p>Pathfinder · Black Point Security</p></div></div>
    <div className="ops-account"><div>{user?.profile_photo_url?<img src={user.profile_photo_url} alt=""/>:<span className="ops-avatar">{(user?.first_name?.[0]||user?.full_name?.[0]||'P').toUpperCase()}</span>}</div><div><strong>{nameOf(user)}</strong><small>{user?.unit_number?'Unit '+user.unit_number:user?.email}</small></div><button type="button" onClick={()=>logout(true)} title="Sign out" aria-label="Sign out"><LogOut size={18}/></button></div>
   </header>
   <div className="ops-searchbar"><label><Search size={21}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search tasks, forms, records and tools" aria-label="Search all authorized department tools"/>{search&&<button onClick={()=>setSearch('')} type="button" aria-label="Clear search"><X size={18}/></button>}</label><button type="button" className="ops-all-button" onClick={()=>choose(category==='all'?'overview':'all')}><LayoutGrid size={17}/>{category==='all'?'Overview':'All tools'}</button></div>
   {overview&& <>{(cad||dispatch)&&<section className="ops-command-launch" aria-label="Emergency communications and CAD">
      <div className="ops-command-copy"><div className="ops-command-icon"><RadioTower size={26}/></div><div><h2>Computer-aided dispatch</h2><p>Incident command, live unit status and field response.</p></div></div>
      <div className="ops-command-actions">{cad&&<Link className="ops-command-primary" to={createPageUrl('CADCenter')}>Open CAD console <ArrowUpRight size={18}/></Link>}{dispatch&&<Link className="ops-command-secondary" to={createPageUrl('DispatchCenter')}>Dispatch workstation <ArrowRight size={17}/></Link>}</div>
    </section>}
    {quick.length>0&&<section className="ops-quick-section"><div className="ops-section-title"><h2>Quick access</h2><span>Pin frequently used tools to personalize this row.</span></div><div className="ops-quick-grid">{quick.map(tool=><ToolTile key={tool.page} tool={tool}/>)}</div></section>}
    <section><div className="ops-section-title"><h2>Department functions</h2><span>{tools.length} tools available</span></div><div className="ops-module-grid">{modules.map(module=>{const Icon=module.icon;return <article className="ops-module" key={module.id}><button type="button" className="ops-module-heading" onClick={()=>choose(module.id)}><span className="ops-module-icon"><Icon size={22}/></span><span><h3>{module.title}</h3><small>{module.tools.length} tools</small></span><ChevronRight size={19}/></button><p>{module.description}</p><div className="ops-module-shortcuts">{module.tools.slice(0,3).map(tool=><Link key={tool.page} to={href(tool)}>{tool.label}<ArrowRight size={14}/></Link>)}</div>{module.tools.length>3&&<button className="ops-module-more" type="button" onClick={()=>choose(module.id)}>View all {module.tools.length} tools <ArrowRight size={15}/></button>}</article>})}</div></section>
   </>}
   {!overview&&<section className="ops-tool-directory"><nav className="ops-directory-tabs" aria-label="Department functions"><button type="button" onClick={()=>choose('overview')}><ChevronLeft size={15}/> Overview</button><button type="button" aria-pressed={!q&&category==='all'} onClick={()=>choose('all')}>All tools</button>{modules.map(m=><button key={m.id} type="button" aria-pressed={!q&&category===m.id} onClick={()=>choose(m.id)}>{m.title}</button>)}</nav>
    <div className="ops-section-title"><h2>{q?'Search results':selected?.title||'All tools'}</h2><span>{results.reduce((n,m)=>n+m.tools.length,0)} results</span></div>
    {!results.length&&<div className="ops-directory-empty">No authorized tools match this search.</div>}
    {results.map(module=><section key={module.id} className="ops-directory-group">{(!selected||q)&&<h3>{module.title}</h3>}<div className="ops-directory-grid">{module.tools.map(tool=><ToolTile key={tool.page} tool={tool}/>)}</div></section>)}
   </section>}
  </div>
 </div>;
}
