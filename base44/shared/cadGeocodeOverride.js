import {matchesPropertyMonitoringAddress} from './propertyMonitoringAddress.js';

// Richmond's authoritative municipal carriageway locator returned a
// StreetAddress candidate for 3100 Newbourne St: score 70, WGS84.
// The city address-point locator returned no exact building point.
// https://geodev.richmondgov.com/map/rest/services/Geocode/RichmondAddressCarriageway/GeocodeServer
// Verified 2027-01-02; retain the address/road-level precision, not a false exact GPS fix.
const NEWBOURNE = Object.freeze({
  latitude: 37.544197482717,
  longitude: -77.397296330865,
  geo_method: 'block',
  geo_confidence: 'medium',
  geo_approximate: true
});
const SITE = {
  address: 'Richmond, VA 23223',
  property_monitoring_addresses: ['3100 NEWBOURNE ST']
};

export function cadGeocodeOverride(call) {
  const source = String(call?.source || '').toLowerCase().trim();
  const agency = String(call?.agency || '').toUpperCase().trim();
  const location = String(call?.location || call?.address || '').trim();
  // Never map a lookalike in another jurisdiction or replace unrelated calls.
  if (['henrico','chesterfield'].includes(source) || ['HPD','HFD','CCPD','CCFD'].includes(agency)) return null;
  if (source !== 'richmond' && !['RPD','RFD'].includes(agency) && !/\bRICHMOND\b/i.test(location)) return null;
  if (!matchesPropertyMonitoringAddress({...call,location},SITE)) return null;
  return {...NEWBOURNE};
}
