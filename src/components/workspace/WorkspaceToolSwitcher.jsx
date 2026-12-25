import {useMemo} from 'react';
import {Link} from 'react-router-dom';
import {createPageUrl} from '@/utils';
import {familyForRoute} from '@/lib/operationsToolFamilies';
import {UnreadBadge} from '@/lib/workspaceUnread';
import './tool-family-tabs.css';

// Every link is a real, independently permission-checked destination.
// No second sidebar, and no duplicate Teams/legacy tabs.
export default function WorkspaceToolSwitcher({user,page}){
 const family=useMemo(()=>familyForRoute(user,page),[user,page]);
 if(!family||family.native||!family.sections||family.sections.length<2||page==='HRCenter')return null;
 const active=family.aliases?.[page]||page;
 return <nav className="pf-tool-family-bar" aria-label={family.label}>
  <strong>{family.label}</strong>
  <div className="pf-tool-family-tabs">{family.sections.map(t=><Link key={t.page} to={createPageUrl(t.targetPage||t.page)+(t.query?'?'+t.query:'')} aria-current={active===t.page?'page':undefined}>{t.tabLabel}<UnreadBadge pages={[t.page,...Object.keys(family.aliases||{}).filter(p=>family.aliases[p]===t.page&&family.memberPages.includes(p))]}/></Link>)}</div>
 </nav>;
}
