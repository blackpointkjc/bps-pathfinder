import {lookupCallZone,resolveCallZone,callZoneLabel} from '../../base44/shared/cadZone.js';
export {resolveCallZone,callZoneLabel};
export async function lookupDistrict(lat,lng){return lookupCallZone(lat,lng)||'—';}
