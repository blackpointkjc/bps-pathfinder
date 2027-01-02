import {cadGeocodeOverride} from "../../shared/cadGeocodeOverride.js";
import {isScheduledPlatformJob} from './scheduledPlatformJob.ts';
const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { createClientFromRequest } from 'npm:@base44/sdk';
import { tomtomGeocode } from './tomtomGeocode.ts';
const __portalReauthAfter = '2026-11-01T22:38:04.000Z';
async function __portalLoginIsCurrent(request,sdk,user){
 try{
  if(!user||user.disabled||user.termination_date||['suspended','denied','terminated'].includes(String(user.account_status||'').toLowerCase())||['suspended','terminated'].includes(String(user.employment_status||'').toLowerCase()))return false;
  const token=String(request.headers.get('authorization')||request.headers.get('on-behalf-of')||'').replace(/^Bearer\s+/i,'');
  if(!token)return false;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(v=>v.toString(16).padStart(2,'0')).join('');
  const rows=await sdk.asServiceRole.entities.PortalAuthSession.filter({token_hash:hash},'-created_date',1),session=rows[0];
  return !!session&&session.user_id===user.id&&!session.revoked&&Date.parse(session.started_at)>=Date.parse(__portalReauthAfter)&&Date.now()-Date.parse(session.last_activity_at)<13*60*60*1000;
 }catch{return false;}
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// ─── Jurisdiction boundaries (rough bounding boxes) ───────────────────────────
const JURISDICTION_BOUNDS = {
    richmond:     { minLat: 37.456, maxLat: 37.618, minLon: -77.519, maxLon: -77.373 },
    henrico:      { minLat: 37.490, maxLat: 37.680, minLon: -77.690, maxLon: -77.340 },
    chesterfield: { minLat: 37.230, maxLat: 37.490, minLon: -77.750, maxLon: -77.280 },
};

// Default center points for each jurisdiction (fallback of last resort)
const JURISDICTION_CENTERS = {
    richmond:     { lat: 37.5407, lon: -77.4360 },
    henrico:      { lat: 37.5930, lon: -77.5000 },
    chesterfield: { lat: 37.3600, lon: -77.5400 },
};

// ─── Determine jurisdiction from agency string ─────────────────────────────────
function getJurisdiction(agency = '', location = '') {
    const ag = agency.toUpperCase();
    const loc = location.toUpperCase();
    if (ag.includes('HENRICO') || ag.includes('HPD') || ag.includes('HCPD') || ag.includes('HFD') || ag.includes('HCFD'))
        return 'henrico';
    if (ag.includes('CHESTERFIELD') || ag.includes('CCPD') || ag.includes('CFD') || ag.includes('CCFD'))
        return 'chesterfield';
    if (loc.includes('HENRICO')) return 'henrico';
    if (loc.includes('CHESTERFIELD')) return 'chesterfield';
    return 'richmond';
}

// ─── Validate a lat/lon falls within a jurisdiction boundary ──────────────────
function withinBounds(lat, lon, jurisdiction) {
    const b = JURISDICTION_BOUNDS[jurisdiction];
    if (!b) return true; // Unknown jurisdiction, allow
    return lat >= b.minLat && lat <= b.maxLat && lon >= b.minLon && lon <= b.maxLon;
}

// ─── Parse location string into structured components ─────────────────────────
function parseLocation(location) {
    const loc = location.trim();

    // Intersection: "STREET A / STREET B" or "STREET A & STREET B"
    if (/[\/&]/.test(loc)) {
        const parts = loc.split(/[\/&]/).map(s => s.trim()).filter(Boolean);
        if (parts.length === 2) {
            return { type: 'intersection', street1: parts[0], street2: parts[1] };
        }
    }

    // Block address: "1600 Block WILLOW LAWN DR" or "7700 Block E Parham Rd"
    const blockMatch = loc.match(/^(\d+)\s+(?:Block\s+)?(.+)$/i);
    if (blockMatch) {
        const blockNum = parseInt(blockMatch[1]);
        const street = blockMatch[2].trim();
        // Round to nearest 100 for block midpoint
        const blockMidpoint = Math.floor(blockNum / 100) * 100 + 50;
        return { type: 'block', blockNum, blockMidpoint, street, fullAddress: `${blockMidpoint} ${street}` };
    }

    // Plain street name only
    return { type: 'street', street: loc };
}

// ─── Census Geocoder ──────────────────────────────────────────────────────────
async function censuGeocode(addressStr) {
    const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encodeURIComponent(addressStr)}&benchmark=2020&format=json`;
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
            if (!res.ok) { await sleep(2000); continue; }
            const data = await res.json();
            const match = data?.result?.addressMatches?.[0];
            if (match) {
                return { lat: parseFloat(match.coordinates.y), lon: parseFloat(match.coordinates.x) };
            }
            return null;
        } catch (e) {
            if (attempt === 0) await sleep(2000);
        }
    }
    return null;
}

// ─── Photon fallback geocoder ─────────────────────────────────────────────────
async function photonGeocode(addressStr) {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(addressStr)}&limit=3&lang=en`;
    try {
        const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) return null;
        const data = await res.json();
        // Filter to Virginia features
        const vaFeature = data?.features?.find(f => {
            const props = f.properties;
            return props.country === 'United States of America' &&
                   (props.state === 'Virginia' || props.state === 'VA');
        });
        const feat = vaFeature || data?.features?.[0];
        if (feat) {
            return { lat: feat.geometry.coordinates[1], lon: feat.geometry.coordinates[0] };
        }
        return null;
    } catch (e) {
        return null;
    }
}

