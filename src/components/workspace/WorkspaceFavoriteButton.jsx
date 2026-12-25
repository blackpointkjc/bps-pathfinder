import {Star} from 'lucide-react';

export default function WorkspaceFavoriteButton({tool,selected,onToggle}){
 const label=(selected?'Remove ':'Add ')+tool.label+(selected?' from favorites':' to favorites');
 return <button type="button" className="ops-pin" aria-label={label} aria-pressed={selected} onClick={()=>onToggle(tool.page)} title={label}><Star size={15} fill={selected?'currentColor':'none'}/></button>;
}
