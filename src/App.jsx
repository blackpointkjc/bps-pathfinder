import { duplicateRouteUrl } from './lib/duplicateRoutes';
import { personnelAliasUrl } from './lib/personnelCenter';
import HelpMe from '@/pages/HelpMe';
import { allowedCenters, exclusiveIdentity, canAccessPage } from '@/lib/workspaceAccess';
import { legacyHrTimeDestination } from '@/lib/hrWorkspaceNavigation';
import {AIReviewGuard} from '@/components/AIRewriteField';
import {authEntry} from '@/lib/portalAuthFlow';
import SubmissionReceipt from '@/components/ia/SubmissionReceipt';
import { registerDiagnosticPages } from '@/utils/appDiagnostics';
import AppUpdateNotice from '@/components/AppUpdateNotice';
import PortalLogin from '@/components/PortalLogin';
import PublicProfessionalStandards from '@/pages/PublicProfessionalStandards';
import React, { Suspense, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import './App.css';
import { Toaster } from "@/components/ui/toaster";
import { toast } from "@/components/ui/use-toast";
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClientInstance } from '@/lib/query-client';
import { base44 } from '@/api/base44Client';
import VisualEditAgent from '@/lib/VisualEditAgent';
import NavigationTracker from '@/lib/NavigationTracker';
import { pagesConfig,prepareWorkspace } from './lib/lazyPages';
import { BrowserRouter as Router, Route, Routes, useLocation, Navigate } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import PageErrorBoundary from '@/components/PageErrorBoundary';
import BackgroundLocationTracker from '@/components/BackgroundLocationTracker';
import DataConnectionStatus from '@/components/DataConnectionStatus';
import OfflineIndicator from '@/components/OfflineIndicator';
import OfflineAutoSync from '@/components/OfflineAutoSync';
import PendingUserOnboarding from '@/components/PendingUserOnboarding';

const { Layout, mainPage } = pagesConfig;
// Supplemental routes remain available before the builder regenerates pages.config.
const Pages = pagesConfig.Pages;
registerDiagnosticPages(Pages);
const mainPageKey = mainPage ?? Object.keys(Pages)[0];
const MainPage = mainPageKey ? Pages[mainPageKey] : null;

// Refresh mounted personnel views when a photo changes, including updates from another tab.
if (typeof window !== 'undefined' && !window.__bpsPhotoQuerySyncInstalled) {
  window.addEventListener('bps-personnel-photo-updated', () => {
    queryClientInstance.invalidateQueries({ predicate: query =>
      /user|directory|officer|supervisor|chat|personnel|rank|cad|roster|employee|dispatch/i.test(JSON.stringify(query.queryKey || []))
    });
  });
  window.__bpsPhotoQuerySyncInstalled = true;
}

