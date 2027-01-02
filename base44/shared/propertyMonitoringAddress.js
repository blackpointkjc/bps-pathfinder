// Explicit CAD addresses are independent of officer geofences and coordinates.
// Match a precise civic address or its exact block-form feed representation.
function normalizeAddress(value, propertyAddress) {
  let text = String(value || '').toUpperCase().trim()
    .replace(/^RICH:\s*/, '').replace(/^(\d+)\s*-\s*/, '$1 ').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/\bRICHMOND\b/i.test(String(propertyAddress || ''))) {
    text = text.replace(/\s+RICHMOND(?:\s+(?:VA|VIRGINIA))?(?:\s+\d{5}(?:-\d{4})?)?$/, '');
  }
  text = text.replace(/\s+(?:APT|APARTMENT|UNIT|STE|SUITE)\s+[A-Z0-9-]+$/, '')
    .replace(/\s+#[A-Z0-9-]+$/, '')
    .replace(/^(\d+)\s+(?:BLK|BLOCK)(?:\s+OF)?\s+/, '$1 ')
    .replace(/\bNORTH\b/g, 'N').replace(/\bSOUTH\b/g, 'S')
    .replace(/\bEAST\b/g, 'E').replace(/\bWEST\b/g, 'W')
    .replace(/\bSTREET\b/g, 'ST').replace(/\bAVENUE\b/g, 'AVE')
    .replace(/\bROAD\b/g, 'RD').replace(/\bBOULEVARD\b/g, 'BLVD')
    .replace(/\bLANE\b/g, 'LN').replace(/\bDRIVE\b/g, 'DR')
    .replace(/\bCOURT\b/g, 'CT').replace(/\bPLACE\b/g, 'PL').trim();
  return /^\d+ [A-Z0-9][A-Z0-9 -]*$/.test(text) ? text : '';
}

export function matchesPropertyMonitoringAddress(call, property) {
  if (!property || property.active === false || property.enabled === false ||
      property.property_monitoring_enabled === false ||
      !Array.isArray(property.property_monitoring_addresses)) return false;
  // An explicit other GRAC jurisdiction cannot match a Richmond site by text alone.
  if (/\bRICHMOND\b/i.test(String(property.address || ''))) {
    const source = String(call?.source || '').toLowerCase();
    const agency = String(call?.agency || '').toUpperCase();
    if (['henrico', 'chesterfield'].includes(source) || ['HPD', 'HFD', 'CCPD', 'CCFD'].includes(agency)) return false;
  }
  const address = normalizeAddress(call?.location || call?.address, property.address);
  return Boolean(address && property.property_monitoring_addresses.some(value =>
    normalizeAddress(value, property.address) === address));
}
