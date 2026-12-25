import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, RadioTower, Search, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { workspaceSections } from '@/lib/workspaceCatalog';
import { canAccessPage } from '@/lib/workspaceAccess';
import { createPageUrl } from '@/utils';

export default function Home(){
 const {user}=useAuth();
 const [search,setSearch]=useState('');
 const sections=workspaceSections(user);
 const q=search.trim().toLowerCase();
 const filtered=sections.map(s=>({...s,links:s.links.filter(([label,route])=>!q||(label+' '+route+' '+s.label).toLowerCase().includes(q))})).filter(s=>s.links.length);
 const name=user?.first_name||user?.full_name?.split(' ')[0]||'';
 const cad=canAccessPage(user,'CADCenter');
 const cadMatches=cad&&(!q||'cad center live operations map command units'.includes(q));
 return <div className="pf-workspace-home-page">
  <header className="pf-workspace-intro"><div><div className="pf-workspace-kicker"><ShieldCheck size={17}/> PATHFINDER</div><h1>{name?'Welcome, '+name:'Your workspace'}</h1><p>Everything assigned to your account, in one place.</p></div><label className="pf-workspace-search pf-workspace-home-search"><Search size={19}/><input aria-label="Find a workspace tool" placeholder="Find a task or tool…" value={search} onChange={e=>setSearch(e.target.value)}/></label></header>
  {cadMatches&&<Link to={createPageUrl('CADCenter')} className="pf-cad-entry"><RadioTower size={28}/><span><b>CAD Center</b><small>Live incidents, command board, maps and units</small></span><span className="pf-cad-entry-action">Open CAD <ArrowRight size={18}/></span></Link>}
  <div className="pf-workspace-card-grid">{filtered.map(({key,label,Icon,links})=><section key={key} className="pf-workspace-card"><header><div className="pf-workspace-card-icon"><Icon size={21}/></div><h2>{label}</h2><span>{links.length} {links.length===1?'tool':'tools'}</span></header><div className="pf-workspace-card-links">{links.map(([label,route,ToolIcon])=><Link key={route} to={createPageUrl(route)}><ToolIcon size={16}/><span>{label}</span><ArrowRight size={14}/></Link>)}</div></section>)}</div>
  {!filtered.length&&!cadMatches&&<p className="pf-workspace-empty">No assigned tools match your search.</p>}
 </div>;
}
