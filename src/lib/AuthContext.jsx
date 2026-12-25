import {effectivePortalIdentity} from '@/lib/portalAccess';
import {watchInactivity,requiresFreshLogin,activityKey} from '@/lib/sessionPolicy';
import {offlineIdentity,forgetOfflineIdentity,rememberOfflineIdentity} from '@/lib/offlineSession';
import {queryClientInstance} from '@/lib/query-client';
import React, { createContext, useState, useContext, useEffect, useCallback, useRef } from 'react';
import { base44, clearBase44ReadCache, getBase44RequestHealth } from '@/api/base44Client';
import { appParams } from '@/lib/app-params';
import { withRequestTimeout } from '@/lib/requestTimeout';
import { createAxiosClient } from '@base44/sdk/dist/utils/axios-client';
import { endOfficerLocationSession } from '@/lib/officerLocationHub';
import { cacheOfficerStatus } from '@/lib/officerStatusService';

// Keep one AuthContext instance across Vite/Base44 hot-module reloads. Without
// this, the provider can remain mounted with the previous module's context while
// a freshly reloaded Layout imports a new context object, producing the false
// "useAuth must be used within an AuthProvider" runtime error in editor preview.
const AUTH_CONTEXT_KEY = '__BPS_PATHFINDER_AUTH_CONTEXT__';
const AuthContext = globalThis[AUTH_CONTEXT_KEY] || createContext(null);
if (!globalThis[AUTH_CONTEXT_KEY]) globalThis[AUTH_CONTEXT_KEY] = AuthContext;

const microsoftSessionError = error => {
  const message = [
    error?.message,
    error?.data?.message,
    error?.data?.detail,
    error?.response?.data?.message,
    error?.response?.data?.detail,
  ].filter(Boolean).join(' ');
  return /microsoft_built_in|AADSTS700084|refresh token|microsoft.*authentication failed/i.test(message);
};

const FORCED_SIGN_OUT_NOTICE_KEY = 'bps:forced-sign-out-notice';