const DATA_SYNC_TERMS = {
  User: ['user', 'directory', 'officer', 'personnel', 'client', 'supervisor', 'training', 'currentuser', 'portal', 'rank', 'pto'],
  Division: ['division', 'directory', 'location', 'schedule', 'client', 'user'],
  Location: ['location', 'directory', 'site', 'schedule', 'client', 'geofence', 'dispatch'],
  OfficerRoster: ['officer', 'roster', 'directory', 'personnel'],
  ActiveOfficer: ['activeofficer', 'location', 'officer', 'personnel', 'status'],
  TimeEntry: ['timeentry', 'timeentries', 'activetime', 'recenttime', 'payroll', 'performance', 'client', 'supervisor', 'hr', 'workqueue'],
  Schedule: ['schedule', 'shift', 'openshift', 'availability', 'performance', 'supervisor', 'workqueue'],
  ShiftBid: ['bid', 'shift', 'schedule', 'openshift'],
  OfficerAvailability: ['availability', 'schedule', 'shift'],
  TimeOffRequest: ['pto', 'timeoff', 'leave', 'hr', 'currentuser'],
  PTOAdjustment: ['pto', 'leave', 'hr', 'currentuser'],
  PayrollPeriod: ['payroll'],
  Announcement: ['announcement'],
  AnnouncementReceipt: ['announcement'],
  DailyActivityReport: ['dailyactivity', 'dar', 'report', 'performance'],
  IncidentReport: ['incident', 'report', 'performance', 'client', 'supervisor'],
  MaintenanceReport: ['maintenance', 'report', 'client'],
  OpenDoorReport: ['opendoor', 'report'],
  ConfidentialReport: ['confidential', 'report'],
  TrespassingNotice: ['trespass', 'report', 'legal'],
  CriminalComplaint: ['criminalcomplaint', 'complaint', 'legal'],
  Summons: ['summons', 'legal'],
  QRScanEvent: ['qr', 'patrol', 'performance'],
  QRCheckpoint: ['qr', 'checkpoint'],
  TrainingAssignment: ['training', 'performance'],
  TrainingCompletion: ['training', 'performance', 'supervisor'],
  TrainingSubmission: ['training'],
  PerformanceReview: ['performance', 'review'],
  ClientFeedback: ['feedback', 'client', 'performance'],
  Commendation: ['commendation', 'performance'],
  Complaint: ['complaint', 'performance', 'supervisor'],
  WriteUpReport: ['writeup', 'write-up', 'performance', 'supervisor'],
  InspectionReport: ['inspection', 'performance', 'supervisor'],
  ShiftHandover: ['handover', 'shift', 'supervisor'],
  GeneralPostOrder: ['postorder', 'postorders'],
  PostOrder: ['postorder', 'postorders'],
  ReportTodo: ['reporttodo', 'myreport', 'dar', 'incident', 'legal'],
  JobDutyRule: ['jobduty', 'qr', 'patrol', 'postorder'],
  Equipment: ['equipment', 'user', 'officer'],
  AccessRequest: ['pendingaccess', 'user', 'portal'],
  DispatchCall: ['dispatch', 'call', 'report', 'cad'],
  CallHistory: ['callhistory', 'report', 'cad'],
  UnitStatusLog: ['unitstatus', 'report', 'cad'],
  SupervisorSiteCheck: ['supervisor', 'sitecheck', 'performance'],
};

const FUNCTION_SYNC_TERMS = {
  updateUser: DATA_SYNC_TERMS.User,
  managePromotions: [...DATA_SYNC_TERMS.User,'platoon','promotion','announcement'],
  applyScheduledPromotions: [...DATA_SYNC_TERMS.User,'platoon','promotion','announcement'],
  reconcilePlatoonReporting: [...DATA_SYNC_TERMS.User,'platoon','promotion'],
  manageCompanyPlatoons: ['platoon','rank','personnel','directory'],
  createPortalAccount: DATA_SYNC_TERMS.User,
  manageHRDivisions: DATA_SYNC_TERMS.Division,
  manageLocations: DATA_SYNC_TERMS.Location,
  manageClientAssignments: [...DATA_SYNC_TERMS.User, ...DATA_SYNC_TERMS.Location],
  manageHRTimeEntries: DATA_SYNC_TERMS.TimeEntry,
  getMyTimeEntries: DATA_SYNC_TERMS.TimeEntry,
  rollbackMyTimeEntry: DATA_SYNC_TERMS.TimeEntry,
  calculatePTOForOfficer: ['pto', 'leave', 'hr', 'currentuser', 'user'],
  getPTORequests: ['pto', 'timeoff', 'leave', 'hr', 'currentuser'],
  managePerformanceReviews: ['performance', 'review', 'user', 'officer'],
  manageOfficerPerformanceReviews: ['performance', 'review', 'user', 'officer'],
  completeSupervisorPerformanceReview: ['performance', 'review', 'supervisor', 'workqueue'],
  officerTrainingAction: ['training', 'performance', 'officer'],
  claimOpenShift: ['openshift', 'shift', 'schedule', 'bid'],
  maintainRollingPayrollPeriods: ['payroll'],
  updateOfficerStatus: ['activeofficer', 'officer', 'status', 'location', 'personnel'],
  forceOfficerStatus: ['activeofficer', 'officer', 'status', 'location', 'personnel'],
  forceUserSignOut: ['activeofficer', 'officer', 'status', 'location', 'personnel', 'user'],
  enforceOfficerDutyStatus: ['activeofficer', 'officer', 'status', 'location', 'timeentry'],
  manageOfficerCertifications: ['training', 'certification', 'officer', 'user'],
  syncCertToOfficer: ['training', 'certification', 'officer', 'user'],
};

