import {resolveCallZone} from '@/utils/districtLookup';
import {initialCallVoice,shouldSuppressCadVoiceLog,normalizedCadUpdateVoice} from '../../base44/shared/cadVoiceWording';
import {departmentNoticeCutoff,readSavedDismissals,dismissalStorageKey} from '@/lib/departmentNotificationInbox';
import {cadDestination,roleCallDestination} from '@/lib/cadNavigation';
import {canAccessPage,hasOperationalAccess,allowedCenters} from '@/lib/workspaceAccess';
import {canAccessDispatchCenter} from '@/lib/dispatchPermissions';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, MessageCircle, Siren, Volume2, VolumeX, X } from 'lucide-react';
import { base44, getBase44RequestHealth } from '@/api/base44Client';
import { withRequestTimeout } from '@/lib/requestTimeout';
import { readSharedActiveCalls } from '@/lib/activeDispatchCalls';
import { createPageUrl } from '../utils';
import { announceVoice, announceVoiceAsync, isVoiceEnabled, retryVoiceAnnouncement, setVoiceEnabled, setVoiceRuntimeConfig, stopVoice } from '@/utils/voiceAnnouncer';
import { cleanIncident } from '@/utils/callUtils';
import { playPropertyHorn, unlockPropertyAudio } from '@/utils/alertUtils';
import { propertyAlertIsCurrentlyFresh, parseCadUtcTime } from '@/lib/propertyAlertFreshness';
import { mayReceivePropertyAlarm } from '@/lib/clockedPropertyAlarm';
import { getLocalReadAnnouncementIds, markAnnouncementsReadLocally } from '@/lib/announcementReadState';

const SOURCES = [
  { entity:'Notification',label:'Platoon / command reassignment',page:'Home',kind:'assignment',targeted:'system_issue',sourceName:'Platoon Command' },
  // Microsoft Teams is the source of truth for Officer/Supervisor chat. Those
  // notifications are owned by TeamsNotificationMonitor so the local metadata
  // cache cannot produce a second banner/unread count for the same Teams message.
  { entity: 'Announcement', label: 'New Announcement', page: 'Announcements', kind: 'announcement' },
  { entity: 'ChatMention', label: 'You Were Mentioned', page: 'OfficerChat', kind: 'mention', mention: true },
  // CAD unit assignment/unassignment. manageCadUnitAssignment writes one of
  // these Notification rows to the assigned officer -- previously nothing
  // told them dispatch had put them on a call. Filtered to the current user
  // the same way ChatMention is (see the `assignment` check in showBanner).
  { entity: 'Notification', label: 'Assigned to Call', page: 'OfficerDispatchQueue', kind: 'assignment', assignment: 'call_assignment' },
  { entity: 'Notification', label: 'Unassigned from Call', page: 'OfficerDispatchQueue', kind: 'assignment', assignment: 'call_unassignment' },
  { entity: 'Notification', label: 'Supervisor Operations', page: 'SupervisorOverview', kind: 'supervisor_task', targeted: 'supervisor_task', supervisorOnly: true },
];

const lowerRoles = user => new Set((user?.additional_roles || []).map(role => String(role).toLowerCase()));
const normalized = value => String(value || '').trim().toLowerCase();
const SUPERVISORY_RANKS = new Set(['sergeant','lieutenant','lt colonel','lieutenant colonel','captain','major','colonel']);
const hasSupervisorAccess = user => {
  const roles = lowerRoles(user);
  return user?.role === 'admin' || normalized(user?.role) === 'supervisor' || user?.is_supervisor === true || roles.has('supervisor') || roles.has('full_access') || SUPERVISORY_RANKS.has(normalized(user?.rank));
};

const canHearPropertyAlerts = user => {
  const roles=lowerRoles(user);
  if(['client','student','visitor'].includes(normalized(user?.user_type))||['client','student','visitor'].some(role=>roles.has(role)))return false;
  return ['admin','officer','supervisor','dispatch'].includes(normalized(user?.role))
    || ['officer','supervisor','dispatch','cad_access','full_access'].some(role=>roles.has(role))
    || Boolean(user?.dispatch_role) || user?.is_supervisor===true;
};