// ─── City suffix by jurisdiction ───────────────────────────────────────────────
function cityForJurisdiction(jurisdiction) {
    if (jurisdiction === 'henrico') return 'Henrico County, VA';
    if (jurisdiction === 'chesterfield') return 'Chesterfield County, VA';
    return 'Richmond, VA';
}

// ─── Main geocoding function with confidence scoring ──────────────────────────
async function smartGeocode(location, agency) {
    const jurisdiction = getJurisdiction(agency, location);
    const city = cityForJurisdiction(jurisdiction);
    const correction = cadGeocodeOverride({location,agency,source:jurisdiction});
    if (correction) return correction;
    const parsed = parseLocation(location);
    // Map actual CAD addresses with TomTom first; retain Census/Photon
    // for records TomTom cannot locate. No center-of-jurisdiction pin guessing.
    const tomtom = await tomtomGeocode(`${location}, ${city}`);
    if (tomtom && withinBounds(tomtom.lat,tomtom.lon,jurisdiction)) {
        return {latitude:tomtom.lat,longitude:tomtom.lon,geo_method:'tomtom',
            geo_confidence:tomtom.geo_confidence,geo_approximate:tomtom.geo_approximate};
    }


    // ── Strategy 1: Full address (block midpoint) ──
    if (parsed.type === 'block') {
        const attempts = [
            `${parsed.fullAddress}, ${city}`,
            `${parsed.blockNum} ${parsed.street}, ${city}`,
        ];
        for (const addr of attempts) {
            let coords = await censuGeocode(addr);
            if (!coords) coords = await photonGeocode(addr);
            if (coords && withinBounds(coords.lat, coords.lon, jurisdiction)) {
                return { latitude: coords.lat, longitude: coords.lon, geo_confidence: 'medium', geo_method: 'block', geo_approximate: true };
            }
        }
    }

    // ── Strategy 2: Intersection (both streets geocoded, averaged) ──
    if (parsed.type === 'intersection') {
        const addr = `${parsed.street1} and ${parsed.street2}, ${city}`;
        let coords = await censuGeocode(addr);
        if (!coords) coords = await photonGeocode(addr);
        if (coords && withinBounds(coords.lat, coords.lon, jurisdiction)) {
            return { latitude: coords.lat, longitude: coords.lon, geo_confidence: 'medium', geo_method: 'intersection', geo_approximate: true };
        }
        // Try just first street
        coords = await photonGeocode(`${parsed.street1}, ${city}`);
        if (coords && withinBounds(coords.lat, coords.lon, jurisdiction)) {
            return { latitude: coords.lat, longitude: coords.lon, geo_confidence: 'low', geo_method: 'street', geo_approximate: true };
        }
    }

    // ── Strategy 3: Plain street — geocode with city ──
    if (parsed.type === 'street') {
        const addr = `${parsed.street}, ${city}`;
        let coords = await photonGeocode(addr);
        if (coords && withinBounds(coords.lat, coords.lon, jurisdiction)) {
            return { latitude: coords.lat, longitude: coords.lon, geo_confidence: 'low', geo_method: 'street', geo_approximate: true };
        }
    }

    // ── Strategy 4: Retry as full raw string ──
    let coords = await censuGeocode(`${location}, ${city}`);
    if (!coords) coords = await photonGeocode(`${location}, ${city}`);
    if (coords && withinBounds(coords.lat, coords.lon, jurisdiction)) {
        // Determine method/confidence based on parsed type
        const method = parsed.type === 'block' ? 'block' : parsed.type === 'intersection' ? 'intersection' : 'street';
        return { latitude: coords.lat, longitude: coords.lon, geo_confidence: 'low', geo_method: method, geo_approximate: true };
    }

    // ── Unmappable ──
    return null;
}

