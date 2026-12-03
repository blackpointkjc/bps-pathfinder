import { useAuth } from '@/lib/AuthContext';
import { canAccessCadAdminPages } from '@/lib/dispatchPermissions';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useOptionalDashboardData } from '@/lib/DashboardDataContext';
import useCadMonitorSelection from '@/hooks/useCadMonitorSelection';
import { buildPropertyResponseMetrics } from '@/lib/propertyResponseMetrics';
import AnalyticsLiveStrip from './response-analytics/AnalyticsLiveStrip';
import AnalyticsHeader, { WINDOWS } from './response-analytics/AnalyticsHeader';
import AnalyticsFilters from './response-analytics/AnalyticsFilters';
import AnalyticsKpis from './response-analytics/AnalyticsKpis';
import AnalyticsCharts from './response-analytics/AnalyticsCharts';
import AnalyticsTabs from './response-analytics/AnalyticsTabs';
import { searchBlob, stageMedians, textMatch } from './response-analytics/analyticsFormat';
import './response-analytics/response-analytics.css';

/**
 * Response analytics covers verified property alerts only: the persisted
 * PropertyAlert records, the calls they are attached to (live or archived) and
 * the officer assignments, acknowledgements, arrivals and clearances recorded
 * against those calls. General agency CAD calls are excluded even when assigned,
 * and property alerts with no officer activity are listed but never measured.
 */
export default function CadResponseAnalytics() {
  const { user, isLoadingAuth } = useAuth();
  if (isLoadingAuth) return null;
  if (!canAccessCadAdminPages(user)) return <p role="alert" className="ra-denied">Administrator access required.</p>;
  return <PropertyResponseAnalytics user={user} />;
}

async function loadResponseWindow(range, signal) {
  const windowEnd = new Date().toISOString();
  const alerts = new Map(), calls = new Map(), assignments = new Map(), logs = new Map();
  const warnings = new Set(), seenPages = new Set(), excluded = new Set();
  let cursor, partial = false, truncated = false;
  do {
    signal.throwIfAborted();
    const response = await base44.functions.invoke('getPropertyResponseAnalytics', { range, windowEnd, paged: true, cursor });
    const page = response?.data || {};
    if (page.error) throw new Error(page.error);
    const signature = JSON.stringify(page.alertPageFirst || []);
    if (page.nextCursor && seenPages.has(signature)) {
      warnings.add('An alert index repeated a page. Some alerts could not be verified.');
      partial = true;
      break;
    }
    seenPages.add(signature);
    for (const alert of page.alerts || []) alerts.set(alert.id, alert);
    for (const call of page.calls || []) calls.set(call.id, call);
    for (const assignment of page.assignments || []) assignments.set(assignment.id, assignment);
    for (const log of page.logs || []) logs.set(log.id, log);
    for (const id of page.excludedTestIds || []) excluded.add(id);
    for (const warning of page.warnings || []) warnings.add(warning);
    partial ||= Boolean(page.partial);
    truncated ||= Boolean(page.truncated);
    cursor = page.nextCursor;
  } while (cursor);
  return {
    alerts: [...alerts.values()], calls: [...calls.values()],
    assignments: [...assignments.values()], logs: [...logs.values()],
    warnings: [...warnings], excludedTest: excluded.size, partial, truncated,
  };
}

