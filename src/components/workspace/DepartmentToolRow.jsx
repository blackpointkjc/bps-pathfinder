import WorkspaceDestination from './WorkspaceDestination.jsx';
import {ChevronRight} from 'lucide-react';
import {createPageUrl} from '@/utils';
import {familyPages} from '@/lib/operationsToolFamilies';
import {UnreadBadge} from '@/lib/workspaceUnread.js';
import WorkspaceFavoriteButton from './WorkspaceFavoriteButton.jsx';

export default function DepartmentToolRow({tool,selected,onToggle}){
 const Icon=tool.icon;
 const params=new URLSearchParams(tool.query||'');if(tool.role)params.set('area',tool.role);
 const target=createPageUrl(tool.targetPage||tool.page)+(params.size?'?'+params.toString():'');
 return <li className="df-tool" data-favorite={selected}>
  <WorkspaceDestination tool={tool} className="df-tool-link" to={target} title={tool.detail?tool.label+' · '+tool.detail:tool.label}>
   <Icon className="df-tool-icon" size={16} strokeWidth={1.8} aria-hidden="true"/>
   <span className="df-tool-text"><strong>{tool.label}</strong>{tool.matchedLabel&&tool.matchedLabel!==tool.label&&<small>{tool.matchedLabel}</small>}</span>
   <UnreadBadge pages={familyPages(tool)}/>
   <ChevronRight className="df-tool-arrow" size={15} aria-hidden="true"/>
  </WorkspaceDestination>
  {!tool.searchOnly&&<WorkspaceFavoriteButton tool={tool} selected={selected} onToggle={onToggle}/>}
 </li>;
}
