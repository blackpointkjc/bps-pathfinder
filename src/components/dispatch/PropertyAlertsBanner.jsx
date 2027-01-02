import {callZoneLabel} from '@/utils/districtLookup';
import AddressCallHistory from '@/components/map/AddressCallHistory';
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { AlertTriangle, MapPin, CheckCircle, Clock3, History } from 'lucide-react';
import { toast } from 'sonner';
import { findPropertyMatch, monitoredPropertiesFromLocations, stopAllAlerts } from '@/utils/alertUtils';
import { EASTERN_TIME_ZONE, formatEasternTime, parseServerTimestamp } from '@/lib/easternTime';
import AutoDispatchRecommendation from '@/components/dispatch/AutoDispatchRecommendation';
import { createPageUrl } from '../../utils';

const HIDDEN_CALL_STATUSES = new Set(['cleared', 'cancelled', 'canceled', 'closed', 'completed', 'resolved']);
const normalizedStatus = value => String(value || '').trim().toLowerCase();
const easternDateKey = value => {
    const date = parseServerTimestamp(value);
    if (!date) return '';
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: EASTERN_TIME_ZONE,
        year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(date);
    const part = type => parts.find(item => item.type === type)?.value || '';
    return [part('year'), part('month'), part('day')].join('-');
};

