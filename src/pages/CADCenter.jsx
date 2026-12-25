import {UnreadBadge,useWorkspaceUnread,CAD_NOTICE_PAGES} from '@/lib/workspaceUnread';
import {isDispatchDuty} from '@/lib/dispatchDuty';
import DispatchDutyManager from '@/components/dispatch/DispatchDutyManager';
import {useCadFitScale} from '@/hooks/useCadFitScale';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import useRecentPropertyIncidents from '@/hooks/useRecentPropertyIncidents';
import { CadHeaderTarget } from '@/components/dispatch/cad/CadHeaderActions';
import CadFloatingWindows from '@/components/dispatch/cad/CadFloatingWindows';
import {updateCadWindows} from '@/lib/cadWindowModel';
import CadMyStatus from '@/components/dispatch/cad/CadMyStatus';
import usePropertyAssignmentCalls from '@/hooks/usePropertyAssignmentCalls';
import { withoutClosedPropertyCalls } from '@/lib/cadWorkspaceModel';
import {useAuth} from '@/lib/AuthContext';
import {canAccessDispatchCenter,canAccessCadAdminPages} from '@/lib/dispatchPermissions';
import {hasCadAccess,allowedCenters} from '@/lib/workspaceAccess';
import useCadMonitorSelection from '@/hooks/useCadMonitorSelection';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, ClipboardList, History, LayoutDashboard, Map, RadioTower, Search, Shield, Users } from 'lucide-react';
import { CadClock } from '@/components/dispatch/CadTerminal';
import '@/components/dispatch/cad-center-terminal.css';
import '@/components/dispatch/cad/cad-workspace-layout.css';
import '@/components/dispatch/cad/cad-operations.css';
import '@/components/dispatch/cad/cad-command-deck.css';
import '@/components/dispatch/cad/cad-workstation-fit.css';
import { Navigate,useLocation, useNavigate } from 'react-router-dom';
import { DashboardDataProvider, useDashboardData, useOptionalDashboardData } from '@/lib/DashboardDataContext';
import useCadRoster,{CadRosterProvider} from '@/hooks/useCadRoster';
import { isOperationalOfficer } from '@/lib/directoryUtils';
import CadStatusBar from '@/components/dispatch/cad/CadStatusBar';
import CadIncidentMonitor from '@/components/dispatch/cad/CadIncidentMonitor';
import { cadScaleValue, readCadDisplaySettings, writeCadDisplaySettings } from '@/lib/cadDisplaySettings';
import { createPageUrl } from '@/utils';
import CommandDashboard from './CommandDashboard';

const OVERVIEW = { id: 'overview', section: 'live', icon: LayoutDashboard, short: 'Operations', label: 'Operations' };
const CadOperations = lazy(() => import('@/components/dispatch/cad/CadOperations'));
const CadCommandPalette=lazy(()=>import('@/components/dispatch/cad/CadCommandPalette'));
const CadResourceBoard=lazy(()=>import('@/components/dispatch/cad/CadResourceBoard'));
const CadResponseAnalytics=lazy(()=>import('@/components/dispatch/cad/CadResponseAnalytics'));
const DispatchWindow=lazy(()=>import('./DispatchCenter'));
const Navigation=lazy(()=>import('./Navigation'));
const BOLOAlerts=lazy(()=>import('./BOLOAlerts'));
const CallHistory=lazy(()=>import('./CallHistory'));
const OfficerDispatchQueue=lazy(()=>import('./OfficerDispatchQueue'));

const TOOLS = {
  live: [
    { id: 'command', icon: RadioTower, short: 'Command', label: 'Command Board', component: CommandDashboard },
    { id: 'officerqueue', icon: ClipboardList, short: 'Field MDT', label: 'Officer Queue', component: OfficerDispatchQueue },
    { id: 'map', icon: Map, short: 'Navigation', label: 'Navigation', component: Navigation },
    { id: 'units', icon: Users, short: 'Units', label: 'Unit Board', component: CadResourceBoard },
  ],
  alerts: [{ id: 'bolo', icon: AlertTriangle, short: 'BOLO', label: 'BOLO / Alerts', component: BOLOAlerts }],
  history: [
    { id: 'history', icon: History, short: 'Records', label: 'Call History', component: CallHistory },

  ],
  analysis: [{ id: 'response', icon: Activity, short: 'Analytics', label: 'Response Analytics' }],
};