function syncTermsForChange(detail = {}) {
  const kind = String(detail.kind || '');
  const name = String(detail.name || '');
  if (kind === 'entity') return DATA_SYNC_TERMS[name] || [name.toLowerCase()];
  if (kind === 'function') return FUNCTION_SYNC_TERMS[name] || [];
  return [];
}

const REALTIME_SYNC_ENTITIES = [
  'User',
  'Location',
  'Division',
  'Schedule',
  'TimeEntry',
  'ShiftBid',
  'OfficerAvailability',
  'TimeOffRequest',
  'PerformanceReview',
  'TrainingAssignment',
  'TrainingCompletion',
  'DailyActivityReport',
  'IncidentReport',
  'MaintenanceReport',
  'OpenDoorReport',
  'TrespassingNotice',
  'CriminalComplaint',
  'Summons',
  'ClientFeedback',
  'Complaint',
  'Commendation',
  'WriteUpReport',
  'QRScanEvent',
  'Announcement',
];

function GlobalDataRealtimeSync({ enabled }) {
  useEffect(() => {
    if (!enabled) return undefined;
    const unsubscribers = [];
    for (const name of REALTIME_SYNC_ENTITIES) {
      try {
        const unsubscribe = base44.entities[name].subscribe(event => {
          window.dispatchEvent(new CustomEvent('bps-data-changed', {
            detail: { kind: 'entity', name, method: event?.type || 'realtime', at: Date.now(), remote: true },
          }));
        });
        if (typeof unsubscribe === 'function') unsubscribers.push(unsubscribe);
      } catch (error) {
        console.warn(`[Realtime Sync] Unable to subscribe to ${name}:`, error?.message || error);
      }
    }
    return () => {
      unsubscribers.forEach(unsubscribe => {
        try { unsubscribe(); } catch {}
      });
    };
  }, [enabled]);
  return null;
}

const LayoutWrapper = ({ children, currentPageName }) => Layout
  ? <Layout currentPageName={currentPageName}><PageErrorBoundary pageName={currentPageName}><Suspense fallback={<div role="status" className="p-6 text-slate-300">Loading workspace…</div>}>{children}</Suspense></PageErrorBoundary></Layout>
  : <PageErrorBoundary pageName={currentPageName}><Suspense fallback={<div role="status" className="p-6 text-slate-300">Loading workspace…</div>}>{children}</Suspense></PageErrorBoundary>;

function LoadingScreen({onRetry}) {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-slate-950 text-slate-100">
      <div className="text-center">
        <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-slate-700 border-t-blue-400" />
        <p className="mt-4 text-xs font-bold tracking-[0.2em] text-slate-400">LOADING PATHFINDER</p><p className="mt-2 text-sm text-slate-300">Verifying your secure session.</p><button type="button" className="mt-4 rounded border border-slate-500 px-4 py-2 text-sm" onClick={onRetry}>Retry connection</button>
      </div>
    </div>
  );
}

