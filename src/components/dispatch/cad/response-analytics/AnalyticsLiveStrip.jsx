import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, RadioTower, X } from 'lucide-react';
import { cadAgeLabel, cadReferenceValue, cadServiceLevel, cadTelemetry } from '@/lib/cadOperationalStatus';
import { monitoredIncidents } from '@/lib/cadMonitorSelection';

const COUNTERS = [
  { key: 'active', label: 'Active', tone: 'normal' },
  { key: 'unassigned', label: 'Unassigned', tone: 'warn' },
  { key: 'urgent', label: 'P1 / P2', tone: 'danger' },
  { key: 'overdue', label: 'Over SLA', tone: 'danger' },
];

/**
 * The live CAD feed is a different data set from the historical property-alert
 * analytics below it, so its counters are named and separated here. The
 * monitored drawer starts collapsed and its empty state is a single line, so it
 * never takes screen space away from the analytics workspace.
 */
export default function AnalyticsLiveStrip({ calls = [], monitorIds = [], onOpenCall, onTogglePin }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const telemetry = useMemo(() => cadTelemetry(calls, [], now), [calls, now]);
  const monitored = useMemo(
    () => monitoredIncidents(calls, monitorIds).map(call => ({ call, level: cadServiceLevel(call, now) })),
    [calls, monitorIds, now],
  );

  return (
    <section className="ra-live" aria-label="Live CAD feed counters">
      <div className="ra-live-row">
        <span className="ra-live-tag"><RadioTower size={13} aria-hidden="true" /> Live feed · all CAD incidents</span>
        <ul className="ra-live-counters">
          {COUNTERS.map(counter => (
            <li key={counter.key} data-tone={counter.tone}>
              <b>{telemetry[counter.key] ?? 0}</b>{counter.label}
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="ra-live-toggle"
          aria-expanded={open}
          aria-controls="ra-monitored-drawer"
          onClick={() => setOpen(value => !value)}
          title="Show or hide the incidents you are monitoring"
        >
          {open ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
          Monitored · {monitored.length}
        </button>
      </div>

      {open && (
        <div id="ra-monitored-drawer">
          {monitored.length ? (
            <ul className="ra-live-drawer">
              {monitored.map(({ call, level }) => (
                <li key={call.id} className="ra-live-chip" data-state={level.state}>
                  <button type="button" className="ra-live-chip-open" onClick={() => onOpenCall?.(call)}>
                    <span className="ra-live-chip-ref">{cadReferenceValue(call)}</span>
                    <strong>{call.incident || 'Incident'}</strong>
                    <small>{call.location || 'Location pending'}</small>
                    <span className="ra-live-chip-meta">
                      <em>{cadAgeLabel(level.minutes)}</em>
                      <i>{level.code}</i>
                    </span>
                  </button>
                  {onTogglePin && (
                    <button
                      type="button"
                      className="ra-live-chip-remove"
                      aria-label={`Stop monitoring ${cadReferenceValue(call)}`}
                      onClick={() => onTogglePin(call.id)}
                    ><X size={12} aria-hidden="true" /></button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="ra-live-empty">No incidents monitored. Pin an incident on the command board to track it here.</p>
          )}
        </div>
      )}
    </section>
  );
}