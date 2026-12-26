import { useAvailabilityClock } from '@/hooks/useAvailabilityClock';
import { isOutOfOffice } from '@/utils/outOfOffice';
import { comparePersonnel, normalizeRank } from '@/utils/rankPolicy';
import { withinPersonnelOversightScope, orgPathLabel } from '@/lib/orgStructure';
import PersonnelPrintRoster from '@/components/PersonnelPrintRoster';
import CommandRankTiers from '@/components/CommandRankTiers';
import { reportingLabel, reportingSupervisors, oversightLabel, assignmentLabel, actingCommandLabel } from '@/utils/commandReporting';
import { hasSupervisorAccess } from '@/lib/supervisorAccess';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Shield, Mail, Phone, Printer } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { isOperationalOfficer } from '@/lib/directoryUtils';
import { base44,clearBase44ReadCacheMatching } from '@/api/base44Client';
import { createPageUrl } from '@/utils';
import { useAuth } from '@/lib/AuthContext';

const FIELD_RANKS = new Set(['First Sergeant','Sergeant','Corporal','Senior officer','Officer','Unarmed Officer']);
const RANKS = ['Colonel','Lt Colonel','Major','Captain','Lieutenant','First Sergeant','Sergeant','Corporal','Senior officer','Officer','Unarmed Officer'];
const COMMAND_RANKS = new Set(['Colonel','Lt Colonel','Major']);
const rolesOf = user => new Set((user?.additional_roles || []).map(r=>String(r).toLowerCase()));
const displayName = user => `${user?.rank || 'Officer'} ${user?.last_name || user?.first_name || user?.email || ''}`.trim();
const isOperational = user => {
  const rank = normalizeRank(user?.rank);
  const roles = new Set([user?.role, ...(Array.isArray(user?.additional_roles) ? user.additional_roles : [])].map(value => String(value || '').trim().toLowerCase()));
  const active = Boolean(user?.email && !user?.termination_date && user?.disabled !== true
    && !['terminated','suspended'].includes(String(user?.employment_status || '').toLowerCase())
    && !['terminated','suspended','disabled','pending'].includes(String(user?.account_status || '').toLowerCase()));
  const companyCommandAccount = COMMAND_RANKS.has(rank) && active && !roles.has('client') && !roles.has('student') && !roles.has('pending');
  return (isOperationalOfficer(user) || companyCommandAccount) && RANKS.includes(rank);
};
const isColonelHiers = person => String(person?.id || '') === '6ae7d733d4b1a647cd3e6f38' || (
  String(person?.rank || '').toLowerCase() === 'colonel' &&
  String(person?.first_name || '').toLowerCase() === 'kavon' &&
  String(person?.last_name || '').toLowerCase() === 'hiers'
);
const contactEmail = person => {
  if (isColonelHiers(person)) {
    const blackPoint = [
      person?.outlook_email,
      person?.microsoft_email,
      ...(Array.isArray(person?.email_aliases) ? person.email_aliases : []),
    ].find(value => String(value || '').toLowerCase().endsWith('@blackpointkjc.com'));
    return String(blackPoint || 'khiers@blackpointkjc.com').toLowerCase();
  }
  return String(person?.work_email || person?.email || '').toLowerCase();
};
const composeUrl = person => `${createPageUrl('OutlookMail')}?compose=1&to=${encodeURIComponent(contactEmail(person))}`;

