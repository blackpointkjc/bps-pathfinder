import {Eye,ChevronDown,X,ShieldCheck} from 'lucide-react';
import './workspace-role-preview.css';

export default function WorkspaceRolePreviewBar({options,role,title,onChoose,inspected,onDismiss}){
 if(!options.length)return null;
 const active=Boolean(role);
 return <section className="ops-role-preview-bar" data-preview-active={active} aria-label="Workspace role preview">
  <div className="ops-role-preview-controls">
   <label className="ops-role-preview-label"><Eye size={17} aria-hidden="true"/><span>Preview workspace</span><span className="ops-role-preview-select"><select aria-label="Preview workspace role" value={role||''} onChange={e=>onChoose(e.target.value)}><option value="">My workspace</option>{options.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}</select><ChevronDown size={15} aria-hidden="true"/></span></label>
   {active&&<div className="ops-role-preview-state"><ShieldCheck size={16}/><strong>Viewing {title}</strong><span>Workspace preview only · your signed-in role is unchanged</span><button type="button" onClick={()=>onChoose('')}><X size={16}/> Exit preview</button></div>}
  </div>
  {active&&inspected&&<div className="ops-role-preview-inspect" role="status"><div><strong>{inspected.label}</strong><p>{inspected.sections?.length>1?'Available sections: '+inspected.sections.map(t=>t.tabLabel||t.label).join(' · '):'This tool is available to the selected role.'}</p><small>Live tools are not opened in role preview.</small></div><button type="button" aria-label="Close tool preview" onClick={onDismiss}><X size={16}/></button></div>}
 </section>;
}
