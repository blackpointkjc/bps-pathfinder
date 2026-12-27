import {UnreadBadge} from '@/lib/workspaceUnread.js';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, Home, RadioTower, Search } from 'lucide-react';
import { workspaceSections } from '@/lib/workspaceCatalog';
import { matchWords,pageCopy } from '@/lib/pageSearch';
import { canAccessPage } from '@/lib/workspaceAccess';
import { createPageUrl } from '@/utils';

export default function WorkspaceNav({user,page,search='',setSearch,onNavigate,reportsOnly=false,unreadCounts={}}){
 const sections=workspaceSections(user);
 const [expanded,setExpanded]=useState({});
 const q=search.trim().toLowerCase();
 const matches=(label,route,section)=> (!reportsOnly||/report|review|handover/i.test(label+' '+route))&&(!q||matchWords(q,label,route,section,pageCopy(route)));
 return <div className="pf-workspace-nav">
  <label className="pf-workspace-search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find a tool…" aria-label="Search authorized Pathfinder tools"/></label>
  <nav aria-label="Assigned workspace tools">
   {canAccessPage(user,'Home')&&!q&&!reportsOnly&&<Link to={createPageUrl('Home')} onClick={onNavigate} aria-current={page==='Home'?'page':undefined} className="pf-workspace-link pf-workspace-home"><Home size={17}/>Workspace home</Link>}
   {sections.map(({key,label,Icon,links})=>{
    const visible=links.filter(([name,route])=>matches(name,route,label));
    if(!visible.length)return null;
    const active=visible.some(([,route])=>route===page);
    const open=Boolean(q)||reportsOnly||(expanded[key]??active);
    return <div key={key} className="pf-workspace-nav-section"><button type="button" aria-expanded={open} onClick={()=>setExpanded(prev=>({...prev,[key]:!open}))} className="pf-workspace-group"><Icon size={17}/><span>{label}</span><UnreadBadge pages={visible.map(([,route])=>route)}/><ChevronDown size={15} className={open?'pf-chevron-open':''}/></button>
     {open&&<div className="pf-workspace-nav-items">{visible.map(([name,route,ToolIcon])=><Link key={route} to={createPageUrl(route)} onClick={onNavigate} aria-current={page===route?'page':undefined} className="pf-workspace-link"><ToolIcon size={15}/><span>{name}</span><UnreadBadge page={route}/></Link>)}</div>}
    </div>;
   })}
   {canAccessPage(user,'CADCenter')&&!reportsOnly&&(!q||'cad center command dashboard map units'.includes(q))&&<Link to={createPageUrl('CADCenter')} onClick={onNavigate} className="pf-workspace-cad-link"><RadioTower size={19}/><span><b>CAD Center <UnreadBadge pages={['CADCenter','CommandDashboard','OfficerDispatchQueue','BOLOAlerts','UnitStatus','Navigation','CallHistory']}/></b><small>Live operations</small></span><ChevronRight size={16}/></Link>}
   {q&&!sections.some(s=>s.links.some(([n,p])=>matches(n,p,s.label)))&&!(canAccessPage(user,'CADCenter')&&'cad center command dashboard map units'.includes(q))&&<p className="pf-workspace-empty">No assigned tools match.</p>}
  </nav>
 </div>;
}
