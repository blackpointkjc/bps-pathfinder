export const CAD_DISTRICT_LAYERS = [
  { kind: 'richmond-beat', setting: 'showRichmond113', label: 'Richmond beats 113A / 113B' },
  { kind: 'henrico-district', setting: 'showHenricoDistricts', label: 'Henrico magisterial districts' },
  { kind: 'chesterfield-district', setting: 'showChesterfieldDistricts', label: 'Chesterfield magisterial districts' },
];

export const CAD_DISTRICT_DEFAULTS = Object.fromEntries(CAD_DISTRICT_LAYERS.map(layer => [layer.setting, true]));

export function visibleCadDistricts(boundaries, preferences = {}) {
  const hidden = new Set(CAD_DISTRICT_LAYERS.filter(layer => preferences[layer.setting] === false).map(layer => layer.kind));
  return { ...boundaries, features: boundaries.features.filter(feature => !hidden.has(feature.properties.kind)) };
}