function PropertyResponseAnalytics({ user }) {
  const dashboard = useOptionalDashboardData();
  const calls = dashboard?.calls || [];
  const { ids: monitorIds, toggle: togglePin } = useCadMonitorSelection(user?.id || user?.email);
  const navigate = useNavigate();
  const location = useLocation();

  const [range, setRange] = useState('7d');
  const [property, setProperty] = useState('');
  const [officer, setOfficer] = useState('');
  const [status, setStatus] = useState('all');

  const query = useQuery({
    queryKey: ['cadPropertyResponseAnalytics', range],
    queryFn: ({ signal }) => loadResponseWindow(range, signal),
    staleTime: 60000,
    refetchOnWindowFocus: false,
  });

  const metrics = useMemo(() => buildPropertyResponseMetrics(query.data || {}), [query.data]);

  const filtered = useMemo(() => {
    const propertyQuery = property.trim();
    const officerQuery = officer.trim();
    const byCall = new Map();
    for (const row of metrics.responses) {
      if (!byCall.has(row.callKey)) byCall.set(row.callKey, []);
      byCall.get(row.callKey).push(row);
    }
    const officerBlob = key => (byCall.get(key) || []).map(row => `${row.officer} ${row.unitId}`).join(' ');
    const matchProperty = row => textMatch(searchBlob(row), propertyQuery);
    const matchOfficer = row => textMatch(officerBlob(row.key), officerQuery);
    const matchStatus = row => status === 'all' || row.outcome === status;

    const incidentKeys = new Set(metrics.rows.filter(matchStatus).map(row => row.key));
    return {
      byCall,
      incidents: metrics.rows.filter(row => matchProperty(row) && matchOfficer(row) && matchStatus(row)),
      responses: metrics.responses.filter(row => incidentKeys.has(row.callKey) && textMatch(
        [row.reference, row.incident, row.propertyLabel, row.officer, row.unitId].join(' '),
        propertyQuery,
      ) && textMatch(`${row.officer} ${row.unitId}`, officerQuery)),
      unstaffed: metrics.unstaffedRows.filter(row => matchProperty(row) && !officerQuery),
      cleared: metrics.rows
        .filter(row => row.outcome === 'officer_cleared' && matchProperty(row) && matchOfficer(row)
          && (status === 'all' || status === 'officer_cleared'))
        .sort((a, b) => (b.cleared || 0) - (a.cleared || 0)),
      unstaffedHidden: officerQuery ? metrics.unstaffedRows.filter(matchProperty).length : 0,
    };
  }, [metrics, property, officer, status]);

  const stages = useMemo(() => stageMedians(filtered.responses), [filtered.responses]);

  const summary = useMemo(() => {
    const rows = filtered.incidents;
    const entries = [
      ['Property alerts', rows.length + filtered.unstaffed.length, 'in selection'],
      ['Officer-handled', rows.length],
      ['Unstaffed · excluded', filtered.unstaffed.length],
      ['Officer responses', filtered.responses.length],
      ['Officer cleared', filtered.cleared.length],
      ['Externally closed', rows.filter(row => ['external_closed', 'cancelled'].includes(row.outcome)).length],
      ['Open', rows.filter(row => !['officer_cleared', 'external_closed', 'cancelled'].includes(row.outcome)).length],
      ['Missing timestamps', rows.filter(row => !row.complete).length],
    ];
    const invalid = rows.filter(row => row.invalid.length).length;
    if (invalid) entries.push(['Invalid chronology', invalid]);
    const missingCalls = rows.filter(row => row.callMissing).length;
    if (missingCalls) entries.push(['Call record missing', missingCalls]);
    if (metrics.excludedAlerts) entries.push(['Test alerts excluded', metrics.excludedAlerts]);
    return entries;
  }, [filtered, metrics.excludedAlerts]);

  const windowLabel = WINDOWS.find(entry => entry.key === range)?.label || range;
  const filtersActive = Boolean(property.trim() || officer.trim() || status !== 'all');
  const resetKey = `${range}|${property}|${officer}|${status}`;
  const partial = Boolean(query.data?.partial || metrics.partial || metrics.truncated);

  const openCall = call => {
    if (!call?.id) return;
    const next = new URLSearchParams(location.search);
    const embedded = next.has('cad_section');
    next.set(embedded ? 'cad_section' : 'section', 'live');
    next.set(embedded ? 'cad_tool' : 'tool', 'command');
    next.set('call_id', call.id);
    navigate({ pathname: location.pathname, search: '?' + next.toString() }, { replace: true });
  };

  return (
    <section className="ra-root" aria-label="Response analytics">
      <AnalyticsLiveStrip calls={calls} monitorIds={monitorIds} onOpenCall={openCall} onTogglePin={togglePin} />
      <AnalyticsHeader range={range} onRange={setRange} onRefresh={() => query.refetch()} isFetching={query.isFetching} />
      <AnalyticsFilters
        property={property}
        onProperty={setProperty}
        officer={officer}
        onOfficer={setOfficer}
        status={status}
        onStatus={setStatus}
        onReset={() => {
          setProperty('');
          setOfficer('');
          setStatus('all');
        }}
        active={filtersActive}
      />

      {query.isError && (
        <p className="ra-warning" role="alert">
          Property alert responses could not be measured. {query.error?.message}
        </p>
      )}
      {partial && (
        <p className="ra-warning" role="alert">
          Partial data: these counts cover only the records that loaded and are not a complete total.
        </p>
      )}
      {!!query.data?.warnings?.length && (
        <p className="ra-warning" role="alert">
          {query.data.warnings.join(' · ')}
        </p>
      )}

      <AnalyticsKpis stages={stages} summary={summary} />
      <AnalyticsTabs
        incidents={filtered.incidents}
        responses={filtered.responses}
        unstaffed={filtered.unstaffed}
        cleared={filtered.cleared}
        responsesByCall={filtered.byCall}
        unstaffedHidden={filtered.unstaffedHidden}
        loading={query.isLoading}
        resetKey={resetKey}
      />
      <details className="ra-trends">
        <summary>Response trends and stage distributions</summary>
      <AnalyticsCharts
        rows={filtered.incidents}
        unstaffedRows={filtered.unstaffed}
        stages={stages}
        range={range}
        loading={query.isLoading}
      />
      </details>
      <p className="ra-sr" aria-live="polite">
        {windowLabel} · {filtered.incidents.length} officer-handled property alerts · {filtered.unstaffed.length} unstaffed
      </p>
    </section>
  );
}