function PersonCard({ person, users, onOpen, onPhotoOpen, compact = false }) {
  const supervisorText = reportingLabel(person, users, displayName);
  return <button type="button" onClick={()=>onOpen?.(person)} className={`w-full rounded-xl border border-slate-700 bg-slate-950/95 text-left shadow-lg shadow-black/20 transition hover:border-blue-500/70 hover:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-500/50 ${compact ? 'max-w-[310px] p-3' : 'max-w-[360px] p-4'}`}>
    <div className="flex items-start gap-3">
      {person.profile_photo_url ? <img src={person.profile_photo_url} alt="Click to enlarge officer portrait" onClick={event=>{event.stopPropagation();onPhotoOpen?.(person);}} className={`${compact?'h-12 w-12':'h-14 w-14'} shrink-0 cursor-zoom-in rounded-full border border-slate-700 object-cover`}/> : <div className={`flex ${compact?'h-12 w-12':'h-14 w-14'} shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-xs font-black`}>{person.first_name?.[0]}{person.last_name?.[0]}</div>}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div className="min-w-0"><div className="break-words text-base font-black leading-5 text-white">{displayName(person)}</div>{isOutOfOffice(person) && <div className="mt-1 text-xs text-amber-300">Out of office · returns {new Date(person.out_of_office_return).toLocaleString()}</div>}<div className="mt-1 text-xs text-slate-400">Unit {person.unit_number || '—'} · {orgPathLabel(person) || 'Organization unassigned'}</div></div>
          <Badge className="shrink-0 bg-blue-950 text-blue-300">{assignmentLabel(person, users)}</Badge>{actingCommandLabel(person,users)&&<div className="mt-1 text-xs text-cyan-300">{actingCommandLabel(person,users)}</div>}
        </div>
      </div>
    </div>
    {person.rank==='Major' && <div className="mt-2 text-xs font-semibold text-amber-300">{oversightLabel(person)}</div>}
    <div className="mt-3 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-2"><div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Supervisor</div><div className="mt-1 text-xs font-semibold text-slate-200">{supervisorText}</div></div>
    {!compact && <div className="mt-2 grid min-w-0 gap-2 text-xs"><div className="min-w-0 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-2"><div className="text-[10px] font-bold uppercase text-slate-500">Email</div><div className="mt-1 whitespace-normal text-xs leading-5 text-slate-300" style={{overflowWrap:"anywhere"}}>{contactEmail(person) || '—'}</div></div><div className="rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-2"><div className="text-[10px] font-bold uppercase text-slate-500">Mobile</div><div className="mt-1 text-slate-300">{person.mobile_phone || '—'}</div></div></div>}
  </button>;
}

function OfficerDialog({ person, users, open, onOpenChange, onPhotoOpen }) {
  if(!person) return null;
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-xl overflow-y-auto border-slate-700 bg-slate-950 p-4 text-white sm:p-6"><DialogHeader><DialogTitle>Personnel Information</DialogTitle></DialogHeader><div className="space-y-4"><div className="flex items-center gap-4">{person.profile_photo_url?<button type="button" aria-label="Enlarge full officer photograph" onClick={()=>onPhotoOpen(person)}><img src={person.profile_photo_url} alt="" className="h-20 w-20 rounded-full object-cover"/></button>:<div className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-800 text-xl font-black">{person.first_name?.[0]}{person.last_name?.[0]}</div>}<div><div className="text-xl font-black">{displayName(person)}</div>{isOutOfOffice(person) && <div className="mt-1 text-xs text-amber-300">Out of office · returns {new Date(person.out_of_office_return).toLocaleString()}</div>}<div className="text-sm text-slate-400">Unit {person.unit_number||'—'} · {orgPathLabel(person) || 'Organization unassigned'}</div><Badge className="mt-2 bg-blue-950 text-blue-300">{assignmentLabel(person, users)}</Badge>{actingCommandLabel(person,users)&&<div className="mt-1 text-xs text-cyan-300">{actingCommandLabel(person,users)}</div>}{person.rank==='Major' && <div className="mt-2 text-sm text-amber-300">{oversightLabel(person)}</div>}</div></div><div className="grid gap-2 sm:grid-cols-2"><div className="rounded-lg border border-slate-800 bg-slate-900 p-3"><div className="text-[10px] font-bold uppercase text-slate-500">Email</div><div className="mt-1 break-all text-sm">{contactEmail(person)||'—'}</div></div><div className="rounded-lg border border-slate-800 bg-slate-900 p-3"><div className="text-[10px] font-bold uppercase text-slate-500">Mobile</div><div className="mt-1 text-sm">{person.mobile_phone||'—'}</div></div><div className="rounded-lg border border-slate-800 bg-slate-900 p-3"><div className="text-[10px] font-bold uppercase text-slate-500">Reports To</div><div className="mt-1 text-sm font-semibold">{reportingLabel(person, users, displayName)}</div></div></div><div className="flex flex-wrap gap-2">{contactEmail(person)&&<Link to={composeUrl(person)} className="inline-flex items-center rounded-md border border-slate-700 px-3 py-2 text-sm hover:bg-slate-900"><Mail className="mr-2 h-4 w-4"/>Email in Pathfinder</Link>}{person.mobile_phone&&<a href={`tel:${person.mobile_phone}`} className="inline-flex items-center rounded-md border border-slate-700 px-3 py-2 text-sm hover:bg-slate-900"><Phone className="mr-2 h-4 w-4"/>Call</a>}</div></div></DialogContent></Dialog>;
}

