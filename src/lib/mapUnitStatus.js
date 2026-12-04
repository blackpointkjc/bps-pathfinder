export const MAP_UNIT_STATUSES = [
  { id: 'available', label: 'Available', color: '#63e6a2' },
  { id: 'enroute', label: 'En route', color: '#ffd477' },
  { id: 'scene', label: 'On scene', color: '#69d5ff' },
  { id: 'busy', label: 'Busy', color: '#ffa06a' },
  { id: 'offline', label: 'Out of service', color: '#a7b3c3' },
];
const statuses = new Map(MAP_UNIT_STATUSES.map(status => [status.id, status]));

export function mapUnitStatus(value) {
  const status = String(value ?? '').toLowerCase().replace(/[\s_-]+/g, '');
  if (['available', 'active', 'onpatrol'].includes(status)) return statuses.get('available');
  if (['enroute', 'dispatch', 'dispatched'].includes(status)) return statuses.get('enroute');
  if (['onscene', 'arrived'].includes(status)) return statuses.get('scene');
  if (status === 'busy') return statuses.get('busy');
  if (['outofservice', 'offline'].includes(status)) return statuses.get('offline');
  return { id: 'unknown', label: 'Status unknown', color: '#a7b3c3' };
}

export function mapUnitLabel(value, fallback = 'UNIT') {
  return String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9 -]/g, '').slice(0, 20) || fallback;
}

// The Leaflet backup map uses the same badge placement and duty colors as TomTom.
export function leafletUnitBadge(status, unitNumber, fallback) {
  const { color, label } = mapUnitStatus(status);
  const number = mapUnitLabel(unitNumber, fallback);
  return `<span title="${label}" style="position:absolute;z-index:4;left:63px;top:9px;width:12px;height:12px;border:2px solid #fff;border-radius:50%;background:${color};box-shadow:0 0 0 1px #0b1826"></span>
    <span style="position:absolute;z-index:3;top:42px;left:36px;transform:translateX(-50%);color:#fff;background:#07131c;border:1px solid ${color};border-radius:4px;padding:1px 5px;font:800 13px/1.15 Arial,sans-serif;white-space:nowrap">${number}</span>`;
}
