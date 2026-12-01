import { formatEasternDateTime, formatEasternTime } from '@/lib/easternTime';
import { responseDuration } from '@/lib/propertyResponseMetrics';

/** Duration formatting is shared with the verified metrics library. */
export const duration = responseDuration;

export const PAGE_SIZE = 20;

export const OUTCOMES = {
  officer_cleared: { label: 'Officer cleared', tone: 'good' },
  external_closed: { label: 'Closed by agency feed', tone: 'muted' },
  on_scene: { label: 'Officer on scene', tone: 'active' },
  assigned: { label: 'Officer assigned', tone: 'active' },
  open: { label: 'Open', tone: 'warn' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
};

export const outcomeLabel = value => OUTCOMES[value]?.label || String(value || '—');
export const outcomeTone = value => OUTCOMES[value]?.tone || 'muted';

export const OUTCOME_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  ...Object.entries(OUTCOMES).map(([value, meta]) => ({ value, label: meta.label })),
];

/** Accepts either an ISO string or epoch milliseconds; both render in Eastern Time. */
export const toISO = value => {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? new Date(value).toISOString() : null;
  return String(value);
};

export const stampET = value => {
  const iso = toISO(value);
  return iso ? formatEasternDateTime(iso) : '—';
};

export const clockET = value => {
  const iso = toISO(value);
  return iso ? formatEasternTime(iso) : '—';
};

export const medianOf = values => {
  const list = (values || []).filter(value => Number.isFinite(value)).sort((a, b) => a - b);
  if (!list.length) return null;
  const middle = Math.floor(list.length / 2);
  return list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2;
};

export const STAGES = [
  { key: 'dispatch', label: 'Dispatch', note: 'Received → assigned' },
  { key: 'acknowledgement', label: 'Acknowledged', note: 'Assigned → accepted' },
  { key: 'travel', label: 'Travel', note: 'Assigned → on scene' },
  { key: 'clearance', label: 'Clearance', note: 'On scene → officer cleared' },
  { key: 'total', label: 'Officer response', note: 'Assigned → officer cleared' },
];

/**
 * Median of the per-officer stage values already produced by the verified
 * metrics library, so a filtered view uses exactly the same measurements.
 */
export const stageMedians = responses => STAGES.map(stage => {
  const values = (responses || []).map(row => row[stage.key]).filter(value => Number.isFinite(value));
  return { ...stage, median: medianOf(values), measured: values.length };
});

export const textMatch = (value, query) => {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return true;
  return String(value || '').toLowerCase().includes(needle);
};

export const searchBlob = row => [
  row.reference,
  row.incident,
  row.location,
  row.propertyLabel,
  (row.properties || []).join(' '),
  row.status,
].filter(Boolean).join(' ');

export const pageSlice = (rows, page, size = PAGE_SIZE) => {
  const list = rows || [];
  const total = list.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, page || 1), pages);
  const start = (current - 1) * size;
  return { items: list.slice(start, start + size), page: current, pages, total, start, end: Math.min(start + size, total) };
};