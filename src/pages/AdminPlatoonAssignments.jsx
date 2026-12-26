import {useMemo,useState,useEffect} from 'react';
import {useQuery,useMutation,useQueryClient} from '@tanstack/react-query';
import {Network,Search,Save,RefreshCw,Shield,ChevronRight} from 'lucide-react';
import {Link} from 'react-router-dom';
import {toast} from 'sonner';
import {base44,clearBase44ReadCacheMatching} from '@/api/base44Client';
import {invalidateAppDirectory} from '@/lib/appDirectory';
import {isOperationalOfficer} from '@/lib/directoryUtils';
import {comparePersonnel,canAssignSubstation} from '@/utils/rankPolicy';
import {previewAutomaticSupervisor} from '@/utils/automaticReporting';
import {reportingLabel} from '@/utils/commandReporting';
import {buildOrgTree} from '@/lib/orgStructure';
import OrgAssignmentFields from '@/components/admin/OrgAssignmentFields';
import {assignmentDraft,changeRegionalAssignment,isCompanyCommand,regionalPlatoons} from '@/lib/regionalAssignments';
import {personnelViewUrl} from '@/lib/personnelCenter';
const displayName=user=>[user?.rank,user?.last_name||user?.first_name||user?.email].filter(Boolean).join(' ');
const field='w-full min-w-0 rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white';
const button='inline-flex items-center justify-center gap-2 rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-100 disabled:opacity-40';
export default function AdminPlatoonAssignments(){
 const qc=useQueryClient();const [search,setSearch]=useState('');const [region,setRegion]=useState('');const [platoon,setPlatoon]=useState('');const [id,setId]=useState('');const [draft,setDraft]=useState(null);const [syncing,setSyncing]=useState(false);
 const {data:me}=useQuery({queryKey:['currentUser'],queryFn:()=>base44.auth.me()});
 const allowed=me?.role==='admin'||(me?.additional_roles||[]).includes('full_access');
 const directory=useQuery({queryKey:['regionalAssignmentDirectory'],enabled:!!allowed,queryFn:async()=>{const res=await base44.functions.invoke('getAppDirectory',{});const p=res?.data||res||{};if(p.error)throw new Error(p.error);return p;},staleTime:30000,refetchOnWindowFocus:true});
 const platoonQuery=useQuery({queryKey:['companyPlatoons'],enabled:!!allowed,queryFn:async()=>{const res=await base44.functions.invoke('manageCompanyPlatoons',{action:'list'});const p=res?.data||res||{};if(p.error||!p.success)throw new Error(p.error||'Platoons unavailable');return p.platoons||[];},staleTime:60000});
 const users=directory.data?.users||[],divisions=directory.data?.divisions||[],platoons=platoonQuery.data||[];
 const operational=useMemo(()=>users.filter(isOperationalOfficer).filter(u=>!u.termination_date&&!u.disabled).sort(comparePersonnel),[users]);
 const regions=[...new Set([...buildOrgTree(divisions.filter(row=>row.active!==false)).map(row=>row.name),...operational.map(row=>row.division).filter(Boolean)])].sort();
 const filtered=operational.filter(row=>(!region||row.division===region)&&(!platoon||row.platoon===platoon)&&[displayName(row),row.unit_number,row.badge_number,row.email,row.division,row.subdivision].join(' ').toLowerCase().includes(search.toLowerCase()));
 const selected=operational.find(row=>row.id===id);
 const state=draft||assignmentDraft(selected);
 const options=selected?regionalPlatoons(platoons,state.division,selected):[];
 const command=isCompanyCommand(selected?.rank);
 const refresh=async()=>{clearBase44ReadCacheMatching('function:getAppDirectory:');invalidateAppDirectory();await Promise.all(['regionalAssignmentDirectory','platoonUsers','allUsersRank','rankStructureSnapshotV6'].map(key=>qc.invalidateQueries({queryKey:[key]})));};
 useEffect(()=>{const onUpdate=()=>{clearBase44ReadCacheMatching('function:getAppDirectory:');qc.invalidateQueries({queryKey:['regionalAssignmentDirectory']});};window.addEventListener('bps:personnel-updated',onUpdate);return()=>window.removeEventListener('bps:personnel-updated',onUpdate);},[qc]);
 const save=useMutation({mutationFn:async({user,assignment})=>{
   if(!command&&assignment.platoon&&!regionalPlatoons(platoons,assignment.division,user).includes(assignment.platoon))throw new Error('Platoon must belong to the selected region.');
   if(assignment.platoon&&assignment.platoon!=='Command'&&!assignment.division)throw new Error('Select a region first.');
   const updates={...assignment,substation:canAssignSubstation(user.rank)?assignment.substation:'',platoon:isCompanyCommand(user.rank)?'Command':assignment.platoon};
   const response=await base44.functions.invoke('updateUser',{userId:user.id,updates});const p=response?.data||response||{};
   if(p.error||p.success!==true)throw new Error(p.error||'Assignment was not confirmed.');
   return p;
 },onSuccess:async p=>{setDraft(null);await refresh();window.dispatchEvent(new Event('bps:personnel-updated'));if(p.warnings?.length)toast.warning('Assignment saved. '+p.warnings.join(' '));else toast.success('Regional assignment and reporting chain saved.');},onError:e=>toast.error(e.message)});
 const repair=async()=>{if(!region||!platoon)return;setSyncing(true);try{const res=await base44.functions.invoke('reconcilePlatoonReporting',{region,platoon});const p=res?.data||res||{};if(p.error||!p.success)throw new Error(p.error||'Repair was not confirmed');toast.success(p.complete?'Reporting chain repaired.':'Partial repair. Run again to finish.');await refresh();}catch(e){toast.error(e.message);}finally{setSyncing(false);}};
 if(!me)return <div className="p-4 text-slate-400">Loading assignment access…</div>;
 if(!allowed)return <div className="p-4">Administrator access required.</div>;
 const unavailable=directory.isError||platoonQuery.isError||directory.data?.load_errors?.length||directory.data?.meta?.degraded_sources?.some(source=>['users','company employees','divisions'].includes(source));
 const supervisor=selected?previewAutomaticSupervisor({...selected,...state},operational.map(u=>u.id===selected.id?{...u,...state}:u)):null;
 const hasChanges=selected&&JSON.stringify(state)!==JSON.stringify(assignmentDraft(selected));
 return <section className="space-y-4 text-slate-100">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-lg font-bold"><Network size={20}/> Regional &amp; platoon assignments</h2><p className="text-sm text-slate-400">Select an officer to change their organizational posting and reporting chain.</p></div><Link className={button} to={personnelViewUrl('organization')}>Manage regions &amp; platoons <ChevronRight size={15}/></Link></div>
  {unavailable&&<div role="alert" className="rounded-md border border-amber-700 bg-amber-950/30 p-3 text-sm text-amber-200">Assignment data is incomplete. Changes are disabled until it reloads. <button className="underline" onClick={()=>{directory.refetch();platoonQuery.refetch();}}>Retry</button></div>}
  <div className="grid gap-2 sm:grid-cols-3"><div className="rounded-lg border border-slate-700 bg-slate-900 p-3"><span className="text-xs text-slate-400">Active personnel</span><div className="text-xl font-bold">{directory.isLoading?'—':operational.length}</div></div><div className="rounded-lg border border-slate-700 bg-slate-900 p-3"><span className="text-xs text-slate-400">Regions</span><div className="text-xl font-bold">{directory.isLoading?'—':regions.length}</div></div><div className="rounded-lg border border-slate-700 bg-slate-900 p-3"><span className="text-xs text-slate-400">Unassigned region</span><div className="text-xl font-bold">{directory.isLoading?'—':operational.filter(u=>!u.division&&!isCompanyCommand(u.rank)).length}</div></div></div>
  <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
    <div className="min-w-0 rounded-lg border border-slate-700 bg-slate-900">
      <div className="space-y-2 border-b border-slate-700 p-3"><label className="flex items-center gap-2"><Search size={18}/><input className={field} placeholder="Search name, unit or badge" value={search} onChange={e=>setSearch(e.target.value)}/></label><div className="grid gap-2 sm:grid-cols-2"><select aria-label="Filter region" className={field} value={region} onChange={e=>{setRegion(e.target.value);setPlatoon('');}}><option value="">All regions</option>{regions.map(v=><option key={v}>{v}</option>)}</select><select aria-label="Filter platoon" className={field} value={platoon} onChange={e=>setPlatoon(e.target.value)}><option value="">All platoons</option>{[...new Set([...(region?regionalPlatoons(platoons,region):platoons.map(p=>p.name)),...operational.filter(u=>!region||u.division===region).map(u=>u.platoon)].filter(Boolean))].sort().map(v=><option key={v}>{v}</option>)}</select></div>{region&&platoon&&platoon!=='Command'&&<button className={button} disabled={syncing||!!unavailable} onClick={repair}><RefreshCw size={15}/>{syncing?'Repairing…':'Repair reporting links'}</button>}</div>
      <div className="max-h-[540px] overflow-y-auto divide-y divide-slate-700/70">{directory.isLoading?<p className="p-4 text-sm text-slate-400">Loading personnel…</p>:filtered.length?filtered.map(u=><button key={u.id} type="button" onClick={()=>{setId(u.id);setDraft(null);}} className={'flex w-full items-center gap-3 p-3 text-left hover:bg-slate-800 '+(id===u.id?'bg-slate-800 ring-1 ring-inset ring-blue-400':'')}><span className="rounded-md bg-slate-800 px-2 py-1 text-xs font-semibold text-blue-200">{u.unit_number||'—'}</span><span className="min-w-0 flex-1"><strong className="block break-words text-sm">{displayName(u)}</strong><span className="block text-xs text-slate-400">{[u.division,u.subdivision,u.platoon].filter(Boolean).join(' · ')||'Unassigned'}</span></span><ChevronRight size={16}/></button>):<p className="p-4 text-sm text-slate-400">No matching personnel.</p>}</div>
    </div>
    <div className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-4">{selected?<div className="space-y-4"><div><div className="text-xs font-semibold uppercase tracking-wide text-blue-300">Edit assignment</div><h3 className="mt-1 text-lg font-bold">{displayName(selected)}</h3><p className="text-sm text-slate-400">Unit {selected.unit_number||'—'} · Badge {selected.badge_number||'—'}</p></div>
      <OrgAssignmentFields divisions={divisions} value={state} includeSubstation={canAssignSubstation(selected.rank)} disabled={save.isPending||!!unavailable} onChange={next=>setDraft(changeRegionalAssignment(selected,state,next))}/>
      {command?<div className="rounded-md border border-amber-800 bg-amber-950/20 p-3 text-sm text-amber-200"><Shield size={16} className="mr-2 inline"/>Company Command — no platoon assignment.</div>:<label className="block space-y-1 text-sm"><span>Platoon</span><select className={field} value={state.platoon} disabled={!state.division||save.isPending||!!unavailable} onChange={e=>setDraft({...state,platoon:e.target.value})}><option value="">Not assigned</option>{options.map(v=><option key={v} value={v}>{v.startsWith('Platoon ')?v:'Platoon '+v}</option>)}</select></label>}
      <div className="rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm"><div className="text-xs text-slate-400">Current reporting officer</div><strong>{reportingLabel(selected,operational,displayName)}</strong><div className="mt-3 text-xs text-blue-300">Projected reporting officer</div><strong>{supervisor?displayName(supervisor):'No eligible higher-ranked officer'}</strong></div>
      <div className="flex flex-wrap gap-2"><button className="inline-flex items-center gap-2 rounded-md bg-blue-200 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-40" disabled={!hasChanges||save.isPending||!!unavailable||platoonQuery.isLoading} onClick={()=>save.mutate({user:selected,assignment:state})}><Save size={16}/>{save.isPending?'Saving…':'Save assignment'}</button><button className={button} disabled={!hasChanges||save.isPending} onClick={()=>setDraft(null)}>Reset</button></div>
    </div>:<div className="flex min-h-48 flex-col items-center justify-center gap-2 text-center text-slate-400"><Network size={26}/><strong>Select a person from the roster</strong><span className="text-sm">Region, division, substation and platoon are edited here.</span></div>}</div>
  </div>
 </section>;
}