// Deep-link keys are cleared whenever a workstation is chosen, so a stale
// filter or selected incident never follows the dispatcher to another screen.
const TRANSIENT_PARAMS = ['new', 'open', 'call_id', 'call_number', 'callId', 'lat', 'lng', 'cad_focus', 'cad_unit', 'cad_status'];

function CadToolLoading({label}){return <div role="status" className="cc-empty" style={{padding:20}}>Opening {label}… Live CAD continues updating.</div>;}

function CadShell({ embedded = false }) {
  const {user}=useAuth();
  const dispatchAllowed=canAccessDispatchCenter(user);
  const {ids:monitoredIds,toggle:togglePin}=useCadMonitorSelection(user?.id||user?.email);
  const adminAllowed=canAccessCadAdminPages(user);
  const permittedTools=useMemo(()=>Object.fromEntries(Object.entries(TOOLS).map(([group,items])=>[group,items.filter(item=>(!['history','response'].includes(item.id)||adminAllowed))]).filter(([,items])=>items.length)),[adminAllowed]);
  const location = useLocation();
  const navigate = useNavigate();
  const hostRef = useRef(null);
  const { calls: liveCalls, loading, rateLimited, manualRefresh } = useDashboardData();
  const { rows, loading: rosterLoading, error: rosterError, directoryError, lastVerifiedAt, refresh: refreshRoster } = useCadRoster();
  const [windows,setWindows]=useState([]);
  const orderRef=useRef(0);
  const requestRef=useRef(0);
  const dispatchDraft=useRef(false);
  const reportDispatchDraft=useCallback(value=>{dispatchDraft.current=value},[]);
  const openWindow=useCallback((id,request)=>{
    const order=++orderRef.current;
    const nextRequest=request?{...request,id:++requestRef.current}:undefined;
    setWindows(previous=>{
      const current=previous.find(entry=>entry.id===id);
      return current?updateCadWindows(previous,id,{minimized:false,order,...(nextRequest?{request:nextRequest}:{})}):[...previous,{id,order,minimized:false,maximized:false,request:nextRequest}];
    });
  },[]);
  const closeWindow=useCallback(id=>{
    if(id==='dispatch'&&dispatchDraft.current&&!window.confirm('Close dispatch and discard the unsaved incident draft?'))return;
    setWindows(previous=>previous.filter(entry=>entry.id!==id));
  },[]);
  const minimizeWindow=useCallback(id=>setWindows(previous=>updateCadWindows(previous,id,{minimized:true})),[]);
  const maximizeWindow=useCallback(id=>setWindows(previous=>previous.map(entry=>entry.id===id?{...entry,maximized:!entry.maximized}:entry)),[]);
  const permittedWindows=windows.filter(entry=>entry.id!=='dispatch'||dispatchAllowed);
  const activeWindow=permittedWindows.filter(entry=>!entry.minimized).reduce((top,entry)=>!top||entry.order>top.order?entry:top,null)?.id;
  const raiseWindow=useCallback(id=>{
    const order=++orderRef.current;
    setWindows(previous=>{
      const current=previous.find(entry=>entry.id===id);
      if(!current)return previous;
      if(!current.minimized&&previous.every(entry=>entry.minimized||entry.order<=current.order))return previous;
      return updateCadWindows(previous,id,{minimized:false,order});
    });
  },[]);
  useEffect(()=>{if(!dispatchAllowed){dispatchDraft.current=false;setWindows(previous=>previous.filter(entry=>entry.id!=='dispatch'))}},[dispatchAllowed]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [universalHeader, setUniversalHeader] = useState(null);
  useLayoutEffect(() => {
    setUniversalHeader(document.getElementById('pathfinder-cad-header-slot'));
  }, []);
  const [display, setDisplay] = useState(() => readCadDisplaySettings(user?.id));
  const monitorOpen=display.monitor;

  const units = useMemo(() => rows.filter(u=>isOperationalOfficer(u)&&!isDispatchDuty(u)), [rows]);
  const params = new URLSearchParams(location.search);
  const detached = params.get('detached') === '1';
  const rawSection=params.get(embedded ? 'cad_section' : 'section') || 'live';
  const section=rawSection==='resources'?'live':rawSection;
  const toolKey = embedded ? 'cad_tool' : 'tool';
  const tools = permittedTools[section] || permittedTools.live;
  const rawTool=params.get(toolKey);
  const requestedTool=['resources','statusboard','units'].includes(rawTool)||rawSection==='resources'&&!rawTool?'units':rawTool;
  const defaultOverview = rawSection === 'live' && !rawTool && !TRANSIENT_PARAMS.some(key => params.has(key));
  const active = defaultOverview || requestedTool === OVERVIEW.id
    ? OVERVIEW
    : tools.find(tool => tool.id === requestedTool) || tools[0];
  const Component = active.component;
  const {visit:visitTool}=useWorkspaceUnread();
  useEffect(()=>{visitTool(CAD_NOTICE_PAGES[active.id]);},[active.id,user?.id]);
  const propertyLog = useRecentPropertyIncidents(user?.id, active.id === 'overview');
  const calls = useMemo(() => withoutClosedPropertyCalls(liveCalls, propertyLog.rows), [liveCalls, propertyLog.rows]);
  const {ids:propertyIds}=usePropertyAssignmentCalls(calls);
  const tenantId = user?.tenant_id;
  const { data: branding } = useQuery({
    queryKey: ['cadTenantBranding', tenantId],
    enabled: Boolean(tenantId),
    queryFn: async () => (await base44.entities.TenantBranding.filter({ tenant_id: tenantId }, '-updated_date', 1))?.[0],
    staleTime: 30 * 60 * 1000,
    retry: false,
  });
  const scale = useCadFitScale(display.scale,user?.id);
  const [viewportHeight,setViewportHeight]=useState(null);
  const [viewportWidth,setViewportWidth]=useState(null);
  const shellStyle={'--cad-scale':scale,zoom:scale,width:'var(--cad-measured-width,100%)',maxWidth:'var(--cad-measured-width,100%)','--cad-measured-width':viewportWidth?viewportWidth/scale+'px':undefined,'--cad-scaled-height':viewportHeight?viewportHeight/scale+'px':undefined};

  const select = (nextSection, tool, extra = {}) => {
    if(tool==='dispatch')return;
    if(tool==='map'&&!Object.keys(extra).length){openMapWindow();return;}
    if(['history','response'].includes(tool)&&!adminAllowed)return;
    const next = new URLSearchParams(location.search);
    next.set(embedded ? 'cad_section' : 'section', nextSection);
    next.set(toolKey, ['resources','statusboard'].includes(tool)?'units':tool);
    TRANSIENT_PARAMS.forEach(key => next.delete(key));
    Object.entries(extra).forEach(([key, value]) => {
      if (value != null && value !== '') next.set(key, String(value));
    });
    navigate({ pathname: location.pathname, search: '?' + next.toString() }, { replace: true });
  };

  const openCall = call => {
    if (call?.id) select('live', 'command', { call_id: call.id });
  };

  const openDispatch = (call=null,create=false) => {
    if(!dispatchAllowed)return;
    visitTool('DispatchCenter');
    openWindow('dispatch',call?.id?{callId:String(call.id)}:create?{newIncident:true}:undefined);
  };

  const refreshAll = useCallback(() => {
    manualRefresh();
    refreshRoster(true);
  }, [manualRefresh, refreshRoster]);

  const updateDisplay = useCallback(next => {
    setDisplay(previous=>writeCadDisplaySettings(typeof next==='function'?next(previous):next,user?.id));
  }, [user?.id]);

  useEffect(()=>{const sync=()=>setDisplay(readCadDisplaySettings(user?.id));sync();window.addEventListener('storage',sync);window.addEventListener('bps-cad-display-changed',sync);return()=>{window.removeEventListener('storage',sync);window.removeEventListener('bps-cad-display-changed',sync);};},[user?.id]);
  const toggleMonitor = () => {
    updateDisplay(previous=>({...previous,monitor:!previous.monitor}));
  };

  // Both live workstations open within the application; legacy URL deep links
  // still resolve to their full pages when opened directly.
  const openMapWindow = () => {if(active.id==='map')select('live','overview');visitTool('Navigation');openWindow('map');};

  // CommandCentral keyboard model: Ctrl/Cmd + K opens quick find from any
  // screen, Alt + 1-6 jumps between live workstations and Alt + R refreshes.
  useEffect(() => {
    const onKeyDown = event => {
      if(event.target?.closest?.('[data-cad-window]'))return;
      const key = String(event.key || '');
      if ((event.metaKey || event.ctrlKey) && key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(open => !open);
        return;
      }
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const index = Number(key);
      if (Number.isInteger(index) && index >= 1 && index <= permittedTools.live.length) {
        const tool = permittedTools.live[index - 1];
        if (tool) {
          event.preventDefault();
          select('live', tool.id);
        }
        return;
      }
      if (key.toLowerCase() === 'r') {
        event.preventDefault();
        refreshAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [location.search, refreshAll, permittedTools]);

  useEffect(() => {
    if (!hostRef.current) return;
    const host = hostRef.current;
    const measure = () => {
      const viewport = host.closest('main[data-page]');
      const parent=host.parentElement;
      if(parent){const rect=parent.getBoundingClientRect(),css=getComputedStyle(parent);const width=Math.floor(Math.min(parent.clientWidth,window.innerWidth-Math.max(0,rect.left))-parseFloat(css.paddingLeft||'0')-parseFloat(css.paddingRight||'0'));if(width>0)setViewportWidth(old=>old===width?old:width);}
      const bottom = Math.min(window.innerHeight, window.visualViewport?.height||window.innerHeight, viewport?.getBoundingClientRect().bottom || window.innerHeight);
      const height = Math.max(0, Math.floor(bottom - Math.max(0, host.getBoundingClientRect().top, viewport?.getBoundingClientRect().top || 0) - 2));
      if (height > 0) setViewportHeight(previous=>previous===height?previous:height);
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    if (host.parentElement) observer?.observe(host.parentElement);
    const slot=document.getElementById('pathfinder-cad-header-slot');
    if(slot)observer?.observe(slot);
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, [active.id,scale]);

  const workstations = useMemo(
    () => Object.entries(permittedTools).flatMap(([group, items]) => items.map(item => ({ ...item, section: group }))),
    [permittedTools],
  );

  const commands = useMemo(() => [
    {
      id: 'cmd-refresh',
      label: 'Refresh CAD feed and unit roster',
      detail: 'Reload live calls, units and connection health',
      run: refreshAll,
    },
    {
      id: 'cmd-monitor',
      label: monitorOpen ? 'Hide incident monitor' : 'Show incident monitor',
      detail: 'Show or hide your manually selected incidents',
      run: toggleMonitor,
    },
    {
      id: 'cmd-detach',
      label: 'Open live map window',
      detail: 'Open or restore the in-app navigation window',
      run: openMapWindow,
    },
    {
      id: 'cmd-analytics',
      label: 'Response analytics',
      detail: 'Dispatch, acknowledgement, arrival and clearance times',
      run: () => select('analysis', 'response'),
    },
  ].filter(command=>(command.id!=='cmd-analytics'||adminAllowed)), [monitorOpen, display, refreshAll, location.search,active.id,adminAllowed]);

  // The telemetry strip deep-links into the workstation that owns each counter:
  // incident counts open the command board pre-filtered, resource counts open the
  // unit board on the matching status.
  const openStatusTarget = target => {
    if (!target?.tool) return;
    const extra = target.params || {};
    select('live', target.tool, extra);
  };

  if(requestedTool==='dispatch'&&dispatchAllowed){const next=new URLSearchParams();for(const key of ['call_id','call_number','new','open'])if(params.has(key))next.set(key,params.get(key));return <Navigate replace to={createPageUrl('DispatchCenter')+(next.size?'?'+next.toString():'')}/>;}
  if (detached) {
    return <section ref={hostRef} className="cad-console-shell cad-terminal-shell cad-shell-detached" data-high-zoom={scale>1.24} style={shellStyle}>
      <div className="cad-terminal-systembar">
        <span className="cad-terminal-id"><Shield size={16} /><b>PATHFINDER CAD</b><span> / </span><span>Detached live map</span></span>
        <div className="cad-top-display"><CadClock /></div>
      </div>
      <div className="cad-active-screen cad-terminal-screen cad-screen-map">
        <Suspense fallback={<CadToolLoading label="Live Map"/>}><Navigation embedded /></Suspense>
      </div>
    </section>;
  }

  const toolbar = <div className="cad-workstation-toolbar cad-unified-controls pf-cad-console-controls">
      <div className="cad-shell-identity">
        {branding?.logo_url && <img src={branding.logo_url} alt="" width="28" height="28" />}
        <span><b>{branding?.app_name || 'Pathfinder'}</b><small>Black Point · CAD</small></span>
      </div>
      <nav className="cad-terminal-nav" aria-label="CAD workstations">
      <button type="button" className="cad-operations-center-button" aria-pressed={active.id === OVERVIEW.id}
        aria-label="Operations Center" title="Operations Center" onClick={() => select('live', OVERVIEW.id)}>
        <LayoutDashboard size={14} aria-hidden="true" /><span className="cad-control-tab-label">Operations Center</span><span className="cad-control-tab-short" aria-hidden="true">Ops Center</span>
      </button>

        {workstations.map(item => {
          const Icon = item.icon;
          const shortcut = permittedTools.live.findIndex(tool => tool.id === item.id) + 1;
          return <button
            type="button"
            key={item.id}
            aria-current={active.id === item.id ? 'page' : undefined}
            aria-label={item.label}
            aria-keyshortcuts={shortcut ? 'Alt+' + shortcut : undefined}
            onClick={() => select(item.section, item.id)}
            title={shortcut ? item.label + ' (Alt+' + shortcut + ')' : item.label}
          >
            <Icon size={16} aria-hidden="true" />
            <span className="cad-control-tab-label">{item.label}</span><UnreadBadge page={CAD_NOTICE_PAGES[item.id]}/>
            <span className="cad-control-tab-short" aria-hidden="true">{item.id === 'officerqueue' ? 'Queue' : item.short}</span>
          </button>;
        })}
        {dispatchAllowed&&<button type="button" className="cad-dispatch-launch" onClick={()=>openDispatch()} title="Open dispatch workstation"><RadioTower size={15}/><span>Dispatch</span><UnreadBadge page="DispatchCenter"/></button>}
      </nav>
      <div className="cad-workstation-tools">
        {rateLimited && <span role="status" className="cad-inline-feed-warning">Feed delayed</span>}
        <button type="button" aria-label="Incident monitor" aria-pressed={monitorOpen} onClick={toggleMonitor} title="Incident monitor">
          <RadioTower size={16} aria-hidden="true" /><span>Monitor</span>
        </button>
        <button type="button" aria-label="Quick find" aria-keyshortcuts="Control+k Meta+k" onClick={() => setPaletteOpen(true)} title="Quick find (Ctrl or Cmd + K)">
          <Search size={16} aria-hidden="true" /><span>Find</span>
        </button>
      </div>
      {(dispatchAllowed||allowedCenters(user).some(center=>['officer','supervisor'].includes(center)))&&<CadMyStatus key={user?.id} user={user} />}

    </div>;

  return <section ref={hostRef} className={'cad-console-shell cad-terminal-shell cad-shell-' + active.id+(active.id==='command'?' cad-command-v2':'')} data-workstation={active.id} data-cad-shell="operations" data-high-zoom={scale>1.24} style={shellStyle}>
    {/* The analytics workstation carries its own compact live strip and
        collapsible monitored drawer, so the shell rows are not repeated there. */}
    {monitorOpen && monitoredIds.length > 0 && active.id !== 'response' && <CadIncidentMonitor calls={calls} loading={loading} onOpen={openCall} onCollapse={toggleMonitor} selectedIds={monitoredIds} onTogglePin={togglePin} propertyIds={propertyIds} />}
    {universalHeader ? createPortal(toolbar, universalHeader) : toolbar}
    {!['overview','command','units','response'].includes(active.id)&&<CadStatusBar
      calls={calls}
      propertyIds={propertyIds}
      rosterLoading={rosterLoading}
      lastRosterVerifiedAt={lastVerifiedAt}
      units={units}
      rosterError={rosterError}
      onOpen={openStatusTarget}
    />}
    <div className={'cad-active-screen cad-terminal-screen cad-screen-' + active.id} role="region" aria-label={active.label}>
      <CadHeaderTarget.Provider value={null}>
      {active.id==='units'&&<DispatchDutyManager user={user} onChange={()=>refreshRoster(true)}/>}
      <Suspense fallback={<CadToolLoading label={active.label}/>}>{active.id === 'overview' ? <CadOperations calls={calls} units={units} propertyIds={propertyIds}
          loading={loading} propertyLog={propertyLog} rosterLoading={rosterLoading} rosterError={rosterError||directoryError} lastRosterVerifiedAt={lastVerifiedAt} rateLimited={rateLimited}
          dispatchAllowed={dispatchAllowed} onRefresh={()=>{refreshAll();propertyLog.refresh?.()}} onNewIncident={()=>openDispatch(null,true)} onDispatchCall={call=>openDispatch(call)} onDispatch={()=>openDispatch()}
          onOpenCall={openCall} onOpenUnit={unit => select('live', 'units', { cad_unit: unit.unit_number || unit.email })}
          onMap={openMapWindow} />
          : active.id === 'units' ? <CadResourceBoard key={(params.get('cad_status')||'All')+'|'+(params.get('cad_unit')||'')} calls={calls} units={units} loading={loading} rosterLoading={rosterLoading} rosterError={rosterError || directoryError} onRefresh={()=>refreshRoster(true)} initialStatus={params.get('cad_status')||'All'} initialUnitSearch={params.get('cad_unit')||''} onOpenCall={openCall} />
          : active.id === 'response'
          ? <CadResponseAnalytics />
          : active.id==='command' ? <CommandDashboard embedded/> : Component ? <Component embedded /> : null}</Suspense>
      </CadHeaderTarget.Provider>
    </div>
    <CadFloatingWindows windows={permittedWindows} active={activeWindow} onRaise={raiseWindow} onClose={closeWindow} onMinimize={minimizeWindow} onMaximize={maximizeWindow}
      renderWindow={(entry,isActive)=><CadHeaderTarget.Provider value={null}>
        <Suspense fallback={<CadToolLoading label={entry.id==='map'?'Navigation':'Dispatch'}/>}>
          {entry.id==='map'?<Navigation embedded onWindowBack={()=>closeWindow('map')} onWindowMaximize={()=>maximizeWindow('map')} windowMaximized={entry.maximized}/>:dispatchAllowed?<DispatchWindow embedded windowRequest={entry.request} activeWindow={isActive} onDraftState={reportDispatchDraft} inAppWindow/>:null}
        </Suspense>
      </CadHeaderTarget.Provider>}/>
    {paletteOpen&&<Suspense fallback={<CadToolLoading label="Quick find"/>}><CadCommandPalette
      open={paletteOpen}
      onClose={() => setPaletteOpen(false)}
      calls={calls}
      units={units}
      workstations={workstations}
      commands={commands}
      onSelectCall={openCall}
      onSelectUnit={unit => select('live', 'units', { cad_unit: unit.unit_number || unit.email || '' })}
      onSelectWorkstation={tool => select(tool.section, tool.id)}
    /></Suspense>}
  </section>;
}

export default function CADCenter({ embedded = false }) {
  // One live CAD queue owns the shell. Nested workstations reuse it instead of
  // mounting their own provider.
  const {user}=useAuth();
  const existing = useOptionalDashboardData();
  if(!hasCadAccess(user))return <section className="p-6 text-slate-200" role="alert">CAD access is not assigned to this account.</section>;
  if (existing) return <CadRosterProvider><CadShell embedded={embedded} /></CadRosterProvider>;
  return <DashboardDataProvider loadRoster={false}><CadRosterProvider><CadShell embedded={embedded} /></CadRosterProvider></DashboardDataProvider>;
}