function OrgTreeNode({ person, branch, allUsers, onOpen }) {
  const children = branch.filter(user => reportingSupervisors(user, allUsers).some(parent => parent.id === person.id)).sort(comparePersonnel);
  return <div className="flex min-w-max flex-col items-center">
    <PersonCard person={person} users={allUsers} onOpen={onOpen}/>
    {children.length > 0 && <>
      <div className="h-7 w-px bg-slate-600"/>
      <div className="relative flex items-start justify-center gap-5 px-4">
        {children.length > 1 && <div className="absolute left-[calc(50%/var(--count))] right-[calc(50%/var(--count))] top-0 h-px bg-slate-600" style={{'--count':children.length}}/>}
        {children.map(child=><div key={child.id} className="flex flex-col items-center"><div className="h-7 w-px bg-slate-600"/><OrgTreeNode person={child} branch={branch} allUsers={allUsers} onOpen={onOpen}/></div>)}
      </div>
    </>}
  </div>;
}

function CommandTree({ users, allUsers, onOpen, onPhotoOpen }) {
  return <CommandRankTiers users={users} renderPerson={person=><PersonCard person={person} users={allUsers} onOpen={onOpen} onPhotoOpen={onPhotoOpen}/>}/>;
}

function AreaMember({ person, onOpen, onPhotoOpen }) {
  const label = [person.rank, person.last_name || person.first_name].filter(Boolean).join(' ');
  return <button type="button" onClick={() => onOpen(person)} className="flex w-full items-center gap-3 rounded-xl border border-slate-700/80 bg-[#091625] px-3 py-2.5 text-left text-slate-100 transition hover:border-cyan-500/70 hover:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-cyan-400">
    {person.profile_photo_url ? <img alt="Click to enlarge officer portrait" onClick={event=>{event.stopPropagation();onPhotoOpen?.(person);}} src={person.profile_photo_url} className="h-10 w-10 shrink-0 cursor-zoom-in rounded-full border border-slate-600 object-cover"/> : <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-black">{person.first_name?.[0]}{person.last_name?.[0]}</div>}
    <div className="min-w-0 flex-1"><div className="truncate text-sm font-bold">{label || person.full_name || 'Officer'}</div><div className="mt-0.5 text-xs text-slate-400">Unit {person.unit_number || '—'}</div><div className="mt-1 text-xs text-cyan-200">Mobile: {person.mobile_phone||'Not on file'}</div>{(person.assigned_site_name||person.assigned_location||person.subdivision||person.substation)&&<div className="mt-1 text-xs text-emerald-300">{[person.assigned_site_name||person.assigned_location,person.subdivision,person.substation].filter(Boolean).join(' · ')}</div>}</div>
    <span className="shrink-0 text-xs text-cyan-300">View</span>
  </button>;
}

// A focused, rank-sorted command board for one regional platoon at a time.
function FocusedRankFlow({ users, viewer, commands = [], platoonDefinitions = [], regionsDirectory = [], onOpen, onPhotoOpen }) {
  const roles = new Set([viewer?.role,...(viewer?.additional_roles||[])].map(value=>String(value||'').toLowerCase()));
  const companyAccess = roles.has('admin') || roles.has('full_access') || ['colonel','lt colonel','lieutenant colonel','lt col','major'].includes(String(viewer?.rank||'').toLowerCase().replace(/[.]/g,''));
  const [chosenPlatoon,setChosenPlatoon]=useState(()=>viewer?.oversight_platoon||viewer?.platoon||'');
  const [chosenRegion,setChosenRegion]=useState(()=>viewer?.division||'');
  const distinct=values=>[...new Set(values.filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b)));
  // Region-first navigator: a platoon is always chosen within its State,
  // not a company-wide A/B pair. Retain legacy assignments until migrated.
  const regionNames=distinct([...regionsDirectory.filter(r=>r.active!==false).map(r=>r.name),...users.map(p=>p.division),...platoonDefinitions.map(p=>p.region),...(!companyAccess&&viewer?.division?[viewer.division]:[])]);
  const region=companyAccess?(regionNames.includes(chosenRegion)?chosenRegion:regionNames[0]||''):viewer?.division||'';
  const platoons=distinct([...platoonDefinitions.filter(p=>String(p.region||'').toLowerCase()===String(region||'').toLowerCase() && p.active!==false).map(p=>p.name||p.platoon),...users.filter(person=>person.division===region && person.platoon && person.platoon!=='Command').map(person=>person.platoon)]);
  const fixedPlatoon=viewer?.oversight_platoon||viewer?.platoon||'';
  const platoon=companyAccess?(platoons.includes(chosenPlatoon)?chosenPlatoon:platoons[0]||''):fixedPlatoon;
  const platoonPeople=users.filter(person=>String(person.division||'').trim().toLowerCase()===String(region||'').trim().toLowerCase()&&String(person.platoon||'').trim().toLowerCase()===String(platoon||'').trim().toLowerCase());
  const commander=commands.find(entry=>entry.platoon===platoon&&entry.region===region)||null;
  // A continuous, single chain of command rather than rank-labeled blocks or station branches.
  const commandPhoto=commander?.profile_photo_url||'';
  const fieldPeople=platoonPeople.filter(person=>!COMMAND_RANKS.has(person.rank) && String(person.id)!==String(commander?.id)).sort(comparePersonnel);
  const rankGroups=RANKS.filter(rank=>!COMMAND_RANKS.has(rank)).map(rank=>({rank,people:fieldPeople.filter(person=>normalizeRank(person.rank)===rank)})).filter(group=>group.people.length);
  const unclassified=fieldPeople.filter(person=>!RANKS.includes(normalizeRank(person.rank)));
  if(unclassified.length)rankGroups.push({rank:'Other personnel',people:unclassified});
  const fieldControl='mt-1 h-10 w-full rounded-lg border border-slate-700 bg-[#071726] px-3 text-sm font-semibold text-white outline-none focus:border-cyan-500 disabled:cursor-not-allowed disabled:opacity-80';
  return <section className="overflow-hidden rounded-3xl border border-[#2a4459] bg-[#081625] shadow-2xl shadow-black/30">
    <div className="min-w-0 border-b border-slate-700/70 bg-gradient-to-r from-[#112d44] via-[#0c2237] to-[#081625] p-3.5 sm:p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-[10px] font-black uppercase tracking-[.18em] text-cyan-400">Operational command chart</div><h2 className="mt-1 text-lg font-black leading-tight text-white sm:text-xl">Regional Platoon & Field Assignments</h2></div><span className="rounded-lg border border-cyan-900/70 bg-cyan-950/30 px-3 py-1.5 text-xs font-bold text-cyan-200">{platoon ? (platoon.startsWith('Platoon ')?platoon:`Platoon ${platoon}`) : 'No platoon'}</span></div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <label className="min-w-0 text-xs font-bold text-slate-300">Region / State<select aria-label="Select region" className={fieldControl} disabled={!companyAccess} value={region} onChange={e=>{setChosenRegion(e.target.value);setChosenPlatoon('');}}>{!regionNames.length&&<option value="">No regions configured</option>}{regionNames.map(name=><option key={name} value={name}>{name}</option>)}</select></label>
        <label className="min-w-0 text-xs font-bold text-slate-300">Regional Platoon<select aria-label="Select regional platoon" className={fieldControl} disabled={!companyAccess} value={platoon} onChange={e=>{setChosenPlatoon(e.target.value);}}>{!platoons.length&&<option value="">No platoons in region</option>}{platoons.map(name=><option key={name} value={name}>{name.startsWith('Platoon ')?name:`Platoon ${name}`}</option>)}</select></label>

      </div>
    </div>
    <div className="mx-auto min-w-0 max-w-6xl p-3 sm:p-4 md:p-6">
      <div className="mx-auto max-w-2xl overflow-hidden rounded-2xl border border-amber-500/40 bg-gradient-to-b from-[#332714] to-[#101e2b] shadow-xl shadow-amber-950/20" data-platoon-command={platoon}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/25 px-4 py-3"><span className="flex items-center gap-2 text-[11px] font-black uppercase tracking-widest text-amber-200"><Shield className="h-4 w-4"/>Active Platoon Command</span><span className={`rounded-md border px-2 py-1 text-[10px] font-bold ${commander?.status==='active'?'border-emerald-600/50 bg-emerald-950/30 text-emerald-300':'border-amber-500/30 bg-amber-950/40 text-amber-200'}`}>{commander?.status==='active'?'ACTIVE':commander?.status==='acting'?'ACTING':'VACANT'}</span></div>
        {commander?.id ? <div className="p-4 sm:p-5">
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            {commandPhoto ? <button type="button" className="shrink-0 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-400" aria-label={`Enlarge photo of ${commander.name}`} onClick={()=>onPhotoOpen?.({...commander,profile_photo_url:commandPhoto})}><img src={commandPhoto} alt={`${commander.name} portrait`} className="h-28 w-28 cursor-zoom-in rounded-xl border-2 border-amber-600/50 bg-slate-800 object-cover"/></button> : <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-xl border border-amber-600/40 bg-slate-800 text-3xl font-black text-amber-200">{commander.first_name?.[0]||''}{commander.last_name?.[0]||''}</div>}
            <div className="min-w-0 flex-1 text-center sm:text-left"><h3 className="break-words text-xl font-black text-white">{commander.name}</h3><p className="mt-1 text-sm font-bold text-amber-300">{commander.status==='acting'?'Acting Platoon Commander':'Platoon Commander'}</p><div className="mt-3 flex flex-wrap justify-center gap-2 text-xs sm:justify-start"><span className="rounded-lg border border-slate-700 bg-slate-900/80 px-3 py-2">{commander.rank}</span><span className="rounded-lg border border-slate-700 bg-slate-900/80 px-3 py-2">Badge {commander.badge_number||'—'}</span><span className="rounded-lg border border-slate-700 bg-slate-900/80 px-3 py-2">Unit {commander.unit_number||'—'}</span></div></div>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2"><div className="rounded-lg border border-slate-700 bg-slate-950/70 p-3"><div className="text-[10px] font-bold uppercase text-slate-400">Work Email</div><div className="mt-1 break-all text-xs text-white">{commander.work_email||'Not provided'}</div></div><div className="rounded-lg border border-slate-700 bg-slate-950/70 p-3"><div className="text-[10px] font-bold uppercase text-slate-400">Phone</div><div className="mt-1 text-xs text-white">{commander.mobile_phone||'Not provided'}</div></div></div>
          {(commander.subdivision||commander.substation||commander.assigned_site_name)&&<p className="mt-3 text-xs text-slate-300">{[region,commander.subdivision,commander.substation,commander.assigned_site_name].filter(Boolean).join(' · ')}</p>}
          <div className="mt-3 flex flex-wrap gap-2">{commander.work_email&&<Link to={`${createPageUrl('OutlookMail')}?compose=1&to=${encodeURIComponent(commander.work_email)}`} className="rounded-lg border border-amber-700 px-3 py-2 text-xs font-bold text-amber-200 hover:bg-amber-950/40">Email Commander</Link>}</div>
        </div> : <div className="px-5 py-8 text-center"><p className="text-lg font-black text-white">No active Platoon Commander</p><p className="mt-2 text-xs text-slate-400">Assign personnel to this regional Platoon or review out-of-office status.</p></div>}
      </div>
      <div className="mx-auto h-8 w-px bg-amber-500/60"/>
      {!fieldPeople.length?<div className="mx-auto max-w-lg rounded-xl border border-dashed border-slate-700 p-7 text-center text-sm text-slate-400">This regional platoon is configured, but no officer assignments are currently recorded for it.</div>:
      <div className="mx-auto w-full max-w-4xl space-y-0" aria-label="Platoon chain of command">
        {rankGroups.map(({rank,people},index)=><div key={rank} className="flex flex-col items-center" data-platoon-rank={rank}>
          {index>0&&<div aria-hidden="true" className="h-6 w-px bg-cyan-700/70"/>}
          <div className="mb-3 flex w-full max-w-3xl items-center gap-3"><span className="h-px flex-1 bg-slate-700"/><h3 className="shrink-0 rounded-full border border-cyan-800/70 bg-cyan-950/50 px-4 py-1.5 text-[11px] font-black uppercase tracking-widest text-cyan-200">{rank} <span className="ml-1 text-slate-400">{people.length}</span></h3><span className="h-px flex-1 bg-slate-700"/></div>
          <div className="grid w-full min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2" aria-label={`${rank} personnel`}>
            {people.map(person=><AreaMember key={person.id} person={person} onOpen={onOpen} onPhotoOpen={onPhotoOpen}/>)}
          </div>
        </div>)}
      </div>}
    </div>
  </section>;
}

export default function RankStructure(){
  const [selectedPerson,setSelectedPerson]=useState(null);
  const [photoPerson,setPhotoPerson]=useState(null);
  const [companyExpanded,setCompanyExpanded]=useState(false);
  const [printRequested,setPrintRequested]=useState(false);
  const [lastGoodRoster,setLastGoodRoster]=useState(null);
  const { user } = useAuth();
  const isAdmin=user?.role==='admin'||(user?.additional_roles||[]).includes('full_access');
  const isCompanyCommand=isAdmin||['colonel','lt colonel','lieutenant colonel','lt col','major'].includes(String(user?.rank||'').toLowerCase().replace(/[.]/g,''));
  const {data:rosterData={officers:[],commands:[],platoons:[],regions:[]},isLoading:rosterLoading,isFetching:rosterFetching,error:rosterError,refetch:refetchRoster}=useQuery({
    queryKey:['rankStructureSnapshotV6',user?.id,user?.rank,user?.platoon,user?.division,user?.subdivision,user?.substation],
    queryFn:async()=>{
      const response=await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(new Error('The roster service is taking longer than expected. The last confirmed roster remains available; retry when connectivity recovers.')),35000);
        Promise.resolve(base44.functions.invoke('getSupervisorWorkspaceRecords',{kind:'personnel'}))
          .then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});
      });
      const data=response?.data||response||{};
      if(data.error||data.success!==true)throw new Error(data.error||'Rank Structure roster unavailable');
      return {officers:data.officers||[],commands:data.platoon_commands||[],platoons:(data.platoons||[]).map(p=>({...p,name:p.name||p.platoon})),regions:(data.regions||[]).map(item=>typeof item==='string'?({name:item,active:true}):item)};
    },enabled:!!user?.id,staleTime:15000,gcTime:30*60*1000,refetchInterval:90000,refetchIntervalInBackground:false,
    retry:1,retryDelay:2500,
    refetchOnWindowFocus:true,refetchOnMount:'always',
  });
  useEffect(()=>{
    if(!user?.id||!(rosterData?.officers?.length||rosterData?.platoons?.length))return;
    setLastGoodRoster(rosterData);
    try{sessionStorage.setItem('bps:rank-roster:'+user.id,JSON.stringify({at:Date.now(),data:rosterData}));}catch{}
  },[rosterData,user?.id]);
  useEffect(()=>{
    if(!user?.id||lastGoodRoster)return;
    try{const saved=JSON.parse(sessionStorage.getItem('bps:rank-roster:'+user.id)||'null');if(saved?.at>Date.now()-30*60*1000&&saved?.data?.officers?.length)setLastGoodRoster(saved.data);}catch{}
  },[user?.id]);
  const displayRoster=(rosterData?.platoons?.length||rosterData?.officers?.length)?rosterData:(lastGoodRoster||rosterData);
  const hasRoster=Boolean(displayRoster?.officers?.length||displayRoster?.platoons?.length);
  const structureData={platoons:displayRoster.platoons||[],regions:displayRoster.regions||[]};
  useEffect(()=>{
    if(!printRequested)return;
    const frame=requestAnimationFrame(()=>{window.print();});
    const reset=()=>setPrintRequested(false);
    window.addEventListener('afterprint',reset,{once:true});
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener('afterprint',reset);};
  },[printRequested]);
  const {data:photoDetail,isFetching:photoLoading}=useQuery({
    queryKey:['rankOfficerPhotoFull',photoPerson?.id],enabled:!!photoPerson?.id,
    queryFn:async()=>{
      const response=await base44.functions.invoke('getSupervisorWorkspaceRecords',{kind:'portrait',id:photoPerson.id});
      const payload=response?.data||response||{};
      if(payload.error||payload.success!==true)throw new Error(payload.error||'Unable to load original photo');
      return payload.photo_url||'';
    },staleTime:5*60*1000,retry:false,
  });
  const users=displayRoster.officers||[];
  const commands=displayRoster.commands||[];
  useEffect(()=>{const onPerson=()=>{clearBase44ReadCacheMatching('function:getSupervisorWorkspaceRecords:');refetchRoster();};window.addEventListener('bps:personnel-updated',onPerson);return()=>window.removeEventListener('bps:personnel-updated',onPerson);},[refetchRoster]);
  const roles=rolesOf(user);
  const allowed=hasSupervisorAccess(user)||roles.has('officer')||roles.has('cad_access');
  const availabilityTick=useAvailabilityClock();
  // An officer on approved leave is still assigned to their substation.
  // The command card uses availability, but assignment rosters must not
  // silently remove people merely because they're off duty or on leave.
  const active=useMemo(()=>users.filter(person=>isOperational(person) && (isCompanyCommand || !hasSupervisorAccess(user) || withinPersonnelOversightScope(user, person))).sort(comparePersonnel),[users,isAdmin,user?.id,user?.platoon,user?.oversight_platoon,user?.division,user?.subdivision,user?.substation,user?.rank,availabilityTick]);

  if(!allowed) return <div className="p-8 text-center"><Shield className="mx-auto mb-3 h-12 w-12 text-slate-500"/><h2 className="text-xl font-bold">Access Required</h2></div>;
  return <div className="min-h-screen min-w-0 overflow-x-hidden bg-slate-950 px-3 py-4 text-white sm:px-5 md:p-7"><div className="mx-auto max-w-7xl space-y-5">
    {rosterError && <div role="alert" className="rounded-xl border border-red-500/50 bg-red-950/30 p-4 text-sm text-red-100">Officer assignments could not load: {rosterError.message}. <button type="button" className="ml-2 underline font-bold" onClick={()=>refetchRoster()}>Retry roster</button></div>}
    {!rosterError && rosterLoading && !hasRoster && <div role="status" className="rounded-xl border border-cyan-800 bg-slate-900 p-4 text-sm text-cyan-200">Loading regional command roster…</div>}
    {!rosterLoading && !rosterError && !active.length && <div role="status" className="rounded-xl border border-amber-700 bg-amber-950/25 p-4 text-sm text-amber-100">No officers are currently visible in your authorized command scope. Review personnel assignments in Manage Officers.</div>}
    {rosterError && hasRoster && <p role="status" className="rounded-lg border border-amber-800 p-3 text-sm text-amber-200">Showing the last confirmed roster while the connection recovers. Assignments may have changed.</p>}
    {printRequested && <PersonnelPrintRoster users={active} contactEmail={contactEmail}/>}
    <div className="min-w-0 rounded-2xl border border-slate-800 bg-gradient-to-r from-slate-900 to-slate-950 p-3.5 sm:p-5"><div className="flex items-center gap-3"><div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3"><Shield className="h-7 w-7 text-amber-400"/></div><div><h1 className="text-lg font-black tracking-wide sm:text-2xl">RANK STRUCTURE & CHAIN OF COMMAND</h1><p className="text-sm text-slate-400">Company command and regional platoons are organized by rank, with each officer’s current assignment shown on their card.</p></div></div></div>

    {hasSupervisorAccess(user) && <div className="flex justify-end"><button type="button" onClick={()=>setPrintRequested(true)} className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-blue-500 bg-blue-700 px-4 py-3 text-center text-sm font-bold text-white hover:bg-blue-600 sm:w-auto sm:py-2"><Printer className="h-4 w-4"/>Print Personnel / Command Roster</button></div>}
    {hasRoster && isCompanyCommand && <section className="rounded-2xl border border-amber-700/50 bg-[#0e1829] p-4 sm:p-5">
      <button type="button" aria-expanded={companyExpanded} onClick={()=>setCompanyExpanded(value=>!value)} className="flex w-full items-center justify-between gap-3 text-left"><span className="flex items-center gap-2 text-lg font-black text-white"><Shield className="h-5 w-5 text-amber-300"/>Company Command</span><span className="text-xs font-semibold text-amber-200">{companyExpanded?'Minimize':'Expand'}</span></button>
      {companyExpanded&&<div className="mt-4"><p className="mb-3 text-xs text-slate-400">Colonel · Lieutenant Colonels · Majors — above regional Platoon leadership</p><CommandTree users={active.filter(person=>COMMAND_RANKS.has(person.rank))} allUsers={active} onOpen={setSelectedPerson} onPhotoOpen={setPhotoPerson}/></div>}
    </section>}
    {hasRoster && <FocusedRankFlow users={active} commands={commands} platoonDefinitions={structureData.platoons} regionsDirectory={structureData.regions} viewer={user} onOpen={setSelectedPerson} onPhotoOpen={setPhotoPerson}/>}
    <OfficerDialog person={selectedPerson} users={active} open={!!selectedPerson} onPhotoOpen={person=>setPhotoPerson(person)} onOpenChange={open=>{if(!open)setSelectedPerson(null)}}/>
    <Dialog open={!!photoPerson} onOpenChange={open=>{if(!open)setPhotoPerson(null)}}><DialogContent className="max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-4xl overflow-y-auto border-slate-700 bg-slate-950 p-3 text-white sm:p-6"><DialogHeader><DialogTitle>Full photo — {photoPerson ? displayName(photoPerson) : "Officer"}</DialogTitle></DialogHeader>{photoLoading&&<p className="text-xs text-cyan-300">Loading full-resolution photo…</p>}{(photoDetail||photoPerson?.profile_photo_url)&&<img src={photoDetail||photoPerson.profile_photo_url} alt="Full original officer photograph" className="max-h-[78vh] w-full object-contain" />}</DialogContent></Dialog>
  </div></div>;
}
