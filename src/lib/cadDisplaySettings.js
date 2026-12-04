const STORAGE_KEY = 'bps:cad-display-settings';
export const COMPACT_CAD_ACCOUNT='6ad8de63574c2fb0c92a7ed3';
export const isCompactCadAccount=id=>id===COMPACT_CAD_ACCOUNT;
const storageKey=id=>isCompactCadAccount(id)?STORAGE_KEY+':103:fit-v1':STORAGE_KEY;
const defaults=id=>({...DEFAULTS,scale:isCompactCadAccount(id)?'fit85':'standard'});

/**
 * CommandCentral-style display scaling. Dispatchers run Pathfinder on
 * everything from a laptop to a wall-mounted multi-monitor console, so the
 * workspace scale and layout choices are personal and persisted per browser.
 */
export const CAD_SCALES = [
  { id: 'fit85', label: 'Fit workstation', value: 0.85, note: 'Extra workspace for short displays' },
  { id: 'compact', label: 'Compact', value: 0.9, note: 'Fits more rows on a small screen' },
  { id: 'standard', label: 'Standard', value: 1, note: 'Default CAD sizing' },
  { id: 'large', label: 'Large', value: 1.12, note: 'Larger labels and controls' },
  { id: 'xlarge', label: 'Extra large', value: 1.24, note: 'Larger display' },
  { id: '150', label: '150%', value: 1.5, note: 'High readability' },
  { id: '175', label: '175%', value: 1.75, note: 'Very large controls' },
  { id: '200', label: '200%', value: 2, note: 'Maximum enlargement' },
];

const DEFAULTS = { scale: 'standard', monitor: true, showMap: true };

export function readCadDisplaySettings(userId) {
  const fallback=defaults(userId);
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      scale: CAD_SCALES.some(option => option.id === parsed?.scale) ? parsed.scale : fallback.scale,
      monitor: typeof parsed?.monitor === 'boolean' ? parsed.monitor : DEFAULTS.monitor,
      showMap: typeof parsed?.showMap === 'boolean' ? parsed.showMap : DEFAULTS.showMap,
    };
  } catch {
    return fallback;
  }
}

export function writeCadDisplaySettings(next,userId) {
  const value = {
    scale: CAD_SCALES.some(option => option.id === next?.scale) ? next.scale : defaults(userId).scale,
    monitor: typeof next?.monitor === 'boolean' ? next.monitor : DEFAULTS.monitor,
    showMap: typeof next?.showMap === 'boolean' ? next.showMap : DEFAULTS.showMap,
  };
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(value));
  } catch {
    // A locked-down browser can refuse storage; the in-memory choice still applies.
  }
  return value;
}

export const cadScaleValue = id => CAD_SCALES.find(option => option.id === id)?.value ?? 1;
export function stepCadScale(id,direction){const index=CAD_SCALES.findIndex(x=>x.id===id);return CAD_SCALES[Math.max(0,Math.min(CAD_SCALES.length-1,(index<0?1:index)+Math.sign(direction)))].id;}
