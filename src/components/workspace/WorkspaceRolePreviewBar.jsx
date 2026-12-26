import {useEffect,useRef} from 'react';
import {Eye,Shield,UserRound,Users,GraduationCap,BookOpen,Briefcase,ShieldCheck,Building2,DoorOpen,Wallet,ArrowLeft} from 'lucide-react';
import {Link} from 'react-router-dom';
import {workspacePreviewHomeHref} from '@/lib/workspaceRolePreview';
import './workspace-role-preview.css';

const icons={admin:Shield,officer:UserRound,supervisor:Users,trainer:BookOpen,student:GraduationCap,hr:Briefcase,standards:ShieldCheck,client:Building2,visitor:DoorOpen,accounting:Wallet};
export default function WorkspaceRolePreviewBar({options,role,onChoose}){
 const choices=useRef(null);
 useEffect(()=>{const strip=choices.current;const current=strip?.querySelector('[aria-pressed=true]');if(!current||strip.scrollWidth<=strip.clientWidth)return;const bounds=strip.getBoundingClientRect();const item=current.getBoundingClientRect();if(item.right>bounds.right)strip.scrollLeft+=item.right-bounds.right+8;else if(item.left<bounds.left)strip.scrollLeft-=bounds.left-item.left+8;},[role]);
 if(!options.length)return null;
 const active=Boolean(role);
 return <section id="private-workspace-role-preview" className="ops-role-preview-bar" data-preview-active={active} aria-label="Workspace role preview">
  <div className="ops-role-preview-heading"><Eye size={15} aria-hidden="true"/><strong>View workspace as</strong>{active&&<span className="ops-role-preview-live">Admin session · live tools</span>}</div>
  <div ref={choices} className="ops-role-preview-choices" role="group" aria-label="Workspace roles">
   {options.map(option=>{const Icon=icons[option.id]||UserRound;const selected=(role||'admin')===option.id;return <button key={option.id} type="button" data-role={option.id} aria-pressed={selected} onClick={()=>onChoose(option.id)}><Icon size={15} aria-hidden="true"/><span>{option.label}</span></button>})}
  </div>
  {active&&<button className="ops-role-preview-exit" type="button" onClick={()=>onChoose('admin')}><ArrowLeft size={15}/> Return to admin</button>}
 </section>;
}

export function WorkspaceReviewReturn({role,title,module}){
 return <div className="ops-role-review-return"><Link to={workspacePreviewHomeHref(role,module)}><ArrowLeft size={15}/> {title}</Link><span>Admin session · reviewing tools</span><Link to="/Home">Return to admin</Link></div>;
}