const AuthenticatedApp = () => {
  const location = useLocation();
  const {
    isLoadingAuth,
    isLoadingPublicSettings,
    authError,
    accountLock,
    isAuthenticated,
    user,
    navigateToLogin,
    navigateToMicrosoftLogin,
    checkAppState,
    logout,
  } = useAuth();

  const restrictedWorkspace = ['student','visitor'].includes(exclusiveIdentity(user));
  useEffect(() => {
    // Screen changes consume the same persistent GPS owner. Ask that stream for
    // an immediate fresh observation so the newly opened map/status screen does
    // not wait for the next scheduled device refresh. This does not stop or
    // recreate the GPS watch.
    if (!isAuthenticated || !user?.email || restrictedWorkspace) return;
    window.dispatchEvent(new CustomEvent('bps-request-location', {
      detail: { reason: 'route_change', path: location.pathname, at: Date.now() },
    }));
  }, [location.pathname, isAuthenticated, user?.email, restrictedWorkspace]);

  const needsLogin = !isLoadingPublicSettings && !isLoadingAuth
    && (authError?.type === 'auth_required'
      || authError?.type === 'microsoft_session_expired'
      || (!authError && !isAuthenticated));


  const publicEntry=['/iaform','/publicprofessionalstandards','/helpme'].includes(location.pathname.toLowerCase())||authEntry(location).isEntry;
  const [preparedUserId,setPreparedUserId]=useState('');
  const [startupProgress,setStartupProgress]=useState({completed:0,total:1,label:'Preparing your tools'});
  const [startupError,setStartupError]=useState('');
  useEffect(()=>{
    if(!user?.id||publicEntry||preparedUserId===user.id)return;
    let active=true;setStartupError('');
    // Preloading tools is an optimization, so it must never be able to hold an
    // operator outside the workspace. The welcome screen closes as soon as the
    // preload finishes, or after a short cap, and any tool that missed it loads
    // on demand when opened.
    let entered=false;
    const enter=()=>{if(active&&!entered){entered=true;setPreparedUserId(user.id);sessionStorage.removeItem('bps:portal-welcome');}};
    const cap=setTimeout(enter,8000);
    prepareWorkspace(user,progress=>{if(active)setStartupProgress(progress);})
      .then(enter)
      .catch(error=>{console.warn('[Pathfinder] Workspace preload did not finish:',error?.message||error);enter();})
      .finally(()=>clearTimeout(cap));
    return()=>{active=false;clearTimeout(cap);};
  },[user?.id,publicEntry,preparedUserId]);
  const welcomeOverlay = user && preparedUserId!==user.id && !publicEntry ? <div className="portal-welcome portal-welcome-nonblocking" role="status" aria-live="polite"><div>
    {(user.profile_photo_url || user.profile_photo_original_url) ? <img src={user.profile_photo_url || user.profile_photo_original_url} alt="Your profile" /> : <div className="mx-auto mb-6 flex h-32 w-32 items-center justify-center rounded-full border-2 border-amber-400 text-4xl">{String(user.last_name || user.full_name || '?').slice(0,1)}</div>}
    <p className="mb-3 text-xs tracking-[.25em] text-amber-300">BLACKPOINT · PATHFINDER</p><h1>Welcome, {[user.rank,user.last_name || user.full_name].filter(Boolean).join(' ')}</h1><p className="mt-3 text-slate-300">{startupError||startupProgress.label+'…'}</p><progress aria-label="Preparing workspace" max={startupProgress.total} value={startupProgress.completed}/>
    {startupError&&<div className="mt-6 flex justify-center gap-3"><button type="button" className="rounded-full bg-amber-300 px-5 py-3 font-bold text-black" onClick={()=>window.location.reload()}>Retry preparation</button><button type="button" className="rounded-full border border-slate-500 px-5 py-3" onClick={()=>logout(true)}>Sign out</button></div>}
    </div></div> : null;
  if (location.pathname.toLowerCase() === '/helpme') return <HelpMe />;
  if (location.pathname.toLowerCase() === '/iaform') return <PublicProfessionalStandards />;
  if (location.pathname.toLowerCase() === '/publicprofessionalstandards') return <Navigate replace to="/IAFORM" />;
  if (authEntry(location).isEntry) return <PortalLogin />;

  if (isLoadingAuth || (!isAuthenticated && isLoadingPublicSettings)) return <LoadingScreen onRetry={checkAppState} />;

  if (authError?.type === 'user_not_registered') return <PortalLogin />;

  // A former employee may still have a valid provider identity. Never mount
  // operational modules for a terminated profile, even after password reset.
  if (user && (Boolean(user.termination_date) || String(user.employment_status||'').toLowerCase()==='terminated' || String(user.account_status||'').toLowerCase()==='terminated')) return (
    <div className="fixed inset-0 flex items-center justify-center bg-slate-950 p-6 text-white">
      <div className="w-full max-w-lg rounded-2xl border border-red-700 bg-slate-900 p-8 text-center">
        <h1 className="text-2xl font-black">EMPLOYMENT TERMINATED — ACCESS REVOKED</h1>
        <p className="mt-4 text-slate-300">Your employment with Black Point has ended. Your Pathfinder personnel record is retained for historical purposes, but access to dashboards, CAD, and employee functions is disabled.</p>
        <p className="mt-4 text-sm text-slate-400">Contact Black Point administration if you believe this is incorrect.</p>
      </div>
    </div>
  );

  // Authentication alone is not portal authorization. Newly invited users stay
  // in restricted onboarding until an administrator assigns their category.
  const approvedCategory = allowedCenters(user).length > 0;
  if (accountLock) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-slate-950 p-6 text-slate-100">
        <div className="w-full max-w-lg rounded-2xl border border-red-700/70 bg-slate-900 p-7 text-center shadow-2xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-red-500/60 bg-red-950/60 text-3xl">🔒</div>
          <h1 className="mt-5 text-2xl font-black tracking-wide">ACCOUNT ACCESS LOCKED</h1>
          <p className="mt-3 text-sm leading-6 text-slate-300">
            Your Pathfinder account has been temporarily locked. You cannot access the application while this lock is active.
          </p>
          {accountLock.message && <div className="mt-5 rounded-xl border border-slate-700 bg-slate-950 p-4 text-left"><div className="text-[10px] font-black uppercase tracking-widest text-slate-500">MESSAGE</div><p className="mt-2 text-sm text-slate-200">{accountLock.message}</p></div>}
          {accountLock.reason && <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950 p-4 text-left"><div className="text-[10px] font-black uppercase tracking-widest text-slate-500">REASON</div><p className="mt-2 text-sm text-slate-300">{accountLock.reason}</p></div>}
          <div className="mt-6 rounded-xl border border-amber-700/40 bg-amber-950/20 p-4 text-sm font-semibold text-amber-200">
            Please contact your supervisor for assistance with your account.
          </div>
        </div>
      </div>
    );
  }

  if (isAuthenticated && user && !approvedCategory) return <>{welcomeOverlay}<PendingUserOnboarding user={user} /></>;

  if (needsLogin) return <PortalLogin />;


  if (authError) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-slate-950 p-6 text-slate-100">
        <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-6 text-center shadow-2xl">
          <h1 className="text-xl font-bold">Pathfinder could not finish loading</h1>
          <p className="mt-2 text-sm text-slate-300">
            {authError.message || 'The connection to the application service was interrupted.'}
          </p>
          <button
            type="button"
            onClick={checkAppState}
            className="mt-5 rounded-md bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-600"
          >
            Retry Connection
          </button>
          <button type="button" onClick={navigateToLogin} className="ml-3 mt-5 rounded-md border border-slate-500 px-4 py-2 text-sm">Return to sign in</button>
        </div>
      </div>
    );
  }

  const hrDestination=legacyHrTimeDestination(location.pathname,location.search,user);
  if(hrDestination)return <Navigate replace to={hrDestination}/>;

  return (
      <div className="fixed inset-0 overflow-hidden">
        {welcomeOverlay}
        {/* One persistent GPS owner for the entire authenticated Pathfinder
            session. Route changes must never unmount/restart the shared browser
            or external GPS stream. Individual pages only consume this stream. */}
        {user && !restrictedWorkspace && <BackgroundLocationTracker user={user} />}
        {user && !restrictedWorkspace && <OfflineAutoSync user={user} />}
        <GlobalDataRealtimeSync enabled={Boolean(user)&&!restrictedWorkspace} />
        <DataConnectionStatus />
        <OfflineIndicator />
        <AppUpdateNotice />
        <Routes location={location}>
      <Route
        path="/"
        element={MainPage ? (
          <LayoutWrapper currentPageName={mainPageKey}>
            <MainPage />
          </LayoutWrapper>
        ) : <PageNotFound />}
      />
      {Object.entries(Pages).map(([path, Page]) => (
        <Route
          key={path}
          path={`/${path}`}
          element={
            ({AdminComplaints:'complaints',AdminCommendations:'commendations',AdminConfidentialReports:'confidential',AdminPerformanceReviews:'reviews',AdminSupervisorReports:'approvals',})[path]
              ? <Navigate replace to={'/ProfessionalStandards?section='+({AdminComplaints:'complaints',AdminCommendations:'commendations',AdminConfidentialReports:'confidential',AdminPerformanceReviews:'reviews',AdminSupervisorReports:'approvals',})[path]} />
              : duplicateRouteUrl(path,location.search,page=>canAccessPage(user,page)) ? <LayoutWrapper currentPageName={path}><Navigate replace to={duplicateRouteUrl(path,location.search,page=>canAccessPage(user,page))} /></LayoutWrapper>
              : personnelAliasUrl(path,location.search) ? <LayoutWrapper currentPageName={path}><Navigate replace to={personnelAliasUrl(path,location.search)} /></LayoutWrapper>
              : ['AccountingTaxLiability','AccountingW2Generator'].includes(path) ? <Navigate replace to='/AccountingPayroll' />
              : <LayoutWrapper currentPageName={path}><Page /></LayoutWrapper>
          }
        />
      ))}
      <Route path="/AdminAIScheduling" element={<Navigate replace to={canAccessPage(user,'AdminScheduling')?'/AdminScheduling':'/Home'} />} />
      <Route path="*" element={<PageNotFound />} />
        </Routes>
      </div>
  );
};