export default function PropertyAlertsBanner() {
    const navigate = useNavigate();
    const [alerts, setAlerts] = useState([]);
    const [loading, setLoading] = useState(true);
    const loadingRef = useRef(false);

    useEffect(() => {
        loadAlerts();
        let refreshTimer;
        const scheduleLoad = () => {
            window.clearTimeout(refreshTimer);
            refreshTimer = window.setTimeout(loadAlerts, 750);
        };
        const interval = setInterval(() => {
            if (document.visibilityState === 'visible') loadAlerts();
        }, 60000);
        const unsubscribe = base44.entities.PropertyAlert.subscribe(scheduleLoad);
        return () => {
            clearInterval(interval);
            window.clearTimeout(refreshTimer);
            unsubscribe?.();
        };
    }, []);

    const loadAlerts = async () => {
        if (loadingRef.current) return;
        loadingRef.current = true;
        try {
            const me = await base44.auth.me();
            const email = String(me?.email || '').trim().toLowerCase();
            const [data, receipts, calls, locations] = await Promise.all([
                base44.entities.PropertyAlert.list('-created_date', 100),
                email ? base44.entities.PropertyAlertReceipt.filter({ user_email: email }, '-dismissed_at', 300).catch(() => []) : Promise.resolve([]),
                base44.entities.DispatchCall.list('-created_date', 300).catch(() => []),
                base44.entities.Location.list('site_name', 300).catch(() => []),
            ]);
            const monitoredProperties = monitoredPropertiesFromLocations(locations || []);

            const dismissedPairs = new Set((receipts || []).map(item => `${item.call_id}:${item.property_id}`));
            const dismissedEventKeys = new Set((receipts || []).map(item => String(item.event_key || '')).filter(Boolean));
            const localDismissKey = `bps:property-alert-dismissed:${email || String(me?.id || '').trim().toLowerCase()}`;
            let locallyDismissed = new Set();
            try {
                locallyDismissed = new Set(JSON.parse(window.localStorage.getItem(localDismissKey) || '[]'));
            } catch {
                locallyDismissed = new Set();
            }
            const todayEastern = easternDateKey(new Date());
            const activeCallById = new Map((calls || [])
                .filter(call => {
                    if (HIDDEN_CALL_STATUSES.has(normalizedStatus(call.status))) return false;
                    const callDay = easternDateKey(call.time_received || call.created_date);
                    return Boolean(callDay) && callDay === todayEastern;
                })
                .map(call => [String(call.id), call]));
            const seenPairs = new Set();
            const visible = [];

            for (const alert of data || []) {
                if (['false_alarm','resolved','test'].includes(normalizedStatus(alert.lifecycle_status))) continue;
                const pair = `${alert.callId}:${alert.propertyId}`;
                const linkedCall = activeCallById.get(String(alert.callId));
                if (!linkedCall) continue;
                const propertyMatch = findPropertyMatch(linkedCall, monitoredProperties);
                if (!propertyMatch || String(propertyMatch.property?.id) !== String(alert.propertyId)) continue;
                const stableCallId = linkedCall.external_call_id || linkedCall.agency_cad_number || linkedCall.bps_reference || linkedCall.call_id || linkedCall.id || alert.callId;
                const eventKey = `${alert.propertyId}|${stableCallId}`;
                if (seenPairs.has(eventKey)) continue;
                seenPairs.add(eventKey);
                if (dismissedPairs.has(pair) || dismissedEventKeys.has(eventKey) || locallyDismissed.has(pair) || locallyDismissed.has(eventKey)) continue;
                visible.push({ ...alert, _eventKey: eventKey, _callTime: linkedCall.time_received || linkedCall.created_date });
                if (visible.length >= 10) break;
            }
            setAlerts(visible);
        } catch (error) {
            console.error('Error loading property alerts:', error);
        } finally {
            loadingRef.current = false;
            setLoading(false);
        }
    };

    const handleAcknowledge = async (alert) => {
        stopAllAlerts();
        const eventKey = alert._eventKey || `${alert.callId}:${alert.propertyId}`;
        const rawPair = `${alert.callId}:${alert.propertyId}`;
        setAlerts(current => current.filter(item => (item._eventKey || `${item.callId}:${item.propertyId}`) !== eventKey));
        try {
            const me = await base44.auth.me();
            const email = String(me?.email || me?.id || '').trim().toLowerCase();
            const localDismissKey = `bps:property-alert-dismissed:${email}`;
            const saved = new Set(JSON.parse(window.localStorage.getItem(localDismissKey) || '[]'));
            saved.add(eventKey);
            saved.add(rawPair);
            window.localStorage.setItem(localDismissKey, JSON.stringify([...saved].slice(-1000)));
        } catch {
            // PropertyAlertReceipt still provides durable cross-device dismissal.
        }
        try {
            const result = await base44.functions.invoke('acknowledgePropertyAlert', { alert_id: alert.id, action: 'acknowledged' });
            const payload = result?.data || result || {};
            if (payload.error) throw new Error(payload.error);
            toast.success('Property call acknowledged for your account');
        } catch (error) {
            console.error('Error acknowledging alert:', error);
            toast.error('Failed to acknowledge property call');
            await loadAlerts();
        }
    };

    if (loading || alerts.length === 0) return null;

    return (
        <div className="mb-4">
            <Card className="bg-gradient-to-r from-orange-900/50 to-red-900/50 border-2 border-orange-500">
                <div className="p-4">
                    <div className="flex items-center gap-3 mb-3">
                        <AlertTriangle className="w-5 h-5 text-orange-400 animate-pulse" />
                        <h3 className="text-sm font-bold text-white font-mono">PROPERTY ALERTS</h3>
                        <Badge className="bg-orange-500 text-white font-mono">{alerts.length}</Badge>
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={() => navigate(`${createPageUrl('CallHistory')}?class=property`)}
                            className="ml-auto h-7 border-amber-500/50 bg-amber-500/10 px-2 text-[9px] font-black text-amber-200 hover:bg-amber-500/20"
                        >
                            <History className="mr-1 h-3 w-3" /> PROPERTY HISTORY
                        </Button>
                    </div>
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                        {alerts.map((alert) => (
                            <div key={alert.id} className="bg-slate-900/80 border border-orange-500/30 rounded-lg p-3 flex items-start justify-between gap-3">
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 mb-1">
                                        <MapPin className="w-3 h-3 text-orange-400" />
                                        <span className="text-white font-mono font-bold text-xs">{alert.propertyName}</span>
                                    </div>
                                    <p className="text-slate-300 text-xs font-mono">{alert.callIncident} at {alert.callLocation}</p><p className="text-slate-400 text-xs">Beat / zone: {callZoneLabel(alert)}</p>
                                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-mono text-slate-500">
                                        <span>{String(alert.description || '').startsWith('Configured property address match') ? 'Configured property address' : `${alert.distanceMeters}m from property`}</span>
                                        <span className="flex items-center gap-1"><Clock3 className="h-3 w-3" />{formatEasternTime(alert._callTime || alert.callTime || alert.time_received || alert.created_date)} ET</span>
                                    </div>
                                    <AddressCallHistory propertyId={alert.propertyId} address={alert.callLocation} excludeCallId={alert.callId} />
                                    <AutoDispatchRecommendation alert={alert} />
                                </div>
                                <Button size="sm" variant="ghost" onClick={() => handleAcknowledge(alert)} className="text-slate-400 hover:text-white" title="Acknowledge for my account">
                                    <CheckCircle className="w-4 h-4" />
                                </Button>
                            </div>
                        ))}
                    </div>
                </div>
            </Card>
        </div>
    );
}
