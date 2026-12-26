import IAEntryLinks from '@/components/ia/IAEntryLinks';
import { useAuth } from '@/lib/AuthContext';
import { canAccessPage } from '@/lib/workspaceAccess';
import { useSearchParams } from 'react-router-dom';
import { GraduationCap, Users, BookOpen, ShieldCheck, ClipboardCheck, FileText, Search } from 'lucide-react';
import ManageStudents from './ManageStudents';
import AdminTrainingCompliance from './AdminTrainingCompliance';
import TrainingRecords from './TrainingRecords';
import AdminTraining from './AdminTraining';
import AdminDocuments from './AdminDocuments';
import TrainerOverview from './TrainerOverview';

const workflows = [
 {id:'students',page:'ManageStudents',title:'Students & Approvals',detail:'Invite, review, and approve students',Icon:Users,View:ManageStudents},
 {id:'compliance',page:'AdminTrainingCompliance',title:'Certification Reviews',detail:'Review officer files, renewals, and compliance',Icon:ShieldCheck,View:AdminTrainingCompliance},
 {id:'courses',page:'AdminTraining',title:'Build & Assign Training',detail:'Create lessons, courses, and assignments',Icon:GraduationCap,View:AdminTraining},
 {id:'classes',page:'TrainingRecords',title:'Classes & Certificates',detail:'Manage rosters, completions, and certificates',Icon:BookOpen,View:TrainingRecords},
 {id:'documents',page:'AdminDocuments',title:'Training Resources',detail:'Documents and training policies',Icon:FileText,View:AdminDocuments},
 {id:'overview',page:'TrainerOverview',title:'Activity & Reporting',detail:'Review workload, metrics, and submissions',Icon:ClipboardCheck,View:TrainerOverview},
];

export default function TrainerCenter({embedded=false}) {
 const [params,setParams] = useSearchParams();
 const {user}=useAuth();
 const sectionKey=embedded?'trainer_section':'section';
 const allowed=workflows.filter(w=>canAccessPage(user,w.page));
 const selected=allowed.find(w=>w.id===params.get(sectionKey))||allowed.find(w=>w.id==='overview')||allowed[0];
 const choose=id=>{const next=new URLSearchParams(params);next.set(sectionKey,id);next.delete('compliance_view');setParams(next,{replace:true});};
 if(!selected)return <p className="p-4 text-slate-400">Training management access required.</p>;
 const View=selected.View;
 return <div className="min-w-0 bg-[#080d18] text-slate-100">
  <header className="border-b border-slate-700 px-3 py-3 md:px-5">
   <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-bold">Training management</h1><IAEntryLinks/></div>
   <nav aria-label="Training workflows" className="mt-3 flex flex-wrap gap-2">
    {[...allowed].sort((a,b)=>(a.id==='overview'?-1:b.id==='overview'?1:0)).map(w=><button type="button" key={w.id} onClick={()=>choose(w.id)} aria-current={selected.id===w.id?'page':undefined} className={`inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${selected.id===w.id?'border-violet-400 bg-violet-900/70 text-white':'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'}`}><w.Icon className="h-4 w-4 shrink-0"/>{w.id==='overview'?'Overview & tasks':w.title}</button>)}
   </nav>
  </header>
  <main className={selected.id==='overview'?'min-w-0':'min-w-0 bg-slate-50 text-slate-900'}><View key={selected.id} embedded /></main>
 </div>;
}