function App() {
  useEffect(() => {
    const pendingTerms = new Set();
    let refreshTimer = null;

    const flush = () => {
      refreshTimer = null;
      if (!pendingTerms.size) return;
      const terms = [...pendingTerms];
      pendingTerms.clear();
      queryClientInstance.invalidateQueries({
        predicate: query => {
          const key = JSON.stringify(query.queryKey || []).toLowerCase();
          return terms.some(term => key.includes(String(term).toLowerCase()));
        },
      });
    };

    const queueChange = detail => {
      const terms = syncTermsForChange(detail);
      if (!terms.length) return;
      terms.forEach(term => pendingTerms.add(term));
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(flush, 180);
    };

    const handleLocalChange = event => queueChange(event?.detail || {});
    window.addEventListener('bps-data-changed', handleLocalChange);

    let channel = null;
    try {
      channel = new BroadcastChannel('bps-pathfinder-data-sync');
      channel.addEventListener('message', event => queueChange(event?.data || {}));
    } catch {}

    return () => {
      window.clearTimeout(refreshTimer);
      window.removeEventListener('bps-data-changed', handleLocalChange);
      try { channel?.close(); } catch {}
    };
  }, []);

  useEffect(() => {
    const nativeAlert = window.alert;

    // Legacy pages still call alert(). Route every one of those messages through
    // the in-app notification system so the browser never opens its dated modal.
    window.alert = (message) => {
      const text = String(message ?? '').trim();
      if (!text) return;
      const isError = /(^|\s)(❌|error|failed|unable|invalid|warning|⚠️)|not sent|not accepted|not confirmed|could not|delivery fail|neither.*accepted/i.test(text);
      const isSuccess = /(^|\s)(✅|success|successfully|published|saved|created|submitted|approved|updated|sent|complete)/i.test(text);
      const cleanText = text.replace(/^[✅❌⚠️\s]+/, '').replace(/\n{3,}/g, '\n\n');
      toast({
        title: isError ? 'Action Needed' : isSuccess ? 'Success' : 'Pathfinder',
        description: cleanText,
        variant: isError ? 'destructive' : 'default',
      });
    };

    return () => {
      window.alert = nativeAlert;
    };
  }, []);

  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <Router>
          <NavigationTracker />
          <AuthenticatedApp />
        </Router>
        <Toaster /><AIReviewGuard /><SubmissionReceipt />
        <VisualEditAgent />
      </QueryClientProvider>
    </AuthProvider>
  );
}

export default App;