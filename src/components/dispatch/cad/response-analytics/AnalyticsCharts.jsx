import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { outcomeLabel } from './analyticsFormat';

const OUTCOME_COLORS = {
  officer_cleared: '#3ecf8e',
  external_closed: '#8ea3b6',
  on_scene: '#5aa9d6',
  assigned: '#7cc8e5',
  open: '#e0a94a',
  cancelled: '#6f8091',
};

const HOUR_FORMAT = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false });
const DAY_FORMAT = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: '2-digit', day: '2-digit' });

const AXIS = { fill: '#9db1c3', fontSize: 11 };
const GRID = '#1f2d3b';

function bucketFor(ms, hourly) {
  if (hourly) {
    const parts = HOUR_FORMAT.formatToParts(new Date(ms));
    const read = type => parts.find(part => part.type === type)?.value || '';
    const hour = read('hour') === '24' ? '00' : read('hour');
    return { key: `${read('month')}/${read('day')} ${hour}`, label: `${hour}:00` };
  }
  const label = DAY_FORMAT.format(new Date(ms));
  return { key: label, label };
}

function volumeSeries(rows, unstaffedRows, range) {
  const hourly = range === '24h';
  const buckets = new Map();
  const add = (row, field) => {
    if (!Number.isFinite(row.received)) return;
    const bucket = bucketFor(row.received, hourly);
    if (!buckets.has(bucket.key)) buckets.set(bucket.key, { key: bucket.key, label: bucket.label, handled: 0, unstaffed: 0 });
    buckets.get(bucket.key)[field] += 1;
  };
  rows.forEach(row => add(row, 'handled'));
  unstaffedRows.forEach(row => add(row, 'unstaffed'));
  return [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(hourly ? -12 : -14);
}

function ChartTooltip({ active, payload, label, unit }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="ra-tip">
      {label ? <b>{label}</b> : null}
      {payload.map(entry => (
        <span key={String(entry.dataKey || entry.name)}>
          <i style={{ background: entry.payload?.color || entry.color || '#5aa9d6' }} />
          {entry.name}
          <em>{typeof entry.value === 'number' ? Math.round(entry.value * 10) / 10 : entry.value}{unit ? ` ${unit}` : ''}</em>
        </span>
      ))}
    </div>
  );
}

export default function AnalyticsCharts({ rows = [], unstaffedRows = [], stages = [], range, loading }) {
  const outcomes = useMemo(() => {
    const counts = new Map();
    for (const row of rows) counts.set(row.outcome, (counts.get(row.outcome) || 0) + 1);
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([key, value]) => ({ key, name: outcomeLabel(key), value, color: OUTCOME_COLORS[key] || '#7cc8e5' }));
  }, [rows]);

  const stageData = useMemo(() => stages
    .filter(stage => Number.isFinite(stage.median))
    .map(stage => ({ label: stage.label, median: Math.round(stage.median * 10) / 10 })), [stages]);

  const series = useMemo(() => volumeSeries(rows, unstaffedRows, range), [rows, unstaffedRows, range]);

  return (
    <section className="ra-charts" aria-label="Response analytics charts">
      <article className="ra-chart">
        <header>
          <h3>Response outcomes</h3>
          <span>{rows.length} officer-handled</span>
        </header>
        <div className="ra-chart-body">
          {outcomes.length ? (
            <>
              <ResponsiveContainer width="100%" height={170}>
                <PieChart>
                  <Pie data={outcomes} dataKey="value" nameKey="name" innerRadius={46} outerRadius={76} paddingAngle={2} stroke="none">
                    {outcomes.map(entry => <Cell key={entry.key} fill={entry.color} />)}
                  </Pie>
                  <Tooltip content={<ChartTooltip unit="incidents" />} />
                </PieChart>
              </ResponsiveContainer>
              <ul className="ra-legend">
                {outcomes.map(entry => (
                  <li key={entry.key}><i style={{ background: entry.color }} />{entry.name}<b>{entry.value}</b></li>
                ))}
              </ul>
            </>
          ) : (
            <p className="ra-empty">{loading ? 'Loading property alert outcomes…' : 'No officer-handled property alerts in this selection.'}</p>
          )}
        </div>
      </article>

      <article className="ra-chart">
        <header>
          <h3>Median stage time</h3>
          <span>minutes · officer responses</span>
        </header>
        <div className="ra-chart-body">
          {stageData.length ? (
            <>
              <ResponsiveContainer width="100%" height={188}>
                <BarChart data={stageData} layout="vertical" margin={{ top: 4, right: 18, bottom: 4, left: 4 }}>
                  <CartesianGrid stroke={GRID} horizontal={false} />
                  <XAxis type="number" tick={AXIS} stroke={GRID} />
                  <YAxis type="category" dataKey="label" width={116} tick={AXIS} stroke={GRID} />
                  <Tooltip content={<ChartTooltip unit="min" />} cursor={{ fill: 'rgba(90,169,214,0.08)' }} />
                  <Bar dataKey="median" name="Median" fill="#5aa9d6" radius={[0, 3, 3, 0]} barSize={15} />
                </BarChart>
              </ResponsiveContainer>
              <p className="ra-chart-note">{stages.map(stage => `${stage.label} ${stage.measured}`).join(' · ')} measured</p>
            </>
          ) : (
            <p className="ra-empty">{loading ? 'Measuring stage times…' : 'No measured stage times in this selection.'}</p>
          )}
        </div>
      </article>

      <article className="ra-chart ra-chart-wide">
        <header>
          <h3>Property-alert volume</h3>
          <span>Unstaffed alerts are shown but excluded from every response measure</span>
        </header>
        <div className="ra-chart-body">
          {series.length ? (
            <ResponsiveContainer width="100%" height={188}>
              <BarChart data={series} margin={{ top: 6, right: 12, bottom: 4, left: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={AXIS} stroke={GRID} interval="preserveStartEnd" />
                <YAxis allowDecimals={false} tick={AXIS} stroke={GRID} width={34} />
                <Tooltip content={<ChartTooltip unit="alerts" />} cursor={{ fill: 'rgba(90,169,214,0.08)' }} />
                <Bar dataKey="handled" name="Officer-handled" stackId="volume" fill="#5aa9d6" radius={[3, 3, 0, 0]} />
                <Bar dataKey="unstaffed" name="Unstaffed (excluded)" stackId="volume" fill="#465a6c" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <p className="ra-empty">{loading ? 'Loading property alert volume…' : 'No property alerts in this selection.'}</p>
          )}
        </div>
      </article>
    </section>
  );
}