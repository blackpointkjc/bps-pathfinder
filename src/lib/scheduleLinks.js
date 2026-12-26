// Shift links describe a relationship, never a calendar-date adjustment.
const dayMs = 86400000;
const emailKey = value => String(value || '').trim().toLowerCase();
const siteKey = value => String(value || '').split(' - ')[0].split(':')[0].trim().toLowerCase();
const minute = value => {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value || ''));
  return match && Number(match[1]) < 24 && Number(match[2]) < 60 ? +match[1] * 60 + +match[2] : NaN;
};
const dateMs = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? Date.parse(value + 'T00:00:00Z') : NaN;
export const isOvernightShift = shift => minute(shift?.end_time) < minute(shift?.start_time);
export const shiftEndDate = shift => {
  const date = dateMs(shift?.shift_date);
  return Number.isFinite(date) ? new Date(date + (isOvernightShift(shift) ? dayMs : 0)).toISOString().slice(0, 10) : '';
};
export const chronologicalShifts = (a, b) => String(a.shift_date).localeCompare(String(b.shift_date)) || String(a.start_time).localeCompare(String(b.start_time)) || String(a.id || '').localeCompare(String(b.id || ''));
export const shiftTimeLabel = shift => `${shift.start_time}–${shift.end_time}${isOvernightShift(shift) ? ' (+1 day)' : ''}`;
const interval = shift => {
  const day = dateMs(shift?.shift_date), start = minute(shift?.start_time), end = minute(shift?.end_time);
  return [day + start * 60000, day + (end + (end < start ? 1440 : 0)) * 60000];
};
export function canLinkShifts(a, b) {
  if (!a || !b || (a.id && String(a.id) === String(b.id)) || a.archived || b.archived || a.is_open || b.is_open) return false;
  const email = emailKey(a.officer_email);
  if (!email || email === 'open' || email !== emailKey(b.officer_email)) return false;
  if (Math.abs(dateMs(a.shift_date) - dateMs(b.shift_date)) > dayMs) return false;
  const [as, ae] = interval(a), [bs, be] = interval(b);
  return Number.isFinite(as) && Number.isFinite(ae) && Number.isFinite(bs) && Number.isFinite(be) && as < ae && bs < be && (ae <= bs || be <= as);
}
export const linkedShiftCandidates = (shift, rows = []) => rows.filter(row => row.id && canLinkShifts(shift, row)).sort(chronologicalShifts);
export function shiftSaveFields(shift, rows = [], { preserveExternalLink = false } = {}) {
  const id = String(shift.linked_shift_id || '');
  if (id && !preserveExternalLink && !linkedShiftCandidates(shift, rows).some(row => String(row.id) === id)) {
    throw new Error('The linked shift must be a separate, non-overlapping shift for the same officer on the same or neighboring date. Choose another shift or remove the link.');
  }
  return { shift_date: shift.shift_date, is_split_shift: isOvernightShift(shift), linked_shift_id: id };
}
// Use only the already-authorized, already-published rows provided by the caller.
// Non-schedule links (e.g. open/replacement call-out lineage) never join groups.
export function groupShiftSegments(rows = [], { sameSite = false } = {}) {
  const byId = new Map(rows.filter(row => row?.id).map(row => [String(row.id), row]));
  const edges = new Map([...byId.keys()].map(id => [id, new Set()]));
  for (const [id, row] of byId) {
    const otherId = String(row.linked_shift_id || ''), other = byId.get(otherId);
    if (!canLinkShifts(row, other) || (sameSite && siteKey(row.location) !== siteKey(other.location))) continue;
    edges.get(id).add(otherId); edges.get(otherId).add(id);
  }
  const seen = new Set(), groups = [];
  for (const id of byId.keys()) {
    if (seen.has(id)) continue;
    const stack = [id], segments = [];
    while (stack.length) {
      const current = stack.pop();
      if (seen.has(current)) continue;
      seen.add(current); segments.push(byId.get(current));
      for (const neighbor of edges.get(current)) if (!seen.has(neighbor)) stack.push(neighbor);
    }
    groups.push(segments.sort(chronologicalShifts));
  }
  return groups.sort((a,b) => chronologicalShifts(a[0], b[0]));
}
export function linkedShiftPeers(rows = []) {
  const peers = new Map();
  for (const group of groupShiftSegments(rows)) if (group.length > 1) {
    for (const row of group) peers.set(String(row.id), group.filter(other => other.id !== row.id));
  }
  return peers;
}

// A linked continuation can cross a schedule publication boundary without
// publishing unrelated draft shifts (or overriding a specific officer hold).
export function publishedOfficerShifts(rows = [], statuses = [], aliases = []) {
  const identity = new Set(aliases.map(emailKey).filter(Boolean));
  const active = rows.filter(row => row?.id && row.archived !== true && row.is_open !== true && identity.has(emailKey(row.officer_email)));
  const byId = new Map(active.map(row => [String(row.id), row]));
  const statusFor = row => statuses.find(s => s.week_start_date && s.week_end_date && row.shift_date >= s.week_start_date && row.shift_date <= s.week_end_date);
  const held = row => (statusFor(row)?.unpublished_officer_emails || []).some(email => identity.has(emailKey(email)));
  const direct = row => !!statusFor(row)?.is_ready && !held(row);
  return active.filter(row => {
    if (held(row)) return false;
    if (direct(row)) return true;
    const parents = [byId.get(String(row.linked_shift_id || '')), ...active.filter(other=>String(other.linked_shift_id || '')===String(row.id))];
    return parents.some(parent => !!parent && direct(parent) && canLinkShifts(parent, row) &&
      isOvernightShift(parent) && shiftEndDate(parent) === row.shift_date &&
      parent.end_time === row.start_time);
  });
}