export function CadAudioToggle() {
  const [audioEnabled, setAudioEnabled] = useState(() => isVoiceEnabled());

  const toggleAudio = () => {
    const enabled = !audioEnabled;
    setVoiceEnabled(enabled);
    setAudioEnabled(enabled);
    if (!enabled) stopVoice();
  };

  return (
    <button
      type="button"
      onClick={toggleAudio}
      aria-pressed={!audioEnabled}
      aria-label={audioEnabled ? 'Enable CAD quiet mode' : 'Disable CAD quiet mode'}
      title={audioEnabled ? 'CAD audio is on — tap for quiet mode' : 'Quiet mode is on — tap to enable CAD audio'}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-slate-950/95 p-0 text-xs font-bold text-white shadow-sm transition hover:bg-slate-900 xl:h-auto xl:w-auto xl:gap-2 xl:px-3 xl:py-2"
    >
      {audioEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-amber-300" />}
      <span className="hidden xl:inline">{audioEnabled ? 'Audio on' : 'Quiet'}</span>
    </button>
  );
}

const LOCAL_CLAIM_TTL_MS = 6 * 60 * 60 * 1000;
const LIVE_PROPERTY_ALERT_MAX_AGE_MS = 3 * 60 * 1000;
const PROPERTY_RECOVERY_MAX_AGE_MS = 60 * 60 * 1000;
const localAnnouncementClaims = new Map();

function localClaimKey(eventKey) {
  return `bps:cad-audio-claim:${String(eventKey || '').slice(0, 240)}`;
}

function hasLocalAnnouncementClaim(eventKey) {
  if (!eventKey) return false;
  const memoryAt = Number(localAnnouncementClaims.get(eventKey) || 0);
  if (memoryAt && Date.now() - memoryAt < LOCAL_CLAIM_TTL_MS) return true;
  try {
    const storedAt = Number(localStorage.getItem(localClaimKey(eventKey)) || 0);
    if (storedAt && Date.now() - storedAt < LOCAL_CLAIM_TTL_MS) {
      localAnnouncementClaims.set(eventKey, storedAt);
      return true;
    }
  } catch {}
  return false;
}

function rememberLocalAnnouncementClaim(eventKey) {
  if (!eventKey) return;
  const at = Date.now();
  localAnnouncementClaims.set(eventKey, at);
  try { localStorage.setItem(localClaimKey(eventKey), String(at)); } catch {}
}

function speakNotification(text, options = {}) {
  const { rate = 0.82, pitch = 0.68, dedupeMs = 1800, force = false, ...rest } = options;
  return announceVoice(text, {
    ...rest,
    rate,
    pitch,
    dedupeMs,
    force,
  });
}

async function claimAnnouncementEvent(data) {
  const eventKey = String(data?.event_key || '');
  if (eventKey && hasLocalAnnouncementClaim(eventKey)) {
    return { claimed: false, local_duplicate: true };
  }
  const claim = async () => {
    // This must happen *inside* the cross-tab Web Lock: the earlier fast-path
    // local check occurred before the lock and allowed a second queued claim.
    if(eventKey&&hasLocalAnnouncementClaim(eventKey))return {claimed:false,local_duplicate:true};
    const response = await base44.functions.invoke('claimCadAnnouncement', {
      ...data,
      device_id: navigator.userAgent.slice(0, 250),
    });
    const payload = response?.data || response || {};
    if (payload.error) throw new Error(payload.error);
    if (eventKey && payload.claimed) rememberLocalAnnouncementClaim(eventKey);
    return payload;
  };
  if (navigator?.locks?.request) {
    return navigator.locks.request(`bps-cad-audio:${data.event_key}`, claim);
  }
  return claim();
}

async function finalizeAnnouncementEvent(claim, eventKey, state, error = '') {
  if (!claim?.receipt?.id) return;
  await base44.functions.invoke('claimCadAnnouncement', {
    action: 'finalize',
    receipt_id: claim.receipt.id,
    event_key: eventKey,
    state,
    error,
  }).catch(() => null);
  if (state === 'blocked' || state === 'failed') {
    localAnnouncementClaims.delete(eventKey);
    try { localStorage.removeItem(localClaimKey(eventKey)); } catch {}
  }
}

function bannerText(source, record) {
  if (source.kind === 'mention') {
    return {
      sender: record.sender_name || 'Black Point User',
      message: record.message || 'You were mentioned in a chat.',
    };
  }
  if (source.kind === 'announcement') {
    return {
      sender: record.author_name || record.created_by || 'Black Point Protection',
      message: [record.title, record.message || record.body || record.content].filter(Boolean).join(' — ') || 'A new announcement was posted.',
    };
  }
  if (source.kind === 'property') {
    const location = record.callLocation || record.propertyName || '';
    return {
      sender: record.propertyName || 'Monitored property',
      message: [record.callIncident || 'New call for service', location, record.description].filter(Boolean).join(' — '),
    };
  }
  if (source.kind === 'assignment') {
    return {
      sender: record.source_name || 'Dispatch',
      message: record.message || record.title || 'A call assignment changed.',
    };
  }
  if (source.kind === 'supervisor_task') {
    return {
      sender: record.source_name || 'Supervisor Operations',
      message: record.message || record.title || 'A supervisor task requires attention.',
    };
  }
  return {
    sender: record.sender_name || record.created_by || 'Black Point User',
    message: record.message || record.body || record.content || record.description || 'You received a new message.',
  };
}

function boloSummary(record) {
  const party=record?.parties?.[0]||{},vehicle=record?.vehicles?.[0]||{};
  const reference=String(record?.bolo_number||record?.linked_call_number||'').replace(/\D/g,'').slice(-5);
  const origin=record?.issuing_agency||record?.source_agency||record?.agency||record?.source_name||record?.issued_by||record?.issued_by_name||record?.issuing_officer_name||record?.created_by_name||record?.officer_name||'BlackPoint Pathfinder';
  const vehicleText=[vehicle.year||record?.vehicle_year,vehicle.color||record?.vehicle_color,vehicle.make||record?.vehicle_make,vehicle.model||record?.vehicle_model].filter(Boolean).join(' ');
  return [reference&&'BOLO '+reference,'Issued by '+origin,record?.title,party.name||record?.subject_name,vehicleText&&'Vehicle '+vehicleText,(vehicle.plate||record?.vehicle_plate)&&'Plate '+(vehicle.plate||record.vehicle_plate),record?.last_known_location&&'Last known location '+record.last_known_location,record?.description||record?.summary||record?.details,record?.officer_safety_notes].filter(Boolean).join('. ');
}

const HIDDEN_EXISTING_CALL_STATUSES = new Set(['cleared', 'cancelled', 'canceled', 'closed', 'completed', 'resolved']);

function callStatusKey(value) {
  return normalized(value).replace(/[\s_-]+/g, '');
}

function propertyCallSummary(alert, call = {}) {
  const incident = cleanIncident({ ...call, incident: call.incident || alert?.callIncident || '', agency: call.agency || alert?.agency || '' });
  const address = call.location || alert?.callLocation || 'Address unavailable';
  const details = [
    `${incident}`,
    `At ${address}`,
    call.priority && `Priority ${call.priority}`,
    call.status && `Status ${call.status}`,
    alert?.propertyName && `Property ${alert.propertyName}`,
    call.cross_street && `Cross street ${call.cross_street}`,
    call.landmark && `Landmark ${call.landmark}`,
    call.agency && `Agency ${call.agency}`,
    resolveCallZone(call) && `Zone ${resolveCallZone(call)}`,
    (call.agency_cad_number || call.bps_reference || call.call_id) && `Call reference ${call.agency_cad_number || call.bps_reference || call.call_id}`,
    call.hazards && `Known hazards ${call.hazards}`,
    call.description && call.description !== `${call.incident} at ${call.location}` && `Additional information ${call.description}`,
  ].filter(Boolean);
  return details.join('. ');
}

function BannerIcon({ kind }) {
  if (kind === 'property' || kind === 'bolo' || kind === 'assignment' || kind === 'supervisor_task') return <Siren className="h-5 w-5 text-red-200" />;
  if (kind === 'announcement') return <Bell className="h-5 w-5 text-amber-200" />;
  if (kind === 'mention') return <Bell className="h-5 w-5 animate-pulse text-fuchsia-200" />;
  return <MessageCircle className="h-5 w-5 text-blue-200" />;
}

export default function GlobalMessageBanner({ user }) {
  const navigate = useNavigate();
  // Refresh establishes a silent baseline; only events created after this page
  // opened may enter automatic audio. Search-result speech is independent.
  const audioStartedAt = useRef(Date.now());
  const isLiveAudioEvent = record => {
    const at = parseCadUtcTime(record?.created_date);
    return Number.isFinite(at) && at >= audioStartedAt.current;
  };
  const [banners, setBanners] = useState([]);
  const [voiceWarning, setVoiceWarning] = useState(null);
  const audioSettings = useRef({ enabled: true, volume: 1, voice_profile: 'american_ai', enabled_event_types: [] });
  const knownIds = useRef(new Set());
  const recentFingerprints = useRef(new Map());
  const timers = useRef(new Map());
  const announcedPropertyCallStatuses = useRef(new Map());
  const announcedPropertySpeech = useRef(new Set());
  const announcedBoloSpeech = useRef(new Set());

  useEffect(() => {
    const onVoiceBlocked = event => setVoiceWarning(event?.detail?.reason || 'Audio playback was blocked by this browser.');
    const onVoiceStarted = () => setVoiceWarning(null);
    const unlock=()=>{void unlockPropertyAudio();};
    window.addEventListener('pointerdown',unlock,true);
    window.addEventListener('keydown',unlock,true);
    window.addEventListener('bps-voice-blocked', onVoiceBlocked);
    window.addEventListener('bps-voice-started', onVoiceStarted);
    return () => {
      window.removeEventListener('pointerdown',unlock,true);
      window.removeEventListener('keydown',unlock,true);
      window.removeEventListener('bps-voice-blocked', onVoiceBlocked);
      window.removeEventListener('bps-voice-started', onVoiceStarted);
    };
  }, []);

  const operational=hasOperationalAccess(user);
  useEffect(() => {
    if(!operational)return;
    let active = true;
    const applySettings = record => {
      if (!record || !active) return;
      audioSettings.current = { ...audioSettings.current, ...record };
      setVoiceRuntimeConfig({ volume: audioSettings.current.volume, voiceProfile: audioSettings.current.voice_profile });
    };
    base44.entities.CadAudioSettings.filter({ settings_key: 'global' }, '-updated_date', 1)
      .then(rows => applySettings(rows?.[0]))
      .catch(() => null);
    const unsubscribe = base44.entities.CadAudioSettings.subscribe(event => {
      if ((event?.type === 'create' || event?.type === 'update') && event.data?.settings_key === 'global') applySettings(event.data);
    });
    return () => {
      active = false;
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [operational]);

  useEffect(() => {
    if (!user?.id && !user?.email) return undefined;
    let active = true;

    const roles = lowerRoles(user);
    const myIds = [user.id, user.email].filter(Boolean).map(normalized);
    const unsubscribers = [];

    const visibleDirectMessage = message => {
      const recipient = normalized(message.recipient_id || message.recipient_email || message.to);
      const sender = normalized(message.sender_id || message.sender_email || message.created_by);
      if (myIds.includes(sender)) return false;
      return recipient === 'company'
        || recipient === 'all'
        || recipient === '*'
        || myIds.includes(recipient)
        || (recipient === 'dispatch' && (user.role === 'admin' || user.role === 'dispatch' || roles.has('cad_access')));
    };

    const showBanner = (source, record, options = {}) => {
      const allowAudio = options.allowAudio !== false && isLiveAudioEvent(record);
      if (!record?.id) return;
      if (source.kind === 'announcement' && getLocalReadAnnouncementIds(user.email).has(String(record.id))) return;
      if(source.entity==='Notification'&&((record.is_read===true&&record.source_name!=='CAD Welfare')||record.is_dismissed===true||record.dismissed_at||readSavedDismissals(user.email).has(String(record.id))||Date.parse(record.created_date)<Date.parse(departmentNoticeCutoff())))return;
      if (source.sourceName && record.source_name !== source.sourceName) return;
      const senderIdentity = normalized(record.created_by_id || record.sender_user_id || record.sender_id || record.sender_email || record.created_by);
      const isOwnRecord = myIds.includes(senderIdentity);
      if (isOwnRecord && !source.targeted) return;
      if (source.direct && !visibleDirectMessage(record)) return;
      if (source.mention && normalized(record.recipient_email) !== normalized(user.email)) return;
      if (source.assignment && (record.type !== source.assignment || normalized(record.recipient_email) !== normalized(user.email))) return;
      if (source.targeted && (record.type !== source.targeted || normalized(record.recipient_email) !== normalized(user.email))) return;
      if (source.kind === 'announcement' && record.audience === 'supervisors' && user.role !== 'admin' && !roles.has('supervisor')) return;

      const key = `${source.entity}:${record.id}`;
      if (knownIds.current.has(key)) return;
      knownIds.current.add(key);

      const fingerprint = `${senderIdentity}:${normalized(record.message || record.body || record.content)}`;
      const lastSeen = recentFingerprints.current.get(fingerprint);
      const duplicate = Boolean(fingerprint && lastSeen && Date.now() - lastSeen < 5000);
      if (duplicate && !source.mention) return;
      if (source.mention) {
        setBanners(current => current.filter(entry => entry.fingerprint !== fingerprint));
      }
      recentFingerprints.current.set(fingerprint, Date.now());
      window.setTimeout(() => recentFingerprints.current.delete(fingerprint), 5000);

      const isWelfareNotification = source.kind === 'assignment' && record.source_name === 'CAD Welfare';
      const isSupervisorTask = source.kind === 'supervisor_task' && record.type === 'supervisor_task';
      const createdAt = new Date(record.created_date || Date.now()).getTime();
      const freshForAudio = Number.isFinite(createdAt) && Date.now() - createdAt <= 5 * 60 * 1000;
      // Retired daily-report announcement path: the task still appears on the
      // Supervisor Operations board, but never as a blocking banner or voice
      // announcement for each missing report.
      if (isSupervisorTask && String(record.task_key || '').startsWith('missing-report-')) return;
      const targetPage = source.assignment || isWelfareNotification
        ? 'OfficerDispatchQueue'
        : isSupervisorTask
          ? 'SupervisorOverview'
          : source.targeted && record.source_name === 'Automatic Property Dispatch'
            ? 'DispatchCenter'
            : (record.page || source.page);

      if (!duplicate) {
        if (source.kind === 'message' && source.direct) {
          // Use concise CAD radio wording and the shared dispatch voice only for
          // genuinely new realtime messages, never for recovery/history loads.
          if (allowAudio) speakNotification('Dispatch message received. Check your mobile data terminal.', { rate: 0.82, pitch: 0.68 });
        } else if (isSupervisorTask && freshForAudio && allowAudio) {
          const settings = audioSettings.current;
          const enabledTypes = Array.isArray(settings.enabled_event_types) ? settings.enabled_event_types : [];
          const taskAudioEnabled = settings.enabled !== false && (!enabledTypes.length || enabledTypes.includes('supervisor_task'));
          if (taskAudioEnabled) {
            const eventKey = record.event_key || `supervisor-task:${record.task_key || record.id}`;
            void (async () => {
              const claim = await claimAnnouncementEvent({
                event_key: eventKey,
                event_id: record.id,
                event_type: 'supervisor_task',
              }).catch(error => ({ claimed: false, error }));
              if (!claim?.claimed) return;
              const accepted = speakNotification(
                record.announcement_text || `Attention supervisor. ${record.message || record.title || 'A supervisor task requires your attention.'}`,
                {
                  dedupeMs: 5000,
                  eventId: eventKey,
                  priority: record.priority === 'critical' ? 'critical' : 'high',
                  volume: settings.volume,
                  voiceProfile: settings.voice_profile,
                },
              );
              await finalizeAnnouncementEvent(claim, eventKey, accepted ? 'played' : (isVoiceEnabled() ? 'blocked' : 'quiet'));
            })();
          }
        } else if (source.kind === 'assignment') {
          // The durable CallStatusLog event owns assignment speech. This targeted
          // notification remains visual so the officer receives the assignment
          // without creating a second competing announcement.
        }
        // Ordinary messages, announcements, mentions and recovery records are
        // visual-only. They previously shared the generic chime and could sound
        // like a random beep with no urgent CAD event on screen.
        window.dispatchEvent(new CustomEvent('bps-unread-notification', {
          detail: { page: targetPage, key },
        }));
      }

      const text = bannerText(source, record);
      const banner = {
        id: key,
        title: (source.kind === 'assignment' || isSupervisorTask) ? (record.title || source.label) : source.label,
        page: targetPage,
        kind: source.kind,
        // Supervisor task cards are urgent but should not sit over the workspace
        // indefinitely. The durable task remains on Supervisor Operations after
        // this visual alert auto-closes or the user dismisses it.
        persistent: Boolean(source.mention || source.kind === 'announcement' || isWelfareNotification || source.sourceName === 'Platoon Command'),
        recordId: (source.mention || source.kind === 'announcement') ? record.id : null,
        notificationId: (source.assignment || isWelfareNotification || isSupervisorTask || source.sourceName === 'Platoon Command') ? record.id : null,
        relatedId: isWelfareNotification ? String(record.related_id || '') : '',
        callId: source.assignment&&!isWelfareNotification?String(record.related_id||''):'',
        fingerprint,
        sender: text.sender,
        photo: record.sender_photo_url || '',
        message: text.message,
      };

      setBanners(current => current.some(entry=>entry.id===banner.id)?current:[...current.slice(-4), banner]);
      if (!banner.persistent) {
        const timer = window.setTimeout(() => {
          setBanners(current => current.filter(entry => entry.id !== key));
          timers.current.delete(key);
          // The floating supervisor card is only the attention surface. Once it
          // times out, acknowledge that notification so a refresh cannot bring
          // the same red card back; the open task itself remains on the board.
          if (isSupervisorTask && record?.id) {
            base44.entities.Notification.update(record.id, {
              is_read: true,
              acknowledged_at: new Date().toISOString(),
            }).catch(() => null);
          }
        }, 20000);
        timers.current.set(key, timer);
      }
    };

    // BOLOs use their own global alert path because they must notify every
    // authorized user, including the person who issued the BOLO.
    const showBolo = async (record, options = {}) => {
      const allowAudio = options.allowAudio !== false && isLiveAudioEvent({...record,created_date:record?.updated_date||record?.created_date});
      if (!record?.id || record.status !== 'active') return;
      const version = record.updated_date || record.created_date || 'active';
      const key = `BOLOAlert:${record.id}:${version}`;
      if (knownIds.current.has(key)) return;
      knownIds.current.add(key);

      const summary = boloSummary(record);
      const speechKey = `bolo:${record.id}:${version}`;
      if (allowAudio && !announcedBoloSpeech.current.has(speechKey)) {
        const claim = await claimAnnouncementEvent({
          event_key: speechKey,
          event_id: record.id,
          cad_number: record.linked_call_number || record.bolo_number || '',
          event_type: 'bolo_published',
        }).catch(error => ({ claimed: false, error }));
        if (claim?.claimed) {
          announcedBoloSpeech.current.add(speechKey);
          const announcement = `Attention all units. ${String(record.priority || 'medium')} priority BOLO. ${summary}`;
          const accepted = speakNotification(announcement, {
            dedupeMs: 6000,
            eventId: speechKey,
            priority: record.priority === 'critical' ? 'critical' : 'high',
            volume: audioSettings.current.volume,
            voiceProfile: audioSettings.current.voice_profile,
          });
          await finalizeAnnouncementEvent(claim, speechKey, accepted ? 'played' : (isVoiceEnabled() ? 'blocked' : 'quiet'));
        }
      }
      window.dispatchEvent(new CustomEvent('bps-unread-notification', {
        detail: { page: 'BOLOAlerts', key },
      }));

      const banner = {
        id: key,
        title: 'BE ON THE LOOKOUT',
        page: 'BOLOAlerts',
        kind: 'bolo',
        persistent: false,
        recordId: record.id,
        fingerprint: key,
        sender: `${String(record.priority || 'medium').toUpperCase()} PRIORITY${record.bolo_number ? ` · ${record.bolo_number}` : ''}`,
        photo: record.photo_urls?.[0] || '',
        message: summary,
      };
      setBanners(current => current.some(entry=>entry.id===banner.id)?current:[...current.slice(-4), banner]);
      const timer = window.setTimeout(() => {
        setBanners(current => current.filter(entry => entry.id !== key));
        timers.current.delete(key);
      }, 30000);
      timers.current.set(key, timer);
    };

    const activeMonitoredPropertyForAlert = async record => {
      if (!record?.callId || !record?.propertyId) return null;
      const location = await base44.entities.Location.get(record.propertyId).catch(() => null);
      if (!location || location.active === false || location.property_monitoring_enabled !== true) return null;
      return location;
    };

    // This prelude is part of the existing claimed speech item, not a second
    // realtime listener. Check the current punch at playback so clock-out/post
    // changes are respected even while another announcement is speaking.
    const propertyHornPrelude = ({ propertyId, callId }) => async (isCurrent, hornCompleted = false) => {
      if (!active || !isCurrent()) return false;
      // The horn is restricted to an officer clocked in at this monitored site.
      // The *voice announcement itself* must NOT depend on this lookup: failure
      // to load duty records, GPS, or a property must never mute a CAD event.
      if (hornCompleted) return true;
      try {
        if (getBase44RequestHealth().criticalRetryAt) return active && isCurrent();
        const eligible = await withRequestTimeout((async () => {
          let id = propertyId;
          if (!id && callId) {
            const alerts = await base44.entities.PropertyAlert.filter({ callId }, '-created_date', 10);
            id = alerts.find(row => row.is_test !== true && !['resolved','false_alarm','test','inactive','closed'].includes(normalized(row.lifecycle_status)))?.propertyId;
          }
          if (!id || id === 'public-helpme') return false;
          const property = await base44.entities.Location.get(id);
          return mayReceivePropertyAlarm(base44,user,property,{fresh:true});
        })(), 2500, 'Property horn eligibility');
        if (eligible && active && isCurrent()) await playPropertyHorn(() => active && isCurrent());
      } catch (error) {
        console.warn('Property horn unavailable; CAD voice will proceed:', error?.message);
      }
      return active && isCurrent();
    };

    const showPropertyCall = async (record, options = {}) => {
      const allowAudio = options.allowAudio !== false && (isLiveAudioEvent(record) || options.recovery===true) && canHearPropertyAlerts(user);
      if (!record?.id) return;
      if (record?.is_test === true || ['resolved', 'false_alarm', 'test', 'inactive', 'closed'].includes(normalized(record.lifecycle_status))) return;
      const key = `PropertyAlert:${record.id}`;
      if (knownIds.current.has(key) && (!allowAudio || announcedPropertySpeech.current.has(`property-alert:${record.id}:created`))) return;
      const alertCreatedAt = parseCadUtcTime(record.created_date);
      // Both the detection age and upstream received time must be timely.
      const liveReferenceAt = alertCreatedAt;
      const liveAgeMs = Date.now() - liveReferenceAt;
      const isFreshLivePropertyAlert = Number.isFinite(liveReferenceAt)
        && liveAgeMs >= 0
        && (liveAgeMs <= LIVE_PROPERTY_ALERT_MAX_AGE_MS || (options.recovery===true && liveAgeMs <= PROPERTY_RECOVERY_MAX_AGE_MS));
      if (!isFreshLivePropertyAlert || !propertyAlertIsCurrentlyFresh(record)) {
        // Historical or late upstream calls stay visible in CAD without replaying audio.
        knownIds.current.add(key);
        return;
      }

      // A freshly-created PropertyAlert is emitted only after the backend has
      // verified that the CAD call is inside an active monitored property. Use
      // that verified snapshot immediately instead of blocking speech on several
      // follow-up network reads. Recovery/update events keep the conservative
      // lookup path below so stale history can never replay as a live call.
      const realtimeCreate = options.realtimeCreate === true || (options.recovery===true&&liveAgeMs<=LIVE_PROPERTY_ALERT_MAX_AGE_MS);
      if (realtimeCreate && record.callId && record.propertyId && record.propertyName && record.callIncident) {
        const callKey = String(record.callId);
        const currentStatus = callStatusKey(record.callStatus || 'new');
        if (HIDDEN_EXISTING_CALL_STATUSES.has(normalized(record.callStatus))) return;
        if (announcedPropertyCallStatuses.current.get(callKey) === currentStatus && (!allowAudio || announcedPropertySpeech.current.has(`property-alert:${record.id}:created`))) return;

        // Normalize every initial delivery path to the same call identity.
        // PropertyAlert realtime and CallStatusLog are two delivery paths for ONE
        // announcement; whichever arrives first claims it and the other becomes
        // a fallback instead of producing duplicate speech.
        const propertyEventKey = `property-alert:${record.id}:created`;
        const cadNumber = String(record.cadNumber || '');
        const announcementText = initialCallVoice({incident:record.callIncident,location:record.callLocation,priority:record.callPriority,status:record.callStatus,agency:record.callAgency,zone:resolveCallZone(record),cad_number:cadNumber},record.propertyName||'monitored property');

        // The verified live alert already grants visibility. Duty lookups only
        // control the optional on-post horn, never the spoken alert.
        if(options.recovery===true && user.email){
          const prior=await base44.entities.PropertyAlertReceipt.filter({user_email:normalized(user.email)},'-dismissed_at',100).catch(()=>null);
          if(!prior||prior.some(row=>String(row.call_id)===callKey && String(row.property_id)===String(record.propertyId)))return;
        }
        if (allowAudio && !announcedPropertySpeech.current.has(propertyEventKey)) {
          const settings = audioSettings.current;
          const enabledTypes = Array.isArray(settings.enabled_event_types) ? settings.enabled_event_types : [];
          const propertyAudioEnabled = settings.enabled !== false && (!enabledTypes.length || enabledTypes.includes('property_alert'));
          if (propertyAudioEnabled) {
            void (async () => {
              const claim = await claimAnnouncementEvent({
                event_key: propertyEventKey,
                event_id: record.id,
                cad_number: cadNumber,
                event_type: 'property_alert',
              }).catch(error => ({ claimed: false, error }));
              if (!claim?.claimed) return;
              announcedPropertySpeech.current.add(propertyEventKey);
              const accepted = await announceVoiceAsync(announcementText, {
                managedRecovery:true,
                beforeSpeech: propertyHornPrelude({ propertyId: record.propertyId, callId: record.callId }),
                dedupeMs: 6000,
                eventId: propertyEventKey,
                priority: 'critical',
                // Verified monitored-property calls are mandatory operational
                // traffic when global property-alert audio is enabled. A stale
                // device-local quiet flag must not silently suppress the call.
                force: true,
                volume: settings.volume,
                voiceProfile: settings.voice_profile,
              });
              await finalizeAnnouncementEvent(
                claim,
                propertyEventKey,
                accepted ? 'played' : 'blocked',
              );
              if(!accepted)announcedPropertySpeech.current.delete(propertyEventKey);
            })();
          }
        }

        announcedPropertyCallStatuses.current.set(callKey, currentStatus);
        knownIds.current.add(key);
        window.dispatchEvent(new CustomEvent('bps-unread-notification', {
          detail: { page: 'CommandDashboard', key },
        }));
        const banner = {
          id: key,
          title: 'ACTIVE CALL FOR SERVICE',
          page: 'CommandDashboard',
          callId:callKey,
          kind: 'property',
          persistent: false,
          recordId: record.id,
          fingerprint: key,
          sender: record.propertyName || 'Monitored Property',
          photo: '',
          message: `${record.callIncident || 'Call for service'} · ${record.callLocation || record.propertyName || 'Monitored property'}`,
          propertyAcknowledgement: {
            alert_id: record.id,
            call_id: callKey,
            property_id: record.propertyId,
            event_key: propertyEventKey,
          },
        };
        setBanners(current => current.some(entry=>entry.id===banner.id)?current:[...current.slice(-4), banner]);
        const timer = window.setTimeout(() => {
          setBanners(current => current.filter(entry => entry.id !== key));
          timers.current.delete(key);
        }, 30000);
        timers.current.set(key, timer);
        return;
      }

      const sharedCall = readSharedActiveCalls().find(call => String(call.id)===String(record.callId));
      const call = sharedCall || (!options.recovery && record.callId
        ? await base44.entities.DispatchCall.get(record.callId).catch(() => null)
        : null);
      // Property-call speech is allowlisted by an active Property Monitoring site.
      // Never announce an orphaned/stale alert or a call for a disabled property.
      const monitoredProperty = await activeMonitoredPropertyForAlert(record);
      // Canceled calls may announce once through the live status-change listener,
      // but they must never be replayed or displayed as an existing active call.
      if (!call || !monitoredProperty || HIDDEN_EXISTING_CALL_STATUSES.has(normalized(call.status))) return;

      // PropertyAlert can contain duplicate rows for the same CAD call/property.
      // Announce once per call+status, regardless of how many alert rows arrive.
      const callKey = String(call.id || record.callId);
      const currentStatus = callStatusKey(call.status || 'new');
      if (announcedPropertyCallStatuses.current.get(callKey) === currentStatus && (!allowAudio || announcedPropertySpeech.current.has(`property-alert:${record.id}:created`))) return;

      const summary = propertyCallSummary(record, call);
      const propertyEventKey = `property-alert:${record.id}:created`;
      const email = normalized(user.email);
      const receipts = email
        ? await base44.entities.PropertyAlertReceipt.filter({user_email:email}, '-dismissed_at', 100).catch(() => null)
        : [];
      if (!receipts) return;
      const priorAcknowledgements = receipts.filter(row => row.event_key===propertyEventKey
        || String(row.call_id)===callKey && String(row.property_id)===String(record.propertyId));
      if (priorAcknowledgements?.length) {
        announcedPropertyCallStatuses.current.set(callKey, currentStatus);
        knownIds.current.add(key);
        return;
      }

      // PropertyAlert is the authoritative audio owner for monitored-property
      // calls. Relying on a separate CallStatusLog subscription caused missed
      // speech whenever that log row was created before this browser subscribed.
      // Claim the canonical property+call+status event so multiple tabs/devices
      // still speak it only once for this user.
      if (allowAudio && !announcedPropertySpeech.current.has(propertyEventKey)) {
        const settings = audioSettings.current;
        const enabledTypes = Array.isArray(settings.enabled_event_types) ? settings.enabled_event_types : [];
        const propertyAudioEnabled = settings.enabled !== false && (!enabledTypes.length || enabledTypes.includes('property_alert'));
        const cadNumber = call.agency_cad_number || call.bps_reference || call.call_id || call.id || '';
        const announcementText = initialCallVoice({...call,zone:resolveCallZone(call),incident:cleanIncident(call)||call.incident,location:call.location||monitoredProperty.address,cad_number:cadNumber},monitoredProperty.site_name||monitoredProperty.address||record.propertyName||'monitored property');
        if (!propertyAudioEnabled) {
          announcedPropertyCallStatuses.current.set(callKey, currentStatus);
          knownIds.current.add(key);
          return;
        }
        const claim = await claimAnnouncementEvent({
          event_key: propertyEventKey,
          event_id: record.id,
          cad_number: String(cadNumber),
          event_type: 'property_alert',
        }).catch(error => ({ claimed: false, error }));
        if (claim?.claimed) {
          announcedPropertySpeech.current.add(propertyEventKey);
          const accepted = await announceVoiceAsync(announcementText, {
            managedRecovery:true,
                beforeSpeech: propertyHornPrelude({ propertyId: record.propertyId, callId: record.callId }),
            dedupeMs: 6000,
            eventId: propertyEventKey,
            priority: 'critical',
            force: true,
            volume: audioSettings.current.volume,
            voiceProfile: audioSettings.current.voice_profile,
          });
          await finalizeAnnouncementEvent(claim, propertyEventKey, accepted ? 'played' : 'blocked');
          if(!accepted)announcedPropertySpeech.current.delete(propertyEventKey);
        }
      }

      announcedPropertyCallStatuses.current.set(callKey, currentStatus);
      knownIds.current.add(key);
      window.dispatchEvent(new CustomEvent('bps-unread-notification', {
        detail: { page: 'CommandDashboard', key },
      }));

      const banner = {
        id: key,
        title: 'ACTIVE CALL FOR SERVICE',
        page: 'CommandDashboard',
        callId:callKey,
        kind: 'property',
        persistent: false,
        recordId: record.id,
        fingerprint: key,
        sender: record.propertyName || 'Monitored Property',
        photo: '',
        message: summary,
        propertyAcknowledgement: {
          alert_id: record.id,
          call_id: callKey,
          property_id: record.propertyId,
          event_key: propertyEventKey,
        },
      };
      setBanners(current => current.some(entry=>entry.id===banner.id)?current:[...current.slice(-4), banner]);
      const timer = window.setTimeout(() => {
        setBanners(current => current.filter(entry => entry.id !== key));
        timers.current.delete(key);
      }, 30000);
      timers.current.set(key, timer);
    };

    try {
      if(operational){
      // CallStatusLog is the durable source of verified transition events. A raw
      // DispatchCall fetch/update is never enough to create speech.
      const cadAuthorized = allowedCenters(user).some(center=>['admin','dispatch','cad','supervisor'].includes(center));

      const showCadAnnouncementEvent = async incoming => {
        // All initial delivery paths share one identity, even duplicate property rows.
        const initial = ['property_alert', 'new_call', 'priority_call'].includes(incoming?.event_type);
        // The monitored-property horn + address announcement is distinct from
        // a general new-call notification. Never let a generic CAD receipt
        // consume a property alert's per-user speech entitlement.
        const record = incoming?.event_type === 'property_alert'
          ? incoming
          : initial && incoming?.call_id
            ? { ...incoming, event_key: `call:${incoming.call_id}:initial` }
            : incoming;
        if (!record?.id || !record?.event_key || !record?.announcement_text || shouldSuppressCadVoiceLog(record) || record.audio_enabled === false || !isLiveAudioEvent(record)) return;
        // BOLOAlert owns its own reliable speech path. Property alerts deliberately
        // remain enabled here as the durable fallback when the raw PropertyAlert
        // realtime create is missed. Both paths share the same claim/event key.
        if (record.event_type === 'bolo_published') return;
        if (record.event_type === 'property_alert') {
          if (!canHearPropertyAlerts(user)) return;
          // Legacy durable logs lack received time; verify the alert before speaking.
          let snapshot=record.call_received_at?{callTime:record.call_received_at,created_date:record.created_date,callStatus:record.new_status}:null;
          if(!snapshot){
            const id=String(record.event_key||'').match(/^property-alert:([^:]+):created$/)?.[1];
            if(!id)return;
            snapshot=await base44.entities.PropertyAlert.get(id).catch(()=>null);
          }
          if(!snapshot||!propertyAlertIsCurrentlyFresh(snapshot))return;
        }
        if (record.sensitive === true && !cadAuthorized) return;
        const settings = audioSettings.current;
        const enabledTypes = Array.isArray(settings.enabled_event_types) ? settings.enabled_event_types : [];
        if (settings.enabled === false || (enabledTypes.length && !['call_updated','unit_acknowledged'].includes(record.event_type) && !enabledTypes.includes(record.event_type)) || (record.event_type==='call_updated'&&settings.call_updates_enabled===false) || (record.event_type==='unit_acknowledged'&&settings.acknowledgement_audio_enabled===false)) return;
        const key = `CallStatusLog:${record.event_key}`;
        if (knownIds.current.has(key)) return;
        const email = normalized(user.email);
        if (!email) return;
        // The durable event is the fallback for the same verified property alert.
        // Duty/GPS reads are reserved for its optional horn prelude.
        const claim = await claimAnnouncementEvent({
          event_key: record.event_key,
          event_id: record.id,
          cad_number: record.cad_number || '',
          event_type: record.event_type || '',
        }).catch(error => ({ claimed: false, error }));
        if (!claim?.claimed) {
          // Existing/local claims are complete. Transient claim errors are NOT
          // marked known so recovery/realtime can try the announcement again.
          if (claim?.not_recipient || claim?.local_duplicate || (!claim?.error && claim?.receipt)) knownIds.current.add(key);
          return;
        }
        // The claimed initial speech item owns its horn; no parallel chime.
        const autoAssignment = record.triggering_action === 'geofenceDispatchAssignment.live'
          && ['unit_dispatched', 'additional_unit'].includes(record.event_type);
        let announcementText = normalizedCadUpdateVoice(record) || claim.announcement_text || record.announcement_text;
        let initialClaim = null;
        const initialKey = record.call_id ? `call:${record.call_id}:initial` : '';
        if (autoAssignment && initialKey && claim.assignment_announcement_text) {
          initialClaim = await claimAnnouncementEvent({
            event_key: initialKey, event_id: record.id,
            event_type: 'property_alert', cad_number: record.cad_number || '',
          }).catch(error => ({ claimed: false, error }));
          // The original property alert is already playing/queued, or was heard.
          // Otherwise this utterance supplies the details followed by assignment.
          if (!initialClaim.claimed && !initialClaim.error)
            announcementText = claim.assignment_announcement_text;
        }
        // Await the speech engine's actual completion. Previously the synchronous
        // enqueue return value was falsely marked 'played' even for silent audio.
        const accepted = await announceVoiceAsync(announcementText, {
          managedRecovery: record.event_type==='property_alert',
          beforeSpeech: (record.event_type==='property_alert' || initialClaim?.claimed)
            ? propertyHornPrelude({ callId: record.call_id }) : undefined,
          dedupeMs: record.event_type === 'property_alert' ? 6000 : 4000,
          eventId: record.event_key,
          // Same priority as the initial property alert: queue after it, never
          // interrupt it or let an ordinary call-update jump between the pair.
          priority: record.event_type === 'property_alert' || autoAssignment ? 'critical' : (record.announcement_priority || 'normal'),
          force: ['property_alert','new_call','priority_call','unit_dispatched','additional_unit'].includes(record.event_type),
          volume: settings.volume,
          voiceProfile: settings.voice_profile,
        });
        await finalizeAnnouncementEvent(
          claim,
          record.event_key,
          accepted ? 'played' : (record.event_type === 'property_alert' ? 'blocked' : (isVoiceEnabled() ? 'blocked' : 'quiet')),
        );
        if (accepted) knownIds.current.add(key);
        if (initialClaim?.claimed) await finalizeAnnouncementEvent(
          initialClaim, initialKey, accepted ? 'played' : (isVoiceEnabled() ? 'blocked' : 'quiet'),
        );
        // Officer distress already has the full-width main emergency banner.
        // Keep this durable event as the one audio owner without drawing the
        // second floating red card shown over the CAD workspace.
        if (record.event_type === 'officer_emergency' && record.triggering_action === 'manageOfficerDistress.activate') return;
        // These events already have a dedicated targeted visual owner (Notification,
        // PropertyAlert, or BOLO). CallStatusLog remains the single durable audio
        // source, but must not create a second visual popup for the same event.
        const externallyRenderedEvents = new Set([
          'bolo_published',
          'welfare_requested',
          'unit_dispatched',
          'additional_unit',
          'property_alert',
        ]);
        if (externallyRenderedEvents.has(record.event_type)) return;
        const banner = {
          id: key,
          title: String(record.event_type || 'CAD STATUS').replaceAll('_', ' ').toUpperCase(),
          page: canAccessDispatchCenter(user)?'DispatchCenter':'CommandDashboard',
          callId:String(record.call_id||''),
          kind: record.announcement_priority === 'emergency' ? 'property' : 'assignment',
          persistent: false,
          recordId: record.id,
          fingerprint: record.event_key,
          sender: record.cad_number ? `CAD ${record.cad_number}` : 'CAD Operations',
          photo: '',
          message: announcementText,
        };
        setBanners(current => current.some(entry=>entry.id===banner.id)?current:[...current.slice(-4), banner]);
        const timer = window.setTimeout(() => {
          setBanners(current => current.filter(entry => entry.id !== key));
          timers.current.delete(key);
        }, 30000);
        timers.current.set(key, timer);
      };

      try {
        const unsubscribe = base44.entities.CallStatusLog.subscribe(event => {
          if (event?.type === 'create') void showCadAnnouncementEvent(event.data);
        });
        if (typeof unsubscribe === 'function') unsubscribers.push(unsubscribe);
      } catch (error) {
        console.warn('CAD audio realtime unavailable; recovery remains active.',error?.message);
      }

      // Recover property announcements missed while subscriptions connected.
      // Do not replay historical CAD activity on login or refresh. The receipt
      // claim is per user/event, so another tab cannot duplicate the audio.
      let audioRecoveryPending=false;
      const recoverCadAudio = async () => {
        if (audioRecoveryPending || !active || document.visibilityState === 'hidden' || navigator.onLine === false || getBase44RequestHealth().criticalRetryAt) return;
        audioRecoveryPending=true;
        try {
          const rows = await base44.entities.CallStatusLog.filter({
            event_type: {$in:['property_alert','unit_dispatched','additional_unit','call_updated','unit_acknowledged','unit_enroute','unit_on_scene','unit_cleared','priority_upgraded','call_cleared','call_cancelled','unit_reassigned','unit_available','welfare_requested','new_call','priority_call']},
            created_date: {$gte:new Date(Math.max(audioStartedAt.current, Math.floor(Date.now()/60_000)*60_000-180_000)).toISOString()},
            audio_enabled: true,
          }, '-created_date', 25);
          for (const record of [...(rows || [])].reverse()) {
            if (!active) break;
            void showCadAnnouncementEvent(record);
          }
        } finally {
          audioRecoveryPending=false;
        }
      };
      void recoverCadAudio().catch(() => null);
      const audioRecoveryTimer=window.setInterval(()=>void recoverCadAudio().catch(()=>null),45_000);
      const resumeCadAudio=()=>void recoverCadAudio().catch(()=>null);
      window.addEventListener('bps:cad-audio-enabled',resumeCadAudio);
      unsubscribers.push(()=>{window.clearInterval(audioRecoveryTimer);window.removeEventListener('bps:cad-audio-enabled',resumeCadAudio);});

      try {
        const unsubscribe = base44.entities.PropertyAlert.subscribe(event => {
          if (!['create', 'update'].includes(event?.type) || !event.data?.id) return;
          void showPropertyCall(event.data, { realtimeCreate: event.type === 'create' });
        });
        if (typeof unsubscribe === 'function') unsubscribers.push(unsubscribe);
      } catch (error) {
        console.warn('Property alert realtime unavailable; recovery remains active.',error?.message);
      }

      // Recover only genuinely fresh property calls. The old six-hour recovery
      // window could announce a call 15+ minutes late after a refresh/reconnect,
      // which made BPSPF sound delayed even though the alert row was old.
      const recoverRecentPropertyCalls = () => {
        const propertyCutoff = Date.now() - PROPERTY_RECOVERY_MAX_AGE_MS;
        return base44.entities.PropertyAlert.list('-created_date', 50).then(records => {
          (records || []).slice().reverse().forEach(record => {
            if (!record?.id) return;

            const created = parseCadUtcTime(record.created_date);
            if (Number.isFinite(created) && created >= propertyCutoff) {
              // A verified property alert arriving during connection is still
              // actionable for a short interval. Claim once, never replay later.
              void showPropertyCall(record, { allowAudio: Date.now()-created <= PROPERTY_RECOVERY_MAX_AGE_MS, recovery:true });
            } else {
              // Old alerts stay available in history but are never replayed as a
              // new live voice/banner event.
              knownIds.current.add(`PropertyAlert:${record.id}`);
            }
          });
        }).catch(() => null);
      };
      void recoverRecentPropertyCalls();
      // Realtime creation owns normal delivery; don't run a full alert-list
      // recovery after every five-second GRAC heartbeat and exhaust Base44.
      let lastPropertyRecoveryAt=Date.now();
      const onCadIngestFinished = () => {
        if (Date.now()-lastPropertyRecoveryAt<60_000 || document.visibilityState==='hidden'
          || navigator.onLine===false || getBase44RequestHealth().criticalRetryAt) return;
        lastPropertyRecoveryAt=Date.now();
        void recoverRecentPropertyCalls();
      };
      const recoveryTimer=window.setInterval(onCadIngestFinished,60000);
      window.addEventListener('online',onCadIngestFinished);
      window.addEventListener('bps-cad-ingest-finished', onCadIngestFinished);
      unsubscribers.push(() => {window.clearInterval(recoveryTimer);window.removeEventListener('online',onCadIngestFinished);window.removeEventListener('bps-cad-ingest-finished',onCadIngestFinished);});

      const boloUnsubscribe = base44.entities.BOLOAlert.subscribe(event => {
        if (!['create', 'update'].includes(event?.type) || !event.data?.id) return;
        void showBolo(event.data);
      });
      if (typeof boloUnsubscribe === 'function') unsubscribers.push(boloUnsubscribe);

      // Recover a BOLO released/updated while realtime was connecting. The
      // announcement claim prevents the same user from hearing the same version
      // repeatedly after a refresh.
      const boloCutoff = Date.now() - 10 * 60 * 1000;
      base44.entities.BOLOAlert.list('-updated_date', 100).then(records => {
        (records || []).slice().reverse().forEach(record => {
          if (!record?.id) return;

          const version = record.updated_date || record.created_date || 'active';
          const changedAt = new Date(version).getTime();
          if (record.status === 'active' && Number.isFinite(changedAt) && changedAt >= boloCutoff) {
            void showBolo(record, { allowAudio: false });
            return;
          }
          knownIds.current.add(`BOLOAlert:${record.id}:${version}`);
          announcedBoloSpeech.current.add(`bolo:${record.id}:${version}`);
        });
      }).catch(() => null);
      }
    } catch (error) {
      console.warn('Unable to subscribe to BOLO alerts:', error?.message);
    }

    const removeDismissedNotices=ids=>{
      const keys=new Set(ids.filter(Boolean).map(id=>'Notification:'+String(id)));
      for(const key of keys)knownIds.current.add(key);
      setBanners(current=>current.filter(entry=>!keys.has(entry.id)));
    };
    const onInboxDismissed=event=>{
      if(normalized(event.detail?.recipientEmail)===normalized(user.email)&&Array.isArray(event.detail?.ids))removeDismissedNotices(event.detail.ids);
    };
    const onSavedDismissals=event=>{if(event.key===dismissalStorageKey(user.email))removeDismissedNotices([...readSavedDismissals(user.email)]);};
    window.addEventListener('storage',onSavedDismissals);
    unsubscribers.push(()=>window.removeEventListener('storage',onSavedDismissals));
    window.addEventListener('bps-notification-dismissed',onInboxDismissed);
    window.addEventListener('bps-notification-read',onInboxDismissed);
    unsubscribers.push(()=>window.removeEventListener('bps-notification-read',onInboxDismissed));
    unsubscribers.push(()=>window.removeEventListener('bps-notification-dismissed',onInboxDismissed));
    for (const source of SOURCES) {
      if(!canAccessPage(user,source.page))continue;
      if (source.supervisorOnly && !hasSupervisorAccess(user)) continue;
      try {
        const unsubscribe = base44.entities[source.entity].subscribe(event => {
          if(source.entity==='Notification'&&event?.type==='update'&&(event.data?.is_dismissed===true||(event.data?.is_read===true&&event.data?.source_name!=='CAD Welfare'))&&normalized(event.data?.recipient_email)===normalized(user.email)){removeDismissedNotices([event.data.id||event.id]);return;}
          if (source.mention && event?.type === 'update' && event.data?.read) {
            setBanners(current => current.filter(entry => entry.id !== `${source.entity}:${event.data.id}`));
            return;
          }
          if (event?.type !== 'create') return;
          showBanner(source, event.data);
        });
        if (typeof unsubscribe === 'function') unsubscribers.push(unsubscribe);
      } catch (error) {
        console.warn(`Unable to subscribe to ${source.entity}:`, error?.message);
      }
    }

    const supervisorTaskSource = SOURCES.find(source => source.targeted === 'supervisor_task');
    if (supervisorTaskSource && user.email && hasSupervisorAccess(user)) {
      const onSupervisorTasksSynced = event => {
        const assigned = Array.isArray(event?.detail?.assigned_tasks) ? event.detail.assigned_tasks : [];
        assigned.forEach(task => {
          if (!task?.alert_notification_id || String(task.source_kind || '').toLowerCase() === 'missing_report') return;
          showBanner(supervisorTaskSource, {
            id: task.alert_notification_id,
            type: 'supervisor_task',
            recipient_email: normalized(user.email),
            title: task.title || 'Supervisor Operations',
            message: [task.person, task.detail].filter(Boolean).join(' · '),
            priority: task.priority || 'high',
            source_name: 'Supervisor Operations',
            task_key: task.task_key,
            event_key: task.event_key || `supervisor-task:${task.task_key || task.alert_notification_id}`,
            announcement_text: task.announcement_text || `Attention supervisor. ${task.title || 'A supervisor task requires your attention.'}`,
            created_date: new Date().toISOString(),
            is_read: false,
          });
        });
      };
      window.addEventListener('bps-supervisor-tasks-synced', onSupervisorTasksSynced);
      unsubscribers.push(() => window.removeEventListener('bps-supervisor-tasks-synced', onSupervisorTasksSynced));
      base44.entities.Notification.filter({
        recipient_email: normalized(user.email),
        type: 'supervisor_task',
        is_read: false,
      }, '-created_date', 50)
        .then(records => (records || [])
          .filter(record => {
            const created = parseCadUtcTime(record.created_date);
            // Finished/retired tasks are acknowledged by the supervisor sync;
            // never replay an old task as a blocking red banner on sign-in.
            return Number.isFinite(created) && Date.now() - created <= 15 * 60 * 1000;
          })
          .slice()
          .reverse()
          .forEach(record => showBanner(supervisorTaskSource, record, { allowAudio: false })))
        .catch(() => null);
    }

    const platoonSource = SOURCES.find(source=>source.sourceName==='Platoon Command');
    if (platoonSource && user.email) {
      base44.entities.Notification.filter({recipient_email:normalized(user.email),type:'system_issue',source_name:'Platoon Command',is_read:false},'-created_date',50)
        .then(records=>(records||[]).reverse().forEach(record=>{if(active)showBanner(platoonSource,record,{allowAudio:false});})).catch(()=>null);
    }

    const welfareSource = SOURCES.find(source => source.assignment === 'call_assignment');
    if (welfareSource && user.email) {
      Promise.all([
        base44.entities.Notification.filter({ recipient_email: normalized(user.email), type: 'call_assignment', is_read: false }, '-created_date', 50),
        base44.entities.OfficerWelfareCheck.filter({ officer_email: normalized(user.email), status: 'pending' }, '-requested_at', 50),
      ]).then(([notifications, pendingChecks]) => {
        const pendingIds = new Set((pendingChecks || []).map(check => String(check.id)));
        (notifications || [])
          .filter(record => record.source_name === 'CAD Welfare' && pendingIds.has(String(record.related_id || '')))
          .slice()
          .reverse()
          .forEach(record => showBanner(welfareSource, record, { allowAudio: false }));
      }).catch(() => null);

      try {
        const welfareUnsubscribe = base44.entities.OfficerWelfareCheck.subscribe(event => {
          if (event?.type !== 'update' || normalized(event.data?.officer_email) !== normalized(user.email)) return;
          if (normalized(event.data?.status) === 'pending') return;
          const relatedId = String(event.data?.id || '');
          setBanners(current => current.filter(entry => entry.relatedId !== relatedId));
        });
        if (typeof welfareUnsubscribe === 'function') unsubscribers.push(welfareUnsubscribe);
      } catch (error) {
        console.warn('Unable to subscribe to officer welfare alerts:', error?.message);
      }
    }

    const mentionSource = SOURCES.find(source => source.mention);
    base44.entities.ChatMention.filter({ recipient_email: user.email, read: false }, '-created_date', 20)
      .then(records => (records || []).reverse().forEach(record => showBanner(mentionSource, record, { allowAudio: false })))
      .catch(() => null);

    const clearAnnouncementBanners = () => setBanners(current => current.filter(entry => entry.kind !== 'announcement'));
    window.addEventListener('bps-announcements-opened', clearAnnouncementBanners);

    try {
      const unsubscribeReceipts = base44.entities.AnnouncementReceipt.subscribe(event => {
        if (event?.type !== 'create' || normalized(event.data?.user_email) !== normalized(user.email)) return;
        const announcementId = event.data?.announcement_id;
        setBanners(current => current.filter(entry => !(entry.kind === 'announcement' && entry.recordId === announcementId)));
        window.dispatchEvent(new CustomEvent('bps-unread-refresh'));
      });
      if (typeof unsubscribeReceipts === 'function') unsubscribers.push(unsubscribeReceipts);
    } catch (error) {
      console.warn('Unable to subscribe to announcement receipts:', error?.message);
    }

    // Load announcements missed while the user was offline. A persistent banner
    // remains until the Announcements page is opened and records the view.
    const announcementSource = SOURCES.find(source => source.kind === 'announcement');
    Promise.all([
      base44.entities.Announcement.list('-created_date', 100),
      base44.entities.AnnouncementReceipt.filter({ user_email: user.email }, '-read_at', 500),
    ]).then(([announcements, receipts]) => {
      const seen = getLocalReadAnnouncementIds(user.email);
      (receipts || []).forEach(receipt => {
        if (receipt?.announcement_id) seen.add(String(receipt.announcement_id));
      });
      const accountCreated = user?.created_date ? new Date(user.created_date).getTime() : 0;
      (announcements || []).slice().reverse().forEach(record => {
        const created = parseCadUtcTime(record.created_date);
        if (!created || (accountCreated && created < accountCreated) || seen.has(record.id)) return;
        const ageDays = (Date.now() - created) / 86400000;
        const active = record.priority === 'urgent' ? ageDays <= 30 : record.priority === 'important' ? ageDays <= 14 : ageDays <= 7;
        if (active) showBanner(announcementSource, record, { allowAudio: false });
      });
    }).catch(() => null);

    return () => {
      active = false;
      window.removeEventListener('bps-announcements-opened', clearAnnouncementBanners);
      unsubscribers.forEach(unsubscribe => unsubscribe());
      timers.current.forEach(timer => window.clearTimeout(timer));
      timers.current.clear();
    };
  }, [user?.id, user?.email, user?.role, user?.rank, user?.is_supervisor, user?.dispatch_role, operational, JSON.stringify(user?.additional_roles || [])]);

  const dismiss = async id => {
    const banner = banners.find(entry => entry.id === id);
    // A slow or rate-limited receipt write must never leave a card covering the workspace.
    const timer = timers.current.get(id);
    if (timer) window.clearTimeout(timer);
    timers.current.delete(id);
    setBanners(current => current.filter(entry => entry.id !== id));
    if (!banner) return;
    if (banner.kind === 'announcement' && banner.recordId && user?.email) {
      markAnnouncementsReadLocally(user.email, [banner.recordId]);
      window.dispatchEvent(new CustomEvent('bps-unread-refresh'));
    }
    if (banner?.notificationId) {
      await base44.entities.Notification.update(banner.notificationId, {
        is_read: true,
        acknowledged_at: new Date().toISOString(),
      }).catch(() => null);
    }
    if (banner?.kind === 'announcement' && banner?.recordId && user?.email) {
      const existing = await base44.entities.AnnouncementReceipt.filter({
        announcement_id: String(banner.recordId),
        user_email: String(user.email),
      }, '-read_at', 1).catch(() => []);
      if (!existing?.length) {
        await base44.entities.AnnouncementReceipt.create({
          announcement_id: String(banner.recordId),
          user_email: String(user.email),
          read_at: new Date().toISOString(),
        }).catch(() => null);
      }
    }
    const receipt = banner?.propertyAcknowledgement;
    if (receipt && user?.email) {
      const userEmail = normalized(user.email);
      const existing = await Promise.all([
        base44.entities.PropertyAlertReceipt.filter({ event_key: receipt.event_key, user_email: userEmail }, '-dismissed_at', 1).catch(() => []),
        base44.entities.PropertyAlertReceipt.filter({ call_id: receipt.call_id, user_email: userEmail }, '-dismissed_at', 1).catch(() => []),
      ]).then(results => results.flat());
      if (!existing?.length) {
        await base44.entities.PropertyAlertReceipt.create({
          ...receipt,
          user_email: userEmail,
          action: 'acknowledged',
          dismissed_at: new Date().toISOString(),
        }).catch(error => console.warn('Unable to save property alert acknowledgement:', error?.message));
      }
    }
    window.dispatchEvent(new CustomEvent('bps-unread-refresh'));
  };

  const visibleBanners = [...new Map(
    banners
      // BOLO and monitored-property operational alerts are owned by the single
      // LIVE ALERTS ticker. Do not show the same event again as a floating card.
      .filter(entry => !['bolo', 'property'].includes(entry.kind))
      .map(entry => [normalized(entry.message || entry.title || entry.id), entry])
  ).values()];

  return (
    <div className="pf-global-alerts pointer-events-none fixed right-2 top-20 z-[100030] flex w-[min(430px,calc(100vw-16px))] flex-col gap-2 sm:right-4">
      {voiceWarning && (
        <div role="alert" className="pf-voice-warning pointer-events-auto flex items-center gap-2 rounded-xl border border-amber-400/60 bg-amber-950/95 px-3 py-2 text-xs font-semibold text-amber-50 shadow-2xl">
          <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">CAD audio paused by device. Visual alerts are active.</span>
          <button type="button" className="shrink-0 rounded-md border border-amber-300/70 px-2 py-2 font-bold text-white" onClick={() => { if (!retryVoiceAnnouncement()) announceVoice("Pathfinder CAD audio ready.", { force: true }); window.dispatchEvent(new Event('bps:cad-audio-enabled')); }} aria-label="Retry CAD audio">Enable audio</button>
          <button type="button" className="shrink-0 rounded p-2" onClick={() => setVoiceWarning(null)} aria-label="Dismiss CAD audio warning"><X className="h-4 w-4" /></button>
        </div>
      )}
      <AnimatePresence>
        {visibleBanners.slice(-3).map(banner => (
          <motion.div
            key={banner.id}
            initial={{ opacity: 0, y: -24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.97, transition: { duration: 0.1 } }}
            className={`pointer-events-auto w-full overflow-hidden rounded-2xl border text-left text-white shadow-2xl backdrop-blur-xl ${banner.kind === 'property' || banner.kind === 'bolo' || banner.kind === 'assignment' || banner.kind === 'supervisor_task' ? 'border-red-400/40 bg-red-950/95' : banner.kind === 'announcement' ? 'border-amber-300/35 bg-[#29200d]/95' : 'border-white/15 bg-[#111827]/95'}`}
          >
            <div className="flex items-start gap-1 p-2">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-start gap-3 rounded-xl p-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                onClick={() => {
                  if (banner.kind === 'mention' && banner.recordId) {
                    void base44.entities.ChatMention.update(banner.recordId, { read: true, read_at: new Date().toISOString() }).catch(() => null);
                  }
                  void dismiss(banner.id);
                  if(['CommandDashboard','OfficerDispatchQueue','DispatchCenter'].includes(banner.page)){const page=roleCallDestination(user,banner.page);if(page)navigate(cadDestination(page,new URLSearchParams(banner.callId?{call_id:banner.callId}:{})));}else if(canAccessPage(user,banner.page))navigate(createPageUrl(banner.page));
                }}
              >
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl ring-1 ${banner.kind === 'property' || banner.kind === 'bolo' || banner.kind === 'assignment' || banner.kind === 'supervisor_task' ? 'bg-red-600/30 ring-red-300/40' : banner.kind === 'announcement' ? 'bg-amber-500/25 ring-amber-200/30' : 'bg-blue-600/30 ring-blue-300/30'}`}>
                {banner.photo ? <img src={banner.photo} alt="" className="h-full w-full object-cover" /> : <BannerIcon kind={banner.kind} />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-xs font-black uppercase tracking-[0.14em] text-white">{banner.title}</p>
                  <span className="ml-auto text-[10px] text-slate-300">NOW</span>
                </div>
                <p className="mt-1 truncate text-sm font-bold text-white">{banner.sender}</p>
                <p className="mt-1 line-clamp-2 text-sm leading-5 text-slate-100">{banner.message}</p>
              </div>
              </button>
              <button
                type="button"
                onClick={event => { event.preventDefault(); event.stopPropagation(); void dismiss(banner.id); }}
                className="pointer-events-auto relative z-10 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-200 hover:bg-white/15 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                aria-label="Dismiss alert"
                title="Dismiss alert"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className={`h-1 origin-left ${banner.persistent ? "" : "animate-[shrink_20s_linear_forwards]"} ${banner.kind === 'property' || banner.kind === 'bolo' || banner.kind === 'assignment' || banner.kind === 'supervisor_task' ? 'bg-red-400' : banner.kind === 'announcement' ? 'bg-amber-300' : 'bg-blue-400'}`} />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}