const withTimeout = (promise, milliseconds, label) => {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out`)), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

export const AuthProvider = ({ children }) => {
  const requestSequence = useRef(0);
  const startupInFlight=useRef(null);
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [isLoadingPublicSettings, setIsLoadingPublicSettings] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [accountLock, setAccountLock] = useState(null);
  const [appPublicSettings, setAppPublicSettings] = useState(null); // Contains only { id, public_settings }

  useEffect(() => {
    if (!user?.id) return;
    let unsubscribe;
    const seenPortraits=new Map([[String(user.id),JSON.stringify([user.profile_photo_url,user.profile_photo_original_url])]]);
    try { unsubscribe = base44.entities.User.subscribe(event => {
      const record = event?.data || event?.record;
      if(record && Object.hasOwn(record,'profile_photo_url')){
        const id=String(event?.id||record.id||''),signature=JSON.stringify([record.profile_photo_url,record.profile_photo_original_url]);
        if(id&&seenPortraits.get(id)!==signature){seenPortraits.set(id,signature);window.dispatchEvent(new CustomEvent('bps-personnel-photo-updated',{detail:{userId:id,profile_photo_url:record.profile_photo_url,profile_photo_original_url:record.profile_photo_original_url ?? record.profile_photo_url}}));}
      }
      if (String(event?.id || record?.id || '') !== String(user.id) || !record) return;
      const fields = ['role','additional_roles','ps_role','portal_approved','account_status','disabled','termination_date','employment_status','rank','unit_number','hourly_rate','first_name','last_name','full_name','profile_photo_url','profile_photo_original_url','division','platoon','oversight_platoon','status','dispatch_duty_active','dispatch_duty_locked','dispatch_role','status_since','last_updated','current_call_id','current_call_info'];
      const patch = Object.fromEntries(fields.filter(key => record[key] !== undefined).map(key => [key,record[key]]));
      if(record.disabled||record.termination_date||['suspended','terminated','denied'].includes(String(record.account_status||record.employment_status||'').toLowerCase()))window.dispatchEvent(new Event('bps:session-reauthentication-required'));
      if (Object.keys(patch).length) {
        setUser(previous => previous ? { ...previous, ...patch } : previous);
        queryClientInstance.setQueryData(['currentUser'],previous=>previous?{...previous,...patch}:previous);
        if(['role','additional_roles','ps_role','account_status','portal_approved'].some(key=>patch[key]!==undefined&&JSON.stringify(patch[key])!==JSON.stringify(user[key])))clearBase44ReadCache();
      }
    });
    } catch (error) { console.warn('Profile identity stream unavailable', error?.message); }
    return typeof unsubscribe === 'function' ? unsubscribe : undefined;
  }, [user?.id,user?.role,user?.ps_role,user?.account_status,user?.portal_approved,JSON.stringify(user?.additional_roles||[])]);

  useEffect(() => {
    const onPhotoUpdated = event => {
      const change = event.detail;
      if (!change?.userId || change?.profile_photo_url === undefined) return;
      setUser(previous => previous && String(previous.id) === String(change.userId)
        ? { ...previous, profile_photo_url: change.profile_photo_url, profile_photo_original_url:change.profile_photo_original_url ?? change.profile_photo_url }
        : previous);
    };
    window.addEventListener('bps-personnel-photo-updated', onPhotoUpdated);
    return () => window.removeEventListener('bps-personnel-photo-updated', onPhotoUpdated);
  }, []);

  useEffect(()=>{
    const onStatus=event=>{
      const d=event.detail||{};
      if(!user?.id||!d.status||(!d.officer_id&&!d.email))return;
      if(d.officer_id&&String(d.officer_id)!==String(user.id))return;
      if(d.email&&String(d.email).toLowerCase()!==String(user.email||'').toLowerCase())return;
      const patch={status:d.status,status_since:d.last_updated,last_updated:d.last_updated};
      setUser(previous=>previous?{...previous,...patch}:previous);
      queryClientInstance.setQueryData(['currentUser'],previous=>previous?{...previous,...patch}:previous);
    };
    window.addEventListener('bps-officer-status-changed',onStatus);
    return()=>window.removeEventListener('bps-officer-status-changed',onStatus);
  },[user?.id,user?.email]);

  const checkUserAuth = useCallback(async (requestId) => {
    try {
      setIsLoadingAuth(true);
      const response=await base44.functions.invoke('portalSession',{action:'bootstrap'});
      const session=response?.data||response;
      if(!session?.success||!session.profile?.id||!session.session_started_at)throw new Error(session?.error||'Secure session response was incomplete. Please retry.');
      let currentUser={...session.profile,__portal_session_started_at:session.session_started_at};
      if(session.needs_registration){
        const registration=await base44.functions.invoke('portalRegistration',{action:'profile',startup:true});
        if(registration.data?.error)throw new Error(registration.data.error);
        if(registration.data?.profile)currentUser={...currentUser,...registration.data.profile};
      }
      currentUser=effectivePortalIdentity(currentUser);
      if (requestId !== requestSequence.current) return;

      // The User record already carries the linked work/Microsoft aliases.
      // Do not re-query MicrosoftTeamsIdentity and OutlookMailboxLink on every auth
      // refresh; those duplicate reads were a major startup request source.
      const cleanEmail = value => String(value || '').trim().toLowerCase();
      const authEmail = cleanEmail(currentUser.email);
      const workEmail = cleanEmail(currentUser.work_email || currentUser.pathfinder_email || authEmail);
      const microsoftEmail = cleanEmail(currentUser.microsoft_email || currentUser.outlook_email);
      currentUser = {
        ...currentUser,
        email: workEmail || authEmail,
        auth_email: authEmail,
        work_email: workEmail || authEmail,
        pathfinder_email: workEmail || authEmail,
        microsoft_email: microsoftEmail,
        outlook_email: cleanEmail(currentUser.outlook_email || currentUser.microsoft_email),
        email_aliases: [...new Set([authEmail, workEmail, microsoftEmail, ...(currentUser.email_aliases || [])].map(cleanEmail).filter(Boolean))],
      };

      // Newly invited student accounts can be created by Base44 only when the
      // invitation is accepted. Recover their trainer-owned enrollment by the
      // authenticated email before choosing the restricted first-login screen.
      const assigned = (currentUser.additional_roles || []).length > 0 || currentUser.role === 'admin' || ['dispatch','dispatcher'].includes(currentUser.role) || currentUser.dispatch_role===true;
      if (!assigned && String(currentUser.rank || '').toLowerCase() !== 'student registration pending') {
        try {
          const response = await withTimeout(base44.functions.invoke('resolveStudentEnrollment', {}),5000,'Student enrollment lookup');
          const enrollment = response?.data || response || {};
          if (enrollment.student_pending) {
            currentUser = { ...currentUser, ...{
              rank: enrollment.rank,
              first_name: enrollment.first_name,
              last_name: enrollment.last_name,
              date_of_birth: enrollment.date_of_birth,
            }};
          }
        } catch (error) {
          console.warn('Student enrollment lookup deferred', error?.message || error);
        }
      }

      if(requestId!==requestSequence.current)return;
      // Authentication refresh/page reload is not a duty-status transition.
      // Preserve the authoritative server status so a browser refresh cannot turn
      // an Available/Enroute/On Scene officer OOS or retire a valid live session.
      // Explicit logout/clock-out and the stale-session backend sweep still enforce
      // Out of Service when the officer actually leaves duty.
      const roleSet = new Set([currentUser.role, ...(currentUser.additional_roles || [])].filter(Boolean).map(value => String(value).toLowerCase()));
      const fieldRank = ['colonel','lt colonel','lieutenant colonel','major','captain','lieutenant','first sergeant','sergeant','corporal','senior officer','officer','unarmed officer'].includes(String(currentUser.rank || '').trim().toLowerCase());
      const operational = roleSet.has('officer') || roleSet.has('cad_access') || roleSet.has('supervisor') || currentUser.is_supervisor === true || fieldRank;
      if (operational) cacheOfficerStatus(currentUser.status || 'Out of Service');

      rememberOfflineIdentity(currentUser);
      setUser(currentUser);
      setIsAuthenticated(true);
      setAuthError(null);

      setAccountLock(null); // The server bootstrap verified account locks before returning the profile.
      return currentUser;
    } catch (error) {
      if (requestId !== requestSequence.current) return;
      console.error('User auth check failed:', error);
      setUser(null);
      setIsAuthenticated(false);
      setAccountLock(null);
      if (microsoftSessionError(error)) {
        try { sessionStorage.removeItem('bps:auth-provider'); } catch {}
        setAuthError({
          type: 'microsoft_session_expired',
          message: 'Your Microsoft session has expired. Please sign in again with your BlackPoint email.'
        });
      } else if ([401,403].includes(error.status||error?.response?.status)) {
        if(error?.response?.data?.code==='SESSION_REAUTH_REQUIRED'){appParams.token=null;base44.auth.logout(window.location.origin+'/Login');}
        setAuthError({ type: 'auth_required', message: 'Authentication required' });
      } else {
        setAuthError({
          type: 'unknown',
          message: error?.response?.data?.error || error.message || 'Unable to verify the secure session'
        });
      }
      return null;
    } finally {
      if (requestId === requestSequence.current) setIsLoadingAuth(false);
    }
  }, []);

  const checkAppState = useCallback(() => {
    if(startupInFlight.current)return startupInFlight.current;
    const run=async()=>{
    const requestId = ++requestSequence.current;
    if(navigator.onLine===false) {
      const saved=offlineIdentity();
      if(saved&&!requiresFreshLogin(saved.__portal_session_started_at)){setUser(saved);setIsAuthenticated(true);setAuthError(null);setIsLoadingAuth(false);setIsLoadingPublicSettings(false);queryClientInstance.setQueryData(['currentUser'],saved);return;}
    }
    const deadline=setTimeout(()=>{
      if(requestId!==requestSequence.current)return;
      requestSequence.current+=1;
      setIsLoadingAuth(false);setIsLoadingPublicSettings(false);
      setAuthError({type:'unknown',message:'Secure connection timed out. Retry connection to verify your account.'});
    },75000);
    try {
      setIsLoadingPublicSettings(true);
      setAuthError(null);
      // Authenticated sessions verify the user in parallel with public settings.
      // Public settings are required for login/error routing, but they must not
      // serialize signed-in startup behind a separate network request.
      const authPromise = appParams.token ? checkUserAuth(requestId) : Promise.resolve(null);
      
      // First, check app public settings (with token if available)
      // This will tell us if auth is required, user not registered, etc.
      const appClient = createAxiosClient({
        baseURL: `${appParams.serverUrl}/api/apps/public`,
        headers: {
          'X-App-Id': appParams.appId
        },
        token: appParams.token, // Include token if available
        interceptResponses: true
      });
      
      try {
        const publicSettings = await withTimeout(
          appClient.get(`/prod/public-settings/by-id/${appParams.appId}`),
          12000,
          'App settings request'
        );
        if(requestId!==requestSequence.current)return;
        setAppPublicSettings(publicSettings);
        
        // If we got the app public settings successfully, check if user is authenticated
        if (appParams.token) {
          await authPromise;
          if(requestId!==requestSequence.current)return;
        } else {
          setIsLoadingAuth(false);
          setIsAuthenticated(false);
        }
        setIsLoadingPublicSettings(false);
      } catch (appError) {
        console.error('App state check failed:', appError);
        const authenticatedUser = appParams.token ? await authPromise.catch(() => null) : null;
        if(requestId!==requestSequence.current)return;
        if (authenticatedUser || appParams.token) {
          // A signed-in session can continue even when the public-settings
          // endpoint is temporarily slow/unavailable. Retry settings later rather
          // than trapping the entire app behind the splash screen.
          setIsLoadingPublicSettings(false);
          return;
        }
        
        // Handle app-level errors without exposing Microsoft/AADSTS internals.
        if (microsoftSessionError(appError)) {
          try { sessionStorage.removeItem('bps:auth-provider'); } catch {}
          setAuthError({
            type: 'microsoft_session_expired',
            message: 'Your Microsoft session has expired. Please sign in again with your BlackPoint email.'
          });
        } else if (appError.status === 403 && appError.data?.extra_data?.reason) {
          const reason = appError.data.extra_data.reason;
          if (reason === 'auth_required') {
            setAuthError({
              type: 'auth_required',
              message: 'Authentication required'
            });
          } else if (reason === 'user_not_registered') {
            setAuthError({
              type: 'user_not_registered',
              message: 'User not registered for this app'
            });
          } else {
            setAuthError({
              type: reason,
              message: appError.message
            });
          }
        } else {
          setAuthError({
            type: 'unknown',
            message: appError.message || 'Failed to load app'
          });
        }
        setIsLoadingPublicSettings(false);
        setIsLoadingAuth(false);
      }
    } catch (error) {
      if(requestId!==requestSequence.current)return;
      console.error('Unexpected error:', error);
      setAuthError({
        type: 'unknown',
        message: error.message || 'An unexpected error occurred'
      });
      setIsLoadingPublicSettings(false);
      setIsLoadingAuth(false);
    } finally {clearTimeout(deadline);}
    };
    const pending=run().finally(()=>{if(startupInFlight.current===pending)startupInFlight.current=null;});
    startupInFlight.current=pending;return pending;
  }, [checkUserAuth]);

  useEffect(() => {
    // Authenticate once when the application session starts. Merely minimizing,
    // Alt-Tabbing, switching tabs, or restoring the window must never put the
    // entire React tree back into a loading state and destroy in-progress work.
    checkAppState();

    const reconnect = () => {
      // A genuine offline -> online transition may require session recovery.
      if (navigator.onLine) checkAppState();
    };

    window.addEventListener('online', reconnect);

    return () => {
      requestSequence.current += 1;
      startupInFlight.current=null;
      window.removeEventListener('online', reconnect);
    };
  }, [checkAppState]);

  // CAD administrators can terminate an officer's current Pathfinder session.
  // Realtime subscription makes the action immediate; polling and focus checks
  // provide a reliable fallback when the browser loses its live connection.
  const forcedSessionLogoutInProgress = useRef(false);
  useEffect(() => {
    if (!isAuthenticated || !user?.id || !user?.email || forcedSessionLogoutInProgress.current) return;

    let active = true;
    let unsubscribe;
    let lastCheckAt=0;
    let checking=false;
    const checkForcedSignOut = async (force=false) => {
      // One auth check at a time; CAD pages, realtime and tab-focus all share
      // this AuthContext. A 20-second timer produced 45 reads/15 minutes.
      if(checking||(!force&&Date.now()-lastCheckAt<90000)||document.visibilityState==='hidden')return;
      lastCheckAt=Date.now();checking=true;
      try {
        const controls = await base44.entities.UserSessionControl.filter({
          user_id: user.id,
          action: 'force_sign_out',
          active: true,
        }, '-issued_at', 5);
        if (!active || forcedSessionLogoutInProgress.current || !controls?.length) return;

        const now = Date.now();
        const control = controls.find(item => {
          const expiry = new Date(item.expires_at || '').getTime();
          return Number.isFinite(expiry) && expiry > now && Date.parse(user.__portal_session_started_at||'') < Date.parse(item.issued_at||'');
        });
        if (!control?.id) return;

        const handledKey = `bps:force-sign-out:${control.id}`;
        try {
          if (localStorage.getItem(handledKey) === 'handled') return;
          localStorage.setItem(handledKey, 'handled');
        } catch (_) {}

        forcedSessionLogoutInProgress.current = true;
        const forcedNotice = {
          reason: control.reason || 'An administrator ended your Pathfinder session.',
          issuedBy: control.issued_by_name || control.issued_by_email || 'Administrator',
          issuedAt: control.issued_at || new Date().toISOString(),
        };
        try { localStorage.setItem(FORCED_SIGN_OUT_NOTICE_KEY, JSON.stringify(forcedNotice)); } catch (_) {}
        await new Promise(resolve => window.setTimeout(resolve, 650));
        // The administrator already retired the server-side duty/location
        // session. Do not wait for the normal logout's backend cleanup calls,
        // which may be rate limited and can delay termination for minutes.
        setUser(null);
        setIsAuthenticated(false);
        setAccountLock(null);
        base44.auth.logout(window.location.origin + '/Login');
      } catch (error) {
        console.warn('[AUTH] Force sign-out check unavailable:', error?.message);
      } finally {checking=false;}
    };

    checkForcedSignOut();
    try {
      unsubscribe = base44.entities.UserSessionControl.subscribe(() => checkForcedSignOut(true));
    } catch (_) {}
    // Realtime is the primary path; this is only a dropped-subscription fallback.
    // Do not re-query on every window focus/Alt-Tab because that created request
    // bursts across several open Pathfinder windows.
    const interval = window.setInterval(checkForcedSignOut, 2 * 60 * 1000);
    const checkOnResume = () => { if (document.visibilityState === 'visible') checkForcedSignOut(); };
    window.addEventListener('focus', checkOnResume);
    document.addEventListener('visibilitychange', checkOnResume);

    return () => {
      active = false;
      if (typeof unsubscribe === 'function') unsubscribe();
      window.clearInterval(interval);
      window.removeEventListener('focus', checkOnResume);
      document.removeEventListener('visibilitychange', checkOnResume);
    };
  }, [isAuthenticated, user?.id, user?.email]);

  // A supervisor/dispatch/admin can force an officer Out of Service from the
  // Personnel page. That is a server-side duty-status override, so the target
  // browser must also be removed from the authenticated session. Poll only the
  // signed-in officer's own override (the entity RLS allows that record) and do
  // not poll the whole roster. This keeps the action reliable even when the
  // Personnel page is open on another device/browser.
  const forcedLogoutInProgress = useRef(false);
  useEffect(() => {
    // Admins manage overrides and must always be able to sign in to release
    // them. A forced OOS must never lock the admin who issued it out of the app.
    const isAdmin = user?.role === 'admin';
    if (!isAuthenticated || !user?.id || !user?.email || forcedLogoutInProgress.current || isAdmin) return;

    let active = true;
    let unsubscribe;
    const checkForcedOOS = async () => {
      try {
        const overrides = await base44.entities.OfficerStatusOverride.filter({ officer_id: user.id, active: true }, '-forced_at', 1);
        if (!active || forcedLogoutInProgress.current || !overrides?.length) return;

        forcedLogoutInProgress.current = true;
        // The server-side override has already changed the officer's User/Unit
        // status to Out of Service. Show the professional notice overlay and wait
        // for the officer to acknowledge before completing the sign-out redirect.
        try {
          window.dispatchEvent(new CustomEvent('bps:forced-oos', {
            detail: { reason: overrides[0]?.reason || 'An authorized user placed you Out of Service.' }
          }));
        } catch (_) {}
        // The overlay dispatches 'bps:forced-oos-acknowledged' when the officer
        // clicks "Acknowledge & Sign Out". Until then, keep the session open so
        // the message stays on screen.
      } catch (error) {
        // Do not log the officer out for a transient network/API failure. The
        // next interval will retry the authoritative server check.
        console.warn('[AUTH] Forced OOS check unavailable:', error?.message);
      }
    };

    checkForcedOOS();
    try {
      unsubscribe = base44.entities.OfficerStatusOverride.subscribe(event => {
        if (String(event?.data?.officer_id || '') === String(user.id)) checkForcedOOS();
      });
    } catch (_) {}
    // Realtime provides immediate delivery. Poll slowly only as a safety fallback.
    const interval = window.setInterval(checkForcedOOS, 2 * 60 * 1000);
    // When the officer acknowledges the forced-OOS notice, complete the sign-out.
    const onAck = () => logout(true);
    window.addEventListener('bps:forced-oos-acknowledged', onAck);
    return () => {
      active = false;
      if (typeof unsubscribe === 'function') unsubscribe();
      window.clearInterval(interval);
      window.removeEventListener('bps:forced-oos-acknowledged', onAck);
    };
  }, [isAuthenticated, user?.id, user?.email]);

  const logoutInProgress = useRef(false);
  const logout = useCallback(async (shouldRedirect = true) => {
    if (logoutInProgress.current) return;
    logoutInProgress.current = true;
    // Revoke on the backend first, while the caller token is still available.
    // Do not wait indefinitely for hardware, map, offline cache or telemetry.
    const revoke = Promise.race([
      base44.functions.invoke('portalSession', {action:'sign_out'}).catch(error => console.warn('[AUTH] Session revocation retry required', error?.message)),
      new Promise(resolve => window.setTimeout(resolve, 1100)),
    ]);
    try { await revoke; } catch {}
    // Remove authenticated UI state and cached identity synchronously.
    requestSequence.current += 1;
    setUser(null);
    setIsAuthenticated(false);
    setAccountLock(null);
    appParams.token = null;
    forgetOfflineIdentity();
    try { localStorage.removeItem('base44_access_token'); localStorage.removeItem('base44_from_url'); } catch {}
    clearBase44ReadCache();
    queryClientInstance.clear();
    try {
      sessionStorage.removeItem('bps:ps-access');
      sessionStorage.removeItem('bps:auth-provider');
      localStorage.removeItem('pathfinder-offline-session-v1');
      for(let i=localStorage.length-1;i>=0;i--){
        const key=localStorage.key(i);
        if(key && (/^bps:microsoft-verified:/.test(key)||/^bps:outlook-token:/.test(key)||/^bps:app-directory:/.test(key)||/^bps:analytics:/.test(key)))localStorage.removeItem(key);
      }
    } catch {}
    // The Base44 SDK calls the provider logout endpoint to clear its HTTP-only
    // cookie. Do NOT override that redirect: doing so previously left users
    // signed in on reload even after the local bearer token was deleted.
    void endOfficerLocationSession().catch(()=>null);
    try { base44.auth.logout(shouldRedirect ? window.location.origin+'/Login?logged_out=1' : window.location.origin+'/Login'); }
    catch(error) {
      console.warn('[AUTH] Provider logout failed:',error?.message);
      window.location.replace(window.location.origin+'/Login?logged_out=1');
    }
  }, []);

  useEffect(() => {
    if(!isAuthenticated||!user?.id)return;
    return watchInactivity({userId:user.id,issuedAt:Date.parse(user.__portal_session_started_at||''),onActivity:()=>window.dispatchEvent(new Event('bps:auth-activity')),onExpire:()=>{
      try{localStorage.setItem(FORCED_SIGN_OUT_NOTICE_KEY,JSON.stringify({reason:'You were signed out after 13 hours of inactivity. Please sign in again.',issuedBy:'Pathfinder session security',issuedAt:new Date().toISOString()}));}catch{}
      setUser(null);setIsAuthenticated(false);setAccountLock(null);
      clearBase44ReadCache();
      const publicPage=['/iaform','/publicprofessionalstandards','/helpme'].includes(window.location.pathname.toLowerCase());
      base44.auth.logout(publicPage?undefined:window.location.origin+'/Login');
      appParams.token=null;
    }});
  },[isAuthenticated,user?.id]);

  useEffect(()=>{
    if(!isAuthenticated||!user?.id)return;
    const syncKey='bps:portal-heartbeat:'+user.id;
    const latestActivity=()=>Number(localStorage.getItem(activityKey(user.id))||0);
    let lastSent=latestActivity(),stopped=false,checking=false,lastAttempt=Date.now(),lastVerified=Date.now();
    const readShared=()=>{
      try {return JSON.parse(localStorage.getItem(syncKey)||'{}')||{};} catch {return {};}
    };
    const saveShared=state=>{try {localStorage.setItem(syncKey,JSON.stringify(state));}catch{}};
    const run=async()=>{
      if(stopped)return;
      const now=Date.now(), activity=latestActivity(), shared=readShared();
      const hasActivity=activity>Math.max(lastSent,Number(shared.activity)||0);
      const previousAttempt=Math.max(lastAttempt,Number(shared.attemptedAt)||0);
      const previousCheck=Math.max(lastVerified,Number(shared.verifiedAt)||0);
      if(now-previousAttempt<120000 || (!hasActivity && now-previousCheck<300000))return;
      const health=getBase44RequestHealth();
      if(health.rateLimitedUntil || health.criticalRetryAt || navigator.onLine===false)return;
      lastAttempt=now;
      saveShared({...shared,attemptedAt:now});
      try{
        const response=await base44.functions.invoke('portalSession',{action:hasActivity?'activity':'check'});
        if(response.data?.success){
          lastVerified=Date.now();
          if(hasActivity)lastSent=activity;
          saveShared({attemptedAt:now,verifiedAt:lastVerified,activity:Math.max(lastSent,Number(shared.activity)||0)});
        }
      }catch(error){if(error?.response?.data?.code==='SESSION_REAUTH_REQUIRED'&&!stopped)window.dispatchEvent(new Event('bps:session-reauthentication-required'));}
    };
    const onActivity=()=>{
      if (checking || Date.now()-lastAttempt<120000) return;
      checking=true;
      const check=navigator.locks?.request(syncKey,{ifAvailable:true},lock=>lock?run():undefined) || run();
      void check.catch(()=>null).finally(()=>{checking=false;});
    };
    window.addEventListener('bps:auth-activity',onActivity);
    const timer=window.setInterval(onActivity,60000);
    return()=>{stopped=true;window.clearInterval(timer);window.removeEventListener('bps:auth-activity',onActivity);};
  },[isAuthenticated,user?.id]);

  useEffect(()=>{
    if(!isAuthenticated)return;
    let verifying=false,active=true;
    const expired=async()=>{
      if(verifying||!active)return;
      verifying=true;
      try{
        // Confirm with the authoritative login session before global sign-out.
        // A rejected background CAD/IA request is not proof the token expired.
        const response=await withRequestTimeout(base44.functions.invoke('portalSession',{action:'check'}),10000,'Session verification');
        if(response?.data?.success)return;
      }catch(error){
        if(error?.response?.data?.code!=='SESSION_REAUTH_REQUIRED')return;
      }finally{verifying=false;}
      if(!active)return;
      setUser(null);setIsAuthenticated(false);setAccountLock(null);
      base44.auth.logout(window.location.origin+'/Login');appParams.token=null;
    };
    window.addEventListener('bps:session-reauthentication-required',expired);
    return()=>{active=false;window.removeEventListener('bps:session-reauthentication-required',expired);};
  },[isAuthenticated]);

  const navigateToLogin = useCallback(() => {
    try { sessionStorage.removeItem('bps:auth-provider'); } catch {}
    window.location.assign('/Login');
  }, []);

  const navigateToMicrosoftLogin = useCallback(() => {
    // Base44's native provider creates the secure session. Linked identity
    // records preserve the existing Pathfinder user ID even when the Microsoft
    // work email differs from the user's original login name.
    try {
      sessionStorage.removeItem('bps:microsoft-auth-error');
      sessionStorage.setItem('bps:auth-provider', 'microsoft');
    } catch {}
    base44.auth.loginWithProvider('microsoft', window.location.href);
  }, []);

  return (
    <AuthContext.Provider value={{ 
      user, 
      isAuthenticated, 
      isLoadingAuth,
      isLoadingPublicSettings,
      authError,
      accountLock,
      appPublicSettings,
      logout,
      navigateToLogin,
      navigateToMicrosoftLogin,
      checkAppState
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};