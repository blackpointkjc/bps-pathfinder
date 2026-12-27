import {ArrowLeft,SearchX} from 'lucide-react';
import {familyPages} from '@/lib/operationsToolFamilies';
import {UnreadBadge} from '@/lib/workspaceUnread.js';
import DepartmentToolRow from './DepartmentToolRow.jsx';
import './department-functions.css';

// Field essentials first, followed by department support functions.
const order=['patrol','records','scheduling','enforcement','communications','command','personnel','accountability','training','sites','fleet','finance','client','management','visitor'];
const rank=id=>{const i=order.indexOf(id);return i<0?order.length:i};
const sortModules=modules=>[...modules].sort((a,b)=>rank(a.id)-rank(b.id));

export default function DepartmentFunctionDirectory({title='Department functions',modules,results,category,query,overview,starred,onToggle,onChoose,onClearSearch}){
 const shown=query?results:sortModules(results);
 const focused=shown.length===1;
 const selected=modules.find(m=>m.id===category);
 return <section className={'department-directory '+(overview?'ops-functions':'ops-tool-directory')} aria-labelledby="department-functions-title">
  <div className="df-toolbar">
   <div className="df-heading">
    <h2 id="department-functions-title">{query?'Search all authorized workspaces':title}</h2>
   </div>
   {!query&&selected&&<button className="df-return" type="button" onClick={()=>onChoose('overview')}><ArrowLeft size={16} aria-hidden="true"/> Back to workspace</button>}
  </div>
  {query&&<div className="df-search-status" role="status"><span>Results for <strong>{query}</strong></span><button type="button" onClick={onClearSearch}>Clear search</button></div>}
  {shown.length===0?<div className="df-empty"><SearchX size={26}/><strong>{query?'No matching tools':'No department functions assigned'}</strong>{query&&<button type="button" onClick={onClearSearch}>Clear search</button>}</div>:
   <div className="df-grid" data-focused={focused}>
    {shown.map(module=>{
     const Icon=module.icon;
     return <article key={module.id} className="df-card" data-function={module.id} aria-labelledby={'df-title-'+module.id}>
      <header className="df-card-header">
       <span className="df-card-icon"><Icon size={21} strokeWidth={1.8} aria-hidden="true"/></span>
       <div className="df-card-heading"><h3 id={'df-title-'+module.id}>{module.title} <UnreadBadge pages={module.tools.flatMap(familyPages)}/></h3><span>{module.tools.length} {module.tools.length===1?'tool':'tools'}</span></div>
      </header>
      <ul className="df-tool-list">{module.tools.map(tool=><DepartmentToolRow key={tool.page} tool={tool} selected={starred.has(tool.page)} onToggle={onToggle}/>)}</ul>
     </article>;
    })}
   </div>}
 </section>;
}