// ─── Main handler ─────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
    try {
        const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
        const body=await req.json().catch(()=>({}));
        const rawUser=await base44.auth.me().catch(()=>null);
        const scheduled=isScheduledPlatformJob(rawUser,body);
        const user=__portalAppIdentity(rawUser);
        if(!scheduled){
          if(!user||user.is_service||!await __portalLoginIsCurrent(req,base44,user))return Response.json({error:'Current authorized portal session required'},{status:401});
          if((user.additional_roles||[]).some(r=>['visitor','client','student'].includes(String(r).toLowerCase()))||['visitor','client','student'].includes(String(user.user_type||'').toLowerCase()))return Response.json({error:'Operational access required'},{status:403});
        }
        if(!scheduled&&user.role!=='admin')return Response.json({error:'Administrator access required'},{status:403});
        const limit = scheduled?5:Math.min(Math.max(parseInt(body?.limit)||5,1),50);
        const forceRetry = !scheduled&&body?.force_retry === true;
        const retryRounds = scheduled?1:Math.min(Math.max(parseInt(body?.retry_rounds)||3,1),5);

        const allCalls = await base44.asServiceRole.entities.DispatchCall.list('-created_date', 500);

        // Missing = no coords OR not yet evaluated (no geo_confidence set)
        const missingCoords = allCalls.filter(c =>
            (!c.latitude || !c.longitude ||
             parseFloat(c.latitude) === 0 || parseFloat(c.longitude) === 0) &&
            (forceRetry || c.geo_confidence !== 'unmappable')
        ).sort((a,b)=>(Date.parse(a.geo_last_attempt_at)||0)-(Date.parse(b.geo_last_attempt_at)||0));

        console.log(`Found ${missingCoords.length} calls to geocode out of ${allCalls.length} total`);

        // Analytics
        const analytics = {
            total: allCalls.length,
            exact: allCalls.filter(c => c.geo_confidence === 'high').length,
            approximate: allCalls.filter(c => c.geo_approximate === true).length,
            unmappable: allCalls.filter(c => c.geo_confidence === 'unmappable').length,
            unprocessed: missingCoords.length,
        };

        const MAX = limit; // Automation passes 5; manual button can pass up to 50
        if(body.dry_run===true)return Response.json({success:true,dry_run:true,analytics});
        const deadline=Date.now()+45000;
        let geocoded = 0, writeFailed=0, deferred=0;
        let failed = 0;

        for (const call of missingCoords.slice(0, MAX)) {
            if(Date.now()>deadline){deferred++;continue;}
            if(!String(call.location||'').trim()){deferred++;continue;}
            let result = null;
            for (let round = 1; round <= retryRounds; round++) {
                result = await smartGeocode(call.location, call.agency);
                if (result) break;
                if (round < retryRounds) {
                    console.log(`↻ Retry ${round + 1}/${retryRounds}: ${call.location} [${call.agency || 'unknown'}]`);
                    await sleep(1500 * round);
                }
            }

            if(scheduled&&!result){try{await base44.asServiceRole.entities.DispatchCall.update(call.id,{geo_last_attempt_at:new Date().toISOString()});failed++;}catch{writeFailed++;}continue;}
            const updateData = result
                ? {
                    geo_last_attempt_at:new Date().toISOString(),
                    latitude: result.latitude,
                    longitude: result.longitude,
                    geo_confidence: result.geo_confidence,
                    geo_method: result.geo_method,
                    geo_approximate: result.geo_approximate,
                }
                : {
                    geo_confidence: 'unmappable',
                    geo_method: 'none',
                    geo_approximate: false,
                };

            if (result) {
                console.log(`✅ [${result.geo_confidence.toUpperCase()}/${result.geo_method}] ${call.location} -> (${result.latitude.toFixed(4)}, ${result.longitude.toFixed(4)})`);

            } else {
                console.log(`🚫 [UNMAPPABLE] ${call.location} [${call.agency}]`);

            }

            // Retry once on rate limit
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    await base44.asServiceRole.entities.DispatchCall.update(call.id, updateData);
                    if(result)geocoded++;else failed++;
                    break;
                } catch (err) {
                    if (attempt === 0) await sleep(1500);else writeFailed++;
                }
            }

            await sleep(scheduled?350:4000);
        }

        return Response.json({
            success: writeFailed===0,
            analytics,
            batch: { geocoded, failed, write_failed:writeFailed, deferred, skipped: Math.max(0, missingCoords.length - MAX) },
            message: `Geocoded ${geocoded}, could not map ${failed} after ${retryRounds} retry rounds. ${Math.max(0, missingCoords.length - MAX)} skipped for next run.`
        },{status:writeFailed?503:200});

    } catch (error) {
        console.error('geocodeMissingCalls failed:', error);
        return Response.json({ error: error.message }, { status: 500 });
    }
});