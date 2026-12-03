import { useEffect, useMemo, useState } from 'react';
import { MonitorPlay, RadioTower, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { cadTelemetry } from '@/lib/cadOperationalStatus';
import './cad-command.css';

/**
 * CommandCentral-style persistent status bar. Feed health, service levels and
 * resource counts stay on screen across every CAD workstation, so a dispatcher
 * never has to leave the current screen to see unassigned, overdue or distress
 * workload. Connection monitoring is explicit: a delayed roster or an aging
 * feed is named here instead of silently showing old data.
 */
export default function CadStatusBar({
  calls = [],
  assignmentCalls,
  units = [],
  rosterError = '',
  monitorOpen = true,
  onRefresh,
  onFind,
  onOpen,
  onToggleMonitor,
  onDetach,
  onSettings,
  compact=false,
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  const telemetry = useMemo(() => cadTelemetry(calls, units, now), [calls, units, now]);
  const metrics = [
    { key: 'active', label: 'Active', value: telemetry.active, tone: 'normal', target: { tool: 'command', params: { cad_focus: 'all' } } },
    { key: 'unassigned', label: assignmentCalls ? 'Property unassigned' : 'Unassigned', value: assignmentCalls ? cadTelemetry(assignmentCalls, [], now).unassigned : telemetry.unassigned, tone: 'warning', target: { tool: 'command', params: { cad_focus: 'unassigned' } } },
    { key: 'urgent', label: 'P1 / P2', value: telemetry.urgent, tone: 'danger', target: { tool: 'command', params: { cad_focus: 'urgent' } } },
    { key: 'overdue', label: 'Over SLA', value: telemetry.overdue, tone: telemetry.overdue ? 'danger' : 'normal', target: { tool: 'command', params: { cad_focus: 'overdue' } } },
    { key: 'onDuty', label: 'On duty', value: telemetry.onDuty, tone: 'normal', target: { tool: 'units' } },
    { key: 'available', label: 'Available', value: telemetry.available, tone: 'ready', target: { tool: 'units', params: { cad_status: 'Available' } } },
    { key: 'distress', label: 'Distress', value: telemetry.distress, tone: telemetry.distress ? 'danger' : 'normal', target: { tool: 'units', params: { cad_status: 'Distress' } } },
  ];

  return (
    <div className="cad-command-statusbar cad-status-clean" aria-label="CAD controls and workload">
      {/* Fleet-wide counts from the live CAD feed. The incident monitor counts
          only pinned incidents, so each scope states which data it covers. */}
      {!compact&&<div className="cad-status-metrics" title="Counts cover every live CAD incident, not only the incidents in your monitor">
        <span className="cad-status-scope">All live</span>
        {metrics.map(metric => (
          <button key={metric.key} type="button" data-tone={metric.tone} onClick={() => onOpen?.(metric.target)}>
            <span>{metric.label}</span>
            <strong>{metric.value}</strong>
          </button>
        ))}
      </div>}
      <div className="cad-status-actions">
        {rosterError && <span className="cad-status-stale" title={rosterError}>Roster delayed</span>}
        {onToggleMonitor&&<button type="button" aria-pressed={monitorOpen} onClick={onToggleMonitor} title="Show or hide the incident monitor">
          <RadioTower size={14} /><span>Monitor {monitorOpen?'on':'off'}</span>
        </button>}
        {onDetach&&<button type="button" onClick={onDetach} title="Open the live map in a separate window for a second monitor">
          <MonitorPlay size={14} /><span>Detach map</span>
        </button>}
        {onSettings&&<button type="button" onClick={onSettings} aria-label="CAD display settings" title="CAD display settings">
          <SlidersHorizontal size={14} />
        </button>}
        {onFind && <button type="button" onClick={onFind} aria-label="Open the CAD command palette">
          <Search size={14} /><span>Find</span><kbd>Ctrl K</kbd>
        </button>}
        {!compact&&<button type="button" onClick={onRefresh} aria-label="Refresh the CAD feed and unit roster">
          <RefreshCw size={14} /><span>Refresh</span>
        </button>}
      </div>
    </div>
  );
}