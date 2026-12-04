import {groupMapUnits,mapUnitPresentation,mapUnitKey,unitZoomExpression,unitZoomOffset,NAVIGATION_PATROL_ZOOM} from '@/lib/mapUnitGrouping';
import MapUnitGroupDetails from './MapUnitGroupDetails';
import {useOwnLocationHidden} from '@/lib/useOwnLocationVisibility';
import { mapUnitLabel, mapUnitStatus } from '@/lib/mapUnitStatus';
import interceptorFront from './assets/bps-interceptor-front.png?inline';
import interceptorRear from './assets/bps-interceptor-rear.png?inline';
import useLiveMapWindow from '@/hooks/useLiveMapWindow';
import {isLiveMapCall} from '../../../base44/functions/_shared/callFeedPolicy.js';
import {incidentPriority} from '@/lib/incidentPriority';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Shield, MapPin, Crosshair, CloudSun } from 'lucide-react';
import useActiveDistress,{distressPosition} from '@/lib/useActiveDistress';
import { appParams } from '@/lib/app-params';
import { getVisibleEmergencyStations } from '@/lib/emergencyStationCatalog';
import { POLICE_STATIONS } from './PoliceStationMarkers';
import { precincts } from './PrecinctMarkers';
import { jails } from './JailMarkers';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerCode from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw';

let inlinedMaplibreWorkerURL = null;
const workerURL = () => {
  if (!inlinedMaplibreWorkerURL) {
    // Private Base44 apps can deny unauthenticated worker-file downloads.
    // A same-document Blob worker needs no additional auth or network fetch.
    inlinedMaplibreWorkerURL = URL.createObjectURL(new Blob([maplibreWorkerCode], {type:'text/javascript'}));
  }
  return inlinedMaplibreWorkerURL;
};

const coords = (point) => Array.isArray(point) && point.length >= 2
  && [point[0],point[1]].every(n => Number.isFinite(Number(n)))
  && Math.abs(Number(point[0])) <= 90 && Math.abs(Number(point[1])) <= 180;
const mapped = (latitude, longitude) => latitude != null && longitude != null
  && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude))
  && Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180
  && !(Number(latitude) === 0 && Number(longitude) === 0);
const marker = (id, lat, lon, properties={}) => ({type:'Feature', id: String(id),
  geometry:{type:'Point',coordinates:[Number(lon),Number(lat)]},properties});
const featureCollection = features => ({type:'FeatureCollection',features});
// Shared geofence shape for read-only maps; editing still uses the precision
// boundary editor. Coordinates remain in canonical [lat,lon] within the app.
const geofenceFeature=(config)=>{
  if(!config)return null;
  const parse=point=>Array.isArray(point)?[Number(point[0]),Number(point[1])]:[Number(point?.lat??point?.latitude),Number(point?.lng??point?.longitude)];
  let points=(Array.isArray(config.polygon)?config.polygon:[]).map(parse).filter(p=>coords(p));
  if(points.length<3){
    const center=parse(config.center),radius=Number(config.radiusMeters||0);
    if(!coords(center)||!Number.isFinite(radius)||radius<=0)return null;
    const lat=center[0],lng=center[1],r=Math.min(100000,radius),earthLat=111320;
    const earthLng=Math.max(2000,111320*Math.cos(lat*Math.PI/180));
    points=Array.from({length:48},(_,index)=>{
      const angle=(index/48)*Math.PI*2;
      return [lat+Math.cos(angle)*r/earthLat,lng+Math.sin(angle)*r/earthLng];
    });
  }
  const ring=points.map(point=>[point[1],point[0]]);
  ring.push([...ring[0]]);
  return {type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[ring]}};
};
// Preserve the CAD symbology from the original Pathfinder map: blue PD calls,
// red fire, amber EMS, priority/approximate rings, and officer
// patrol shields. MapLibre canvas icons are local and work through private
// Base44 without an external image host or extra geocoding requests.
const callType = call => {
  const incident=String(call.incident||'').toLowerCase();
  const agency=String(call.agency||'').toUpperCase();
  if(/ems|medical|ambulance|unconscious|overdose|stroke|cardiac/.test(incident))return 'ems';
  if(agency.includes('FD')||/fire|smoke|alarm/.test(incident))return 'fire';
  return 'police';
};
const unitPosition = unit => {
  const eligible = unit?.live_location_hidden !== true
    && (unit?.session_active === true || unit?.presence_online === true || unit?.map_visible === true);
  if(!eligible)return null;
  const timestamp = value => Number.isFinite(Date.parse(value)) ? Date.parse(value) : 0;
  const entries = [
    {latitude:unit.latitude,longitude:unit.longitude,at:timestamp(unit.gps_updated_at)},
    {latitude:unit.coarse_latitude,longitude:unit.coarse_longitude,at:timestamp(unit.coarse_gps_updated_at)},
    {latitude:unit.last_known_latitude,longitude:unit.last_known_longitude,at:timestamp(unit.last_gps_updated_at)},
  ].filter(pos=>mapped(pos.latitude,pos.longitude)).sort((a,b)=>b.at-a.at);
  return entries[0] || null;
};
const unitShieldIcon = unit => {
  const state=mapUnitStatus(unit.status).id;
  return ['enroute','scene','busy','offline'].includes(state) ? `bps-unit-${state}` : 'bps-unit-shield';
};
const cadCallIcon = call => {
  const kind=callType(call);
  const approximate=call.geo_approximate===true;
  const priority=incidentPriority(call);
  const arrived=/arrived|arv|on scene/i.test(String(call.status||''));
  return `${kind}${approximate?'-approx':''}${priority==='critical'?'-p1':priority==='high'?'-p2':''}${arrived?'-arrived':''}`;
};
let vehicleImages;
function loadVehicleImages() {
  vehicleImages ??= Promise.all(Object.entries({
    'bps-interceptor-front': interceptorFront,
    'bps-interceptor-rear': interceptorRear,
  }).map(async ([name, source]) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth + 16;
    canvas.height = image.naturalHeight + 16;
    const context = canvas.getContext('2d');
    context.shadowColor = '#fff4c7';
    context.shadowBlur = 8;
    context.drawImage(image, 8, 8);
    context.drawImage(image, 8, 8);
    context.shadowBlur = 0;
    context.drawImage(image, 8, 8);
    return [name, context.getImageData(0, 0, canvas.width, canvas.height)];
  })).catch(() => []);
  return vehicleImages;
}

function addUnitStatusLayers(map, source, badgeOffset) {
  for(const [slot,dx,suffix] of [['center',0,''],['left',-42,'-left'],['right',42,'-right']]){
    map.addLayer({id:source+'-status'+suffix,type:'circle',source,filter:['all',['==',['get','slot'],slot],['!=',['get','kind'],'group']],
      paint:{'circle-radius':unitZoomExpression(5),'circle-translate':unitZoomOffset(badgeOffset[0]+dx,badgeOffset[1]),'circle-translate-anchor':'viewport',
        'circle-pitch-alignment':'viewport','circle-color':['get','statusColor'],'circle-stroke-color':'#fff','circle-stroke-width':unitZoomExpression(1.8)}});
  }
  map.addLayer({id:source+'-label',type:'symbol',source,
    layout:{'text-field':['get','label'],'text-size':['interpolate',['linear'],['zoom'],10,10,14,11,18,13,19,14],'text-anchor':'top','text-offset':['get','labelOffset'],
      'text-pitch-alignment':'viewport','text-rotation-alignment':'viewport',
      'text-allow-overlap':true,'text-ignore-placement':true},
    paint:{'text-color':'#fff','text-halo-color':'#07131c','text-halo-width':2.5}});
  map.addLayer({id:source+'-group-count',type:'symbol',source,filter:['==',['get','kind'],'group'],
    layout:{'text-field':['get','countLabel'],'text-size':['interpolate',['linear'],['zoom'],10,10,14,11,18,14,19,15],'text-anchor':'center','text-offset':[1.8,-1.25],
      'text-pitch-alignment':'viewport','text-rotation-alignment':'viewport','text-allow-overlap':true,'text-ignore-placement':true},
    paint:{'text-color':'#fff','text-halo-color':'#1d4ed8','text-halo-width':5}});
}

function registerCadIcons(map){
  const size=80, ratio=2;
  const canvas=document.createElement('canvas');
  canvas.width=size;canvas.height=size;
  const context=canvas.getContext('2d');
  const register=(name,draw)=>{
    if(map.hasImage(name))return;
    context.clearRect(0,0,size,size);
    draw(context);
    map.addImage(name,context.getImageData(0,0,size,size),{pixelRatio:ratio});
  };
  const circle=(ctx,x,y,r,fill,stroke='#fff',width=5)=>{
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
    ctx.fillStyle=fill;ctx.fill();ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke();
  };
  for(const type of ['police','fire','ems']){
    for(const approximate of [false,true])for(const priority of ["critical","high","medium"])for(const arrived of [false,true]){
      register(`bps-${type}${approximate?'-approx':''}${priority==='critical'?'-p1':priority==='high'?'-p2':''}${arrived?'-arrived':''}`,ctx=>{
        const fill={police:'#1e40af',fire:'#dc2626',ems:'#d97706'}[type];
        circle(ctx,40,40,32,fill,priority==='critical'?'#ef4444':priority==='high'?'#facc15':'#fff',approximate?3:6);
        ctx.fillStyle='#fff';ctx.font=type==='fire'||type==='ems' ? '32px "Apple Color Emoji","Segoe UI Emoji",sans-serif' : '900 27px Arial,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText(({police:'PD',fire:'🔥',ems:'🚑'})[type],40,42);
        // Active/arrived status dot like the existing CAD markers.
        circle(ctx,64,16,10,arrived?'#10b981':'#ef4444','#fff',3);
        if(approximate){ctx.beginPath();ctx.arc(40,40,36,0,Math.PI*2);ctx.setLineDash([7,5]);ctx.lineWidth=4;ctx.strokeStyle='#fbbf24';ctx.stroke();ctx.setLineDash([]);}
      });
    }
  }
  register('bps-unit-shield',ctx=>{
    ctx.beginPath();ctx.moveTo(40,5);ctx.lineTo(69,17);ctx.lineTo(66,48);ctx.quadraticCurveTo(60,66,40,75);ctx.quadraticCurveTo(20,66,14,48);ctx.lineTo(11,17);ctx.closePath();
    ctx.fillStyle='#0f3b68';ctx.fill();ctx.strokeStyle='#dbeafe';ctx.lineWidth=5;ctx.stroke();
    circle(ctx,40,36,18,'#e5eef8','#60a5fa',4);
    ctx.fillStyle='#0c4a6e';ctx.font='900 24px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('★',40,36);
  });
  for(const [state,color] of Object.entries({enroute:'#ef4444',scene:'#22c55e',busy:'#f59e0b',offline:'#64748b',supervisor:'#facc15'})){
    register(`bps-unit-${state}`,ctx=>{
      ctx.beginPath();ctx.moveTo(40,5);ctx.lineTo(69,17);ctx.lineTo(66,48);ctx.quadraticCurveTo(60,66,40,75);ctx.quadraticCurveTo(20,66,14,48);ctx.lineTo(11,17);ctx.closePath();
      ctx.fillStyle='#0f3b68';ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=6;ctx.stroke();
      circle(ctx,40,36,18,'#e5eef8',color,4);
      ctx.fillStyle='#0c4a6e';ctx.font='900 24px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('★',40,36);
    });
  }
  register('bps-self-shield',ctx=>{
    ctx.beginPath();ctx.moveTo(40,5);ctx.lineTo(69,17);ctx.lineTo(66,48);ctx.quadraticCurveTo(60,66,40,75);ctx.quadraticCurveTo(20,66,14,48);ctx.lineTo(11,17);ctx.closePath();
    ctx.fillStyle='#124776';ctx.fill();ctx.strokeStyle='#67e8f9';ctx.lineWidth=5;ctx.stroke();
    circle(ctx,40,36,18,'#edf6ff','#38bdf8',4);
    ctx.fillStyle='#0c4a6e';ctx.font='900 24px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('★',40,36);
  });
  for(const kind of ['police','fire','rescue','jail']){
    register(`bps-facility-${kind}`,ctx=>{
      circle(ctx,40,40,33,({police:'#1e40af',fire:'#dc2626',rescue:'#d97706',jail:'#7c3aed'})[kind],'#fff',5);
      ctx.font='900 23px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff';
      ctx.fillText(({police:'PD',fire:'FD',rescue:'EMS',jail:'JAIL'})[kind],40,40);
    });
  }
  register('bps-search-pin',ctx=>{circle(ctx,40,40,29,'#10b981','#fff',6);circle(ctx,40,40,9,'#fff','#fff',1);});
  register('bps-destination-pin',ctx=>{circle(ctx,40,40,29,'#f97316','#fff',6);circle(ctx,40,40,9,'#fff','#fff',1);});
}

// Base44 resolves function routes under the *app's own origin*. Cross-origin
// base44.app URLs can fail credentialed tile-worker requests (wildcard CORS).
// Use same-origin /functions, both in published and preview apps.
const sdkProxyBase = () => `${window.location.origin}/functions/tomtomMapProxy`;
// Keep a useful street-level close-up. The unrestricted MapLibre zoom (22)
// exceeds the practical detail of TomTom's driving basemap and can show
// empty tiles/obscuring 3D perspective at the far end of pinch-wheel zoom.
const TOMTOM_CLOSE_ZOOM = 18.5;
const TOMTOM_CLOSE_PITCH = 30;
const safeZoom = value => Math.min(TOMTOM_CLOSE_ZOOM, Number(value) || 16);

/** TomTom main CAD map, with automatic fallback to the original map on failure. */
export default function TomTomSdkMapPreview({onClose,currentLocation,selfUnitNumber,selfStatus,selfUserId,selfOfficer=null,activeCalls=[],otherUnits=[],route=[],destination,mapTheme='day',navigation=null,onCallClick,embedded=false,heading=null,onSelectPoint,onMapUnavailable,onMapReady,searchPins=[],selectedPin=null,speedMph=0,recenterRevision=0,mapPickEnabled=false,facilityFilters={},showPoliceStations=true,showFireStations=true,showJails=true,onSelectFacility,initialCenter=null,fitMarkers=false,geofence=null,allowBlankMapFallback=false,showDistress=false,centerDistress=false,tacticalCamera=null,districtOverlays=null,patrolView=false}) {
  const recentMapCalls=useLiveMapWindow(activeCalls);
  const distressAlerts=useActiveDistress(showDistress);
  const centeredDistressRef=useRef(new Set());
  const elementRef=useRef(null);
  const sdkRef=useRef(null);
  const clickRef=useRef(onCallClick);
  const callsRef=useRef(recentMapCalls);
  const facilitiesRef=useRef([]);
  const userInteractedRef=useRef(false);
  const mapClickEnabledRef=useRef(mapPickEnabled);
  const lastFollowAtRef=useRef(0);
  const onSelectPointRef=useRef(onSelectPoint);
  const onSelectFacilityRef=useRef(onSelectFacility);
  const onMapUnavailableRef=useRef(onMapUnavailable);
  const onMapReadyRef=useRef(onMapReady);
  const ownLocationHidden=useOwnLocationHidden(selfUserId);
  const [selectedUnitKey,setSelectedUnitKey]=useState(null);
  const navigationActive=Boolean(navigation);
  const unitGroups=useMemo(()=>{
    const rows=(otherUnits||[]).filter(u=>!selfUserId||String(u.id||u.user_id)!==String(selfUserId)).map(unit=>{
      const position=unitPosition(unit);
      if(!position)return null;
      const stale=!position.at||Date.now()-position.at>45000;
      return {...unit,latitude:Number(position.latitude),longitude:Number(position.longitude),location_state:stale?'last_known':unit.location_state};
    }).filter(Boolean);
    if(!ownLocationHidden&&coords(currentLocation))rows.push({...selfOfficer,id:selfUserId||'self',unit_number:selfUnitNumber||selfOfficer?.unit_number||'YOU',status:selfStatus,self:true,session_active:true,latitude:Number(currentLocation[0]),longitude:Number(currentLocation[1])});
    return groupMapUnits(rows);
  },[otherUnits,currentLocation,selfUserId,selfUnitNumber,selfStatus,selfOfficer,ownLocationHidden]);
  const selectedMembers=selectedUnitKey?unitGroups.flatMap(g=>g.id===selectedUnitKey?g.members:g.members.filter(u=>mapUnitKey(u)===selectedUnitKey)):[];
  const cadDataRef=useRef({unitGroups,currentLocation,navigationActive,selfUnitNumber,selfStatus,activeCalls:recentMapCalls,otherUnits,route,destination,searchPins,selectedPin,facilityFilters,showPoliceStations,showFireStations,showJails,geofence,distressAlerts,centerDistress,districtOverlays});
  const layerSnapshotRef=useRef({});
  const trafficRef=useRef({flow:null,incidents:null});
  const trafficModulesRef=useRef(null);
  const trafficInitRef=useRef(false);
  const terrainInitRef=useRef(false);
  const perspectiveInitRef=useRef(false);
  const markerFitRef=useRef(false);
  const mapReadyRef=useRef(false);
  const activeThemeRef=useRef(mapTheme);
  const requestedThemeRef=useRef(mapTheme);
  const cleanupRef=useRef(null);
  const tileErrorsRef=useRef(0);
  const [trafficVisible,setTrafficVisible]=useState(false);
  const [trafficLoading,setTrafficLoading]=useState(false);
  const [trafficReady,setTrafficReady]=useState(false);
  const [ready,setReady]=useState(false);
  const [error,setError]=useState('');
  const [resourceStatus,setResourceStatus]=useState('Checking map resources…');
  const [renderStatus,setRenderStatus]=useState('Initializing renderer…');
  clickRef.current=onCallClick;
  onSelectPointRef.current=onSelectPoint;
  onSelectFacilityRef.current=onSelectFacility;
  onMapUnavailableRef.current=onMapUnavailable;
  onMapReadyRef.current=onMapReady;
  cadDataRef.current={unitGroups,currentLocation,navigationActive,selfUnitNumber,selfStatus,activeCalls:recentMapCalls,otherUnits,route,destination,searchPins,selectedPin,facilityFilters,showPoliceStations,showFireStations,showJails,geofence,distressAlerts,centerDistress,districtOverlays};
  mapClickEnabledRef.current=mapPickEnabled;
  // A traffic style reload creates new sources. Immediately repopulate them
  // from the latest CAD snapshot instead of waiting for the next GPS update.
  const syncCadData=(map)=>{
    if(!map || !map.getSource('pathfinder-calls'))return;
    const snapshot=cadDataRef.current;
    const districtSource=map.getSource('pathfinder-districts');
    if(districtSource && (layerSnapshotRef.current.districtSource!==districtSource || layerSnapshotRef.current.districtOverlays!==snapshot.districtOverlays)){
      districtSource.setData(snapshot.districtOverlays || featureCollection([]));
      layerSnapshotRef.current.districtSource=districtSource;
      layerSnapshotRef.current.districtOverlays=snapshot.districtOverlays;
    }
    // The GPS marker updates every few seconds. Do not rebuild hundreds of CAD
    // icons and unit features unless those collections or their map source
    // actually changed (e.g. a theme/style reload).
    const previous=layerSnapshotRef.current;
    const callSource=map.getSource('pathfinder-calls');
    if (snapshot.activeCalls!==previous.calls || callSource!==previous.callSource) {
      const calls=(snapshot.activeCalls||[]).filter(call=>isLiveMapCall(call));
      callsRef.current=calls;
      callSource?.setData(featureCollection(calls.map(call=>marker(call.id,call.latitude,call.longitude,{id:call.id,priority:incidentPriority(call),label:(call.pathfinder_local_response?'LOCAL · ':'')+String(call.incident||call.call_type||'CAD call').slice(0,42),icon:`bps-${cadCallIcon(call)}`} ))));
      previous.calls=snapshot.activeCalls;
      previous.callSource=callSource;
    }
    const distressSource=map.getSource('pathfinder-distress');
    if(distressSource&&(snapshot.distressAlerts!==previous.distress||distressSource!==previous.distressSource)){
      const located=snapshot.distressAlerts.map(alert=>({alert,pos:distressPosition(alert)})).filter(row=>row.pos);
      distressSource.setData(featureCollection(located.map(({alert,pos})=>marker(alert.id,pos[0],pos[1],{label:'SOS · UNIT '+(alert.unit_number||'UNKNOWN')}))));
      previous.distress=snapshot.distressAlerts;previous.distressSource=distressSource;
      if(snapshot.centerDistress){const newest=located.find(({alert})=>!centeredDistressRef.current.has(alert.id));if(newest){centeredDistressRef.current.add(newest.alert.id);map.easeTo({center:[newest.pos[1],newest.pos[0]],zoom:Math.max(map.getZoom(),15),duration:350});}}
    }
    const unitSource=map.getSource('pathfinder-units');
    const unitsChanged=snapshot.unitGroups!==previous.unitGroups||unitSource!==previous.unitSource||snapshot.navigationActive!==previous.navigationActive;
    if(unitsChanged){
      const entries=mapUnitPresentation(snapshot.unitGroups);
      unitSource?.setData(featureCollection(entries.map(entry=>{
        const u=entry.unit;
        const key=u?mapUnitKey(u):entry.id;
        return marker(key,entry.latitude,entry.longitude,{
          key,kind:entry.kind,slot:entry.offset<0?'left':entry.offset>0?'right':'center',
          vehicle:u?.self&&snapshot.navigationActive?'bps-interceptor-rear':'bps-interceptor-front',
          icon:u?unitShieldIcon(u):'bps-unit-shield',
          label:u?mapUnitLabel(u.unit_number||u.unitName,u.self?'YOU':'UNIT'):entry.count+' UNITS',
          countLabel:entry.kind==='group'?String(entry.count):'',
          statusColor:u?mapUnitStatus(u.status).color:'#60a5fa',
          iconOffset:[entry.offset/1.05,0],labelOffset:[entry.offset/13,1.45]
        });
      })));
      previous.unitGroups=snapshot.unitGroups;previous.unitSource=unitSource;previous.navigationActive=snapshot.navigationActive;
    }
    if(fitMarkers&&!markerFitRef.current&&snapshot.unitGroups.length&&map.getZoom){
      markerFitRef.current=true;
      const coordsArray=snapshot.unitGroups.flatMap(g=>g.members.map(u=>[Number(u.longitude),Number(u.latitude)]));
      if(coordsArray.length===1){map.easeTo({center:coordsArray[0],zoom:13.5,pitch:30,duration:300});}
      else{
        const bounds=coordsArray.reduce((acc,point)=>[[Math.min(acc[0][0],point[0]),Math.min(acc[0][1],point[1])],[Math.max(acc[1][0],point[0]),Math.max(acc[1][1],point[1])]],[[Infinity,Infinity],[-Infinity,-Infinity]]);
        map.fitBounds(bounds,{padding:60,maxZoom:13.5,duration:300});
      }
    }
    map.getSource('pathfinder-destination')?.setData(featureCollection(snapshot.destination && coords(snapshot.destination.coords)?[marker('destination',snapshot.destination.coords[0],snapshot.destination.coords[1])]:[]));
    const pins=(snapshot.searchPins||[]).filter(pin=>coords(pin?.coords));
    map.getSource('pathfinder-search-results')?.setData(featureCollection(pins.map((pin,index)=>marker(pin.id||`search-${index}`,pin.coords[0],pin.coords[1],{title:String(pin.name||pin.address||'Destination').slice(0,70)}))));
    const chosen=snapshot.selectedPin;
    map.getSource('pathfinder-selected-point')?.setData(featureCollection(chosen&&coords(chosen.coords)?[marker('selected',chosen.coords[0],chosen.coords[1])]:[]));
    const facilitySource=map.getSource('pathfinder-facilities');
    if (snapshot.facilityFilters!==previous.facilityFilters
        || snapshot.showPoliceStations!==previous.showPoliceStations
        || snapshot.showFireStations!==previous.showFireStations
        || snapshot.showJails!==previous.showJails
        || facilitySource!==previous.facilitySource) {
    const facilities=[];
    if(snapshot.showPoliceStations){
      for(const station of Object.values(POLICE_STATIONS).flat())
        facilities.push({...station,kind:'police',coords:station.coords});
      for(const station of precincts)
        facilities.push({...station,kind:'police',coords:station.coords});
    }
    if(snapshot.showJails)for(const jail of jails)facilities.push({...jail,kind:'jail',coords:jail.coords});
    if(snapshot.showFireStations){
      for(const station of getVisibleEmergencyStations({...snapshot.facilityFilters,showFireStations:true,showRescueStations:true}))
        facilities.push({...station,kind:station.kind==='rescue'?'rescue':'fire',coords:[station.lat,station.lng]});
    }
    const shown=facilities.filter(item=>coords(item.coords));
    facilitiesRef.current=shown;
    map.getSource('pathfinder-facilities')?.setData(featureCollection(shown.map((facility,index)=>
      marker(`facility-${index}`,facility.coords[0],facility.coords[1],{key:index,icon:`bps-facility-${facility.kind}`,
      label:String(facility.name||facility.kind).slice(0,70)}))));
      previous.facilityFilters=snapshot.facilityFilters;
      previous.showPoliceStations=snapshot.showPoliceStations;
      previous.showFireStations=snapshot.showFireStations;
      previous.showJails=snapshot.showJails;
      previous.facilitySource=facilitySource;
    }
    const points=(snapshot.route||[]).filter(coords).map(point=>[Number(point[1]),Number(point[0])]);
    map.getSource('pathfinder-route')?.setData(featureCollection(points.length>=2?[{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:points}}]:[]));
    const boundary=geofenceFeature(snapshot.geofence);
    map.getSource('pathfinder-geofence')?.setData(featureCollection(boundary?[boundary]:[]));
  };
  useEffect(()=>{
    let cancelled=false;
    let sdk;
    let errorTimer;
    async function init(){
      try {
        const [{TomTomMap, BaseMapModule, TerrainModule, TrafficFlowModule, TrafficIncidentsModule}, {TomTomConfig}, maplibre]=await Promise.all([
          import('@tomtom-org/maps-sdk/map'), import('@tomtom-org/maps-sdk/core'), import('maplibre-gl'),
        ]);
        if(cancelled || !elementRef.current) return;
        trafficModulesRef.current={TrafficFlowModule,TrafficIncidentsModule};
        const proxy=sdkProxyBase();
        // The map renderer owns its tile requests. A separate style+tile probe
        // doubled network traffic on every screen entry; remove that probe.
        // No API key is passed to the map. The authenticated Base44 function
        // adds credentials upstream and strips them from styles and other data.
        TomTomConfig.instance.put({commonBaseURL:proxy,language:'en-US'});
        maplibre.setWorkerUrl(workerURL());
        sdk=new TomTomMap({registerMapLibreWorker:false,
          // Fast first paint: elevation/hillshade and traffic overlays must not
          // block the base CAD street map.
          style:{type:'standard',id:mapTheme==='night'?'streetDarkDriving':'streetLightDriving',include:[]},
          mapLibre:{container:elementRef.current,center:coords(currentLocation)
            ? [Number(currentLocation[1]),Number(currentLocation[0])] : coords(initialCenter)
              ? [Number(initialCenter[1]),Number(initialCenter[0])] : [-77.436,37.541],zoom:fitMarkers?12:patrolView?NAVIGATION_PATROL_ZOOM:coords(currentLocation)?15:11.5,
            maxZoom:TOMTOM_CLOSE_ZOOM,maxPitch:55,pitch:embedded?0:30},
          // MapLibre's transformRequest MUST be synchronous; an async callback
          // returns a Promise instead of RequestParameters and breaks tiles.
          transformRequest:request=>{
            const url=new URL(request.url,window.location.href);
            // Guard against forwarding a user's Base44 session to TomTom/CDNs.
            if(url.origin!==new URL(proxy).origin || !url.pathname.startsWith(new URL(proxy).pathname)) return request;
            // Base44 routes one function name only; nested paths otherwise
            // return 404. Tunnel the SDK resource pathname as a query value.
            const proxyPath = new URL(proxy).pathname;
            const suffix = url.pathname.slice(proxyPath.length);
            const resolved = new URL(proxy);
            resolved.search = url.search;
            if (suffix) resolved.searchParams.set('resourcePath', suffix);
            resolved.searchParams.delete('key');
            // SDK uses map version and language in URL. Preserve them while
            // stripping key; Base44 adds private credentials upstream.
            const token=window.localStorage.getItem('base44_access_token');
            return {...request,url:resolved.toString(),headers:{...(request.headers||{}),
              ...(token?{Authorization:`Bearer ${token}`}:{}) ,
              'Base44-App-Id':appParams.appId,
              ...(appParams.functionsVersion?{'Base44-Functions-Version':appParams.functionsVersion}:{})},
              credentials:'include'};
          },
        });
        if(cancelled){sdk?.destroy?.();return;}
        sdkRef.current=sdk;
        activeThemeRef.current=mapTheme;
        const map=sdk.mapLibreMap;
        // Some iPads and embedded browsers build the map before their flex
        // viewport is laid out. Keep its WebGL canvas matched to the element.
        const observer=typeof ResizeObserver==='function' ? new ResizeObserver(()=>map.resize()) : null;
        if(observer)observer.observe(elementRef.current);
        const resize=()=>map.resize();
        window.addEventListener('resize',resize);
        window.requestAnimationFrame(()=>{if(!cancelled)map.resize();});
        const updateRenderStatus=()=>{
          if(cancelled)return;
          const canvas=map.getCanvas();
          const rect=elementRef.current?.getBoundingClientRect();
          const layerCount=map.getStyle()?.layers?.length||0;
          const sourceCount=Object.keys(map.getStyle()?.sources||{}).length;
          let featureCount=0;
          try{featureCount=map.queryRenderedFeatures().length;}catch{}
          setRenderStatus(`Canvas ${Math.round(rect?.width||0)}×${Math.round(rect?.height||0)} · GL ${canvas.width}×${canvas.height} · Layers ${layerCount} · Sources ${sourceCount} · Features ${featureCount}`);
        };
        // Full queryRenderedFeatures on every idle event is expensive on
        // busy CAD maps; diagnostics are available only on startup failure.
        // Diagnostics run on actual rendering events, not every few seconds
        // while an officer pans the map on a phone.
        const renderMonitor=null;
        // Skip startup feature scanning until a map error needs diagnostics.
        const previousCleanup=cleanupRef.current;
        cleanupRef.current=()=>{window.removeEventListener('resize',resize);observer?.disconnect();window.clearInterval(renderMonitor);previousCleanup?.();};
        const dataInit=()=>{
          if(cancelled) return;
          registerCadIcons(map);
          void loadVehicleImages().then(images => {
            if (cancelled || !map.getLayer('pathfinder-units-dot')) return;
            for (const [name, image] of images) {
              if (!map.hasImage(name)) map.addImage(name, image, {pixelRatio:3});
            }
          });
          if(!map.getSource('pathfinder-districts')){
            map.addSource('pathfinder-districts',{type:'geojson',data:featureCollection([])});
            const color=['match',['get','kind'],'richmond-beat','#5cdeff','henrico-district','#b5a5ff','#f4c870'];
            const before=map.getLayer('pathfinder-priority-ring')?'pathfinder-priority-ring':undefined;
            map.addLayer({id:'pathfinder-district-fill',type:'fill',source:'pathfinder-districts',paint:{'fill-color':color,'fill-opacity':0.12}},before);
            map.addLayer({id:'pathfinder-district-lines',type:'line',source:'pathfinder-districts',paint:{'line-color':color,'line-width':2.4}},before);
            map.addLayer({id:'pathfinder-district-labels',type:'symbol',source:'pathfinder-districts',minzoom:10,layout:{'text-field':['get','label'],'text-size':13},paint:{'text-color':color,'text-halo-color':'#08111d','text-halo-width':2}},before);
          }
          if(!map.getSource('pathfinder-calls')){
            map.addSource('pathfinder-calls',{type:'geojson',data:featureCollection([])});
            map.addLayer({id:'pathfinder-priority-ring',type:'circle',source:'pathfinder-calls',filter:['in',['get','priority'],['literal',['critical','high']]],paint:{'circle-radius':20,'circle-color':'transparent','circle-stroke-width':3,'circle-stroke-color':['match',['get','priority'],'critical','#ef4444','#facc15'],'circle-stroke-opacity':1}});
            map.addLayer({id:'pathfinder-calls-dot',type:'symbol',source:'pathfinder-calls',
              layout:{'icon-image':['get','icon'],'icon-size':0.88,'icon-allow-overlap':true,'icon-ignore-placement':true}});
            map.addLayer({id:'pathfinder-calls-label',type:'symbol',source:'pathfinder-calls',
              layout:{'text-field':['get','label'],'text-size':9,'text-offset':[0,2.3],'text-max-width':8,'text-optional':true,'text-allow-overlap':false},
              paint:{'text-color':'#ffffff','text-halo-color':'#7f1025','text-halo-width':2}});
            map.on('click','pathfinder-calls-dot',event=>{
              const id=event.features?.[0]?.properties?.id;
              const current=(callsRef.current||[]).find(call=>String(call.id)===String(id));
              if(current) clickRef.current?.(current);
            });
          }
          if(!map.getSource('pathfinder-units')){
            map.addSource('pathfinder-units',{type:'geojson',data:featureCollection([])});
            map.addLayer({id:'pathfinder-units-dot',type:'symbol',source:'pathfinder-units',
              layout:{'icon-image':['coalesce',['image',['get','vehicle']],['image',['get','icon']]],'icon-size':unitZoomExpression(1.05),'icon-offset':['get','iconOffset'],'icon-pitch-alignment':'viewport','icon-rotation-alignment':'viewport','icon-allow-overlap':true,'icon-ignore-placement':true}});
            addUnitStatusLayers(map,'pathfinder-units',[31,-11]);
          }
          if(!map.getSource('pathfinder-route')){
            map.addSource('pathfinder-route',{type:'geojson',data:featureCollection([])});
            map.addLayer({id:'pathfinder-route-outline',type:'line',source:'pathfinder-route',
              layout:{'line-cap':'round','line-join':'round'},
              paint:{'line-color':'#153d65','line-width':13}});
            map.addLayer({id:'pathfinder-route-line',type:'line',source:'pathfinder-route',
              layout:{'line-cap':'round','line-join':'round'},
              paint:{'line-color':'#6ceaff','line-width':8}});
          }
          if(!map.getSource('pathfinder-geofence')){
            map.addSource('pathfinder-geofence',{type:'geojson',data:featureCollection([])});
            map.addLayer({id:'pathfinder-geofence-fill',type:'fill',source:'pathfinder-geofence',paint:{'fill-color':'#f59e0b','fill-opacity':0.12}});
            map.addLayer({id:'pathfinder-geofence-boundary',type:'line',source:'pathfinder-geofence',paint:{'line-color':'#fbbf24','line-width':3,'line-dasharray':[3,2]}});
          }
          if(!map.getSource('pathfinder-destination')){
            map.addSource('pathfinder-destination',{type:'geojson',data:featureCollection([])});
            map.addLayer({id:'pathfinder-destination-dot',type:'symbol',source:'pathfinder-destination',
              layout:{'icon-image':'bps-destination-pin','icon-size':0.75,'icon-allow-overlap':true,'icon-ignore-placement':true}});
          }
          if(!map.getSource('pathfinder-search-results')){
            map.addSource('pathfinder-search-results',{type:'geojson',data:featureCollection([])});
            map.addLayer({id:'pathfinder-search-results-dot',type:'symbol',source:'pathfinder-search-results',
              layout:{'icon-image':'bps-search-pin','icon-size':0.72,'icon-allow-overlap':true,'icon-ignore-placement':true}});
            map.on('click','pathfinder-search-results-dot',event=>{
              const feature=event.features?.[0];
              if(feature?.geometry?.coordinates)onSelectPointRef.current?.([feature.geometry.coordinates[1],feature.geometry.coordinates[0]]);
            });
          }
          if(!map.getSource('pathfinder-selected-point')){
            map.addSource('pathfinder-selected-point',{type:'geojson',data:featureCollection([])});
            map.addLayer({id:'pathfinder-selected-point-dot',type:'symbol',source:'pathfinder-selected-point',
              layout:{'icon-image':'bps-search-pin','icon-size':0.85,'icon-allow-overlap':true,'icon-ignore-placement':true}});
          }
          if(!map.getSource('pathfinder-facilities')){
            map.addSource('pathfinder-facilities',{type:'geojson',data:featureCollection([])});
            map.addLayer({id:'pathfinder-facilities-symbols',type:'symbol',source:'pathfinder-facilities',
              layout:{'icon-image':['get','icon'],'icon-size':0.65,'icon-allow-overlap':false,
                'text-field':['get','label'],'text-size':9,'text-offset':[0,2.5],'text-max-width':10,'text-optional':true,'text-allow-overlap':false},
              paint:{'text-color':'#fff','text-halo-color':'#0f172a','text-halo-width':2}});
            map.on('click','pathfinder-facilities-symbols',event=>{
              const index=Number(event.features?.[0]?.properties?.key);
              const station=facilitiesRef.current[index];
              if(station)onSelectFacilityRef.current?.({name:station.name,address:station.address||station.name,coords:station.coords,label:'Facility'});
            });
          }
          if(!map.getSource('pathfinder-distress')){
            map.addSource('pathfinder-distress',{type:'geojson',data:featureCollection([])});
            map.addLayer({id:'pathfinder-distress-halo',type:'circle',source:'pathfinder-distress',paint:{'circle-radius':24,'circle-color':'#ef4444','circle-opacity':0.35,'circle-stroke-color':'#ef4444','circle-stroke-width':3}});
            map.addLayer({id:'pathfinder-distress-pin',type:'circle',source:'pathfinder-distress',paint:{'circle-radius':13,'circle-color':'#b91c1c','circle-stroke-color':'#fff','circle-stroke-width':3}});
            map.addLayer({id:'pathfinder-distress-label',type:'symbol',source:'pathfinder-distress',layout:{'text-field':['get','label'],'text-size':13,'text-offset':[0,-2],'text-allow-overlap':true,'text-ignore-placement':true},paint:{'text-color':'#fff','text-halo-color':'#991b1b','text-halo-width':3}});
          }
          for(const id of ['pathfinder-units-dot','pathfinder-units-status','pathfinder-units-status-left','pathfinder-units-status-right','pathfinder-units-label','pathfinder-units-group-count','pathfinder-distress-halo','pathfinder-distress-pin','pathfinder-distress-label']){
            if(map.getLayer(id)) map.moveLayer(id);
          }
          syncCadData(map);
          // Driving-style 3D buildings need a pitched camera and sufficiently
          // close zoom; the SDK's style initialization can reset mapLibre pitch.
          if(!perspectiveInitRef.current){
            perspectiveInitRef.current=true;
            // The live tracker fits ALL officer pings; forcing 15.5 zoom after
            // fitBounds hid every other officer outside the first pin's block.
            // Keep the initial camera unchanged: a second forced zoom/pitch causes
            // another wave of vector tile downloads on every GPS screen entry.
          }
          if(!mapReadyRef.current)onMapReadyRef.current?.();
          mapReadyRef.current=true;
          setReady(true);
          // 3D terrain and TomTom overlay modules previously triggered
          // additional style reloads every time a page's map mounted.
          // Keep the responsive street/CAD layer first. The already returned
          // routing traffic segments remain available in navigation.
                };
        map.on('load',dataInit);
        map.on('style.load',dataInit);
        map.on('click', event=>{
          const unitLayers=['pathfinder-units-dot','pathfinder-units-label','pathfinder-units-group-count'].filter(id=>map.getLayer(id));
          const unitFeatures=unitLayers.length?map.queryRenderedFeatures(event.point,{layers:unitLayers}):[];
          const key=unitFeatures[0]?.properties?.key;
          if(key){setSelectedUnitKey(String(key));return;}
          const features=map.getLayer('pathfinder-calls-dot')?map.queryRenderedFeatures(event.point,{layers:['pathfinder-calls-dot']}):[];
          if(!features.length && mapClickEnabledRef.current)onSelectPointRef.current?.([event.lngLat.lat,event.lngLat.lng]);
        });
        map.on('dragstart',()=>{userInteractedRef.current=true;});
        map.on('zoomstart',e=>{if(e.originalEvent)userInteractedRef.current=true;});
        // The SDK can preserve the driver's pitched camera during manual zoom.
        // Ease toward a readable near-top-down view at the closest street scale.
        map.on('zoomend',()=>{
          if(cancelled || map.getZoom()<18 || map.getPitch()<=TOMTOM_CLOSE_PITCH)return;
          map.easeTo({pitch:TOMTOM_CLOSE_PITCH,duration:220,essential:true});
        });
        if(map.isStyleLoaded()) dataInit();
        const onMapError=e=>{
          if(cancelled)return;
          tileErrorsRef.current++;
          const status=Number(e?.error?.status||e?.error?.statusCode||0);
          // Optional terrain and traffic tile errors must not remove a
          // working TomTom street map. Fallback only if no base map renders.
          if((status===401||status===403) && !mapReadyRef.current){
            setError('TomTom map access denied. Automatic CAD map fallback is available.');
            if(tileErrorsRef.current>=3)onMapUnavailableRef.current?.();
          } else if((status===429||status>=500) && !mapReadyRef.current && tileErrorsRef.current>=5){
            setError('TomTom tiles are temporarily unavailable. Switching to CAD backup and retrying automatically.');
            onMapUnavailableRef.current?.();
          }
          console.warn('[TomTom SDK map]',status||e?.error?.code||'Map resource error');
        };
        map.on('error',onMapError);
        map.on('sourcedata', event=>{if(event.isSourceLoaded)tileErrorsRef.current=0;});
        // A tile/auth failure may leave an initialized MapLibre instance with
        // no streets. Report a meaningful fallback instead of rendering a blank
        // map indefinitely; normal loading continues without interruption.
        // Loading 3D terrain can temporarily replace map layers and clear
        // queryRenderedFeatures() while style tiles are being re-fetched.
        // Never switch officers back to Leaflet just because terrain/traffic
        // was still loading at 18 seconds. Only a fatal init error or the
        // user's explicit backup-map choice should replace TomTom.
        errorTimer=window.setTimeout(()=>{
          if(cancelled||mapReadyRef.current)return;
          let rendered=false;
          try{rendered=map.isStyleLoaded() && map.queryRenderedFeatures().length>0;}catch{}
          if(!rendered){
            map.resize();
            map.triggerRepaint();
            setResourceStatus('TomTom map tiles are unavailable; checking fast CAD map fallback.');
            // Read-only maps have a full GPS detail fallback. If a TomTom map
            // is genuinely blank after extended startup, don't leave an
            // officer's history hidden behind a white canvas indefinitely.
            // CAD Navigation does not use this option: a terrain/style reload
            // must not unexpectedly replace an active driver map.
            if(allowBlankMapFallback){
              window.setTimeout(()=>{
                if(cancelled||!sdkRef.current||mapReadyRef.current)return;
                let hasStreets=false;
                try{hasStreets=map.isStyleLoaded()&&map.queryRenderedFeatures().length>0;}catch{}
                if(!hasStreets){setError('TomTom streets unavailable. Switching to detailed CAD map for automatic recovery.');onMapUnavailableRef.current?.();}
              },10000);
            }
          }
        },30000);
      }catch(e){if(!cancelled){setError(`TomTom map could not start: ${e?.message||'Unknown error'}.`);if(embedded)onMapUnavailableRef.current?.();}}
    }
    init();
    return ()=>{cancelled=true;clearTimeout(errorTimer);cleanupRef.current?.();cleanupRef.current=null;trafficRef.current={flow:null,incidents:null};trafficInitRef.current=false;terrainInitRef.current=false;perspectiveInitRef.current=false;mapReadyRef.current=false;try{sdkRef.current?.mapLibreMap?.remove?.();}catch{}sdkRef.current=null;};
  }, []);
  // Animate only the small priority ring; never hide incident symbols or
  // reload map sources. This works after a day/night style reload too.
  useEffect(()=>{
    if(!ready)return;
    const media=window.matchMedia('(prefers-reduced-motion: reduce)');
    let bright=true;
    const update=()=>{const map=sdkRef.current?.mapLibreMap;if(!map?.getLayer('pathfinder-priority-ring'))return;try{map.setPaintProperty('pathfinder-priority-ring','circle-stroke-opacity',media.matches?1:(bright?1:.18));}catch{}};
    const timer=window.setInterval(()=>{bright=!bright;update();},500);
    media.addEventListener?.('change',update);
    return()=>{window.clearInterval(timer);media.removeEventListener?.('change',update);};
  },[ready]);
  // The Pathfinder day/night toggle changes props, not the TomTom map
  // instance. Update the actual TomTom style and retain module state. The
  // style.load handler below rebuilds CAD overlays on the new style.
  useEffect(()=>{
    const sdk=sdkRef.current;
    if(!sdk || !ready || requestedThemeRef.current===mapTheme)return;
    requestedThemeRef.current=mapTheme;
    let cancelled=false;
    // The SDK supersedes earlier in-flight setStyle calls; this avoids
    // rapid day/night taps leaving a previous theme stuck in the map.
    void sdk.setStyle({type:'standard',id:mapTheme==='night'?'streetDarkDriving':'streetLightDriving',
      include:trafficReady?['trafficFlow','trafficIncidents']:[]})
      .then(()=>{
        if(cancelled)return;
        activeThemeRef.current=mapTheme;
        syncCadData(sdk.mapLibreMap);
        setError('');
      })
      .catch(error=>{
        if(cancelled)return;
        requestedThemeRef.current=activeThemeRef.current;
        console.warn('TomTom theme change failed:',error?.message||error);
        setError('TomTom day/night style unavailable. Existing map retained.');
      });
    return()=>{cancelled=true;};
  },[mapTheme,ready]);
  const toggleTraffic=async()=>{
    if(trafficLoading)return;
    if(trafficReady){setTrafficVisible(value=>!value);return;}
    const sdk=sdkRef.current;
    const modules=trafficModulesRef.current;
    if(!sdk || !modules)return;
    setTrafficLoading(true);
    try{
      // Traffic is optional; first-paint CAD roads, units and calls never wait
      // for a terrain/traffic overlay style reload.
      await sdk.setStyle({type:'standard',id:mapTheme==='night'?'streetDarkDriving':'streetLightDriving',include:['trafficFlow','trafficIncidents']});
      const [flow,incidents]=await Promise.all([
        modules.TrafficFlowModule.get(sdk,{visible:true}),
        modules.TrafficIncidentsModule.get(sdk,{visible:true,icons:{visible:true}}),
      ]);
      trafficRef.current={flow,incidents};
      setTrafficReady(true);
      setTrafficVisible(true);
      syncCadData(sdk.mapLibreMap);
    }catch(error){
      console.warn('Optional map traffic unavailable:',error?.message||error);
      setError('Traffic overlay unavailable. Base CAD map remains active.');
    }finally{setTrafficLoading(false);}
  };
  useEffect(()=>{
    if(!trafficReady)return;
    trafficRef.current.flow?.setVisible(trafficVisible);
    trafficRef.current.incidents?.setVisible(trafficVisible);
  },[trafficVisible,trafficReady]);
  useEffect(()=>{
    const map=sdkRef.current?.mapLibreMap;
    if(ready&&map)syncCadData(map);
  },[ready,unitGroups,currentLocation,navigationActive,selfUnitNumber,selfStatus,recentMapCalls,otherUnits,route,destination,searchPins,selectedPin,facilityFilters,showPoliceStations,showFireStations,showJails,geofence,distressAlerts,centerDistress,districtOverlays]);
  // The first valid local fix may arrive after the map has opened at city scale.
  const patrolCenteredRef=useRef(false);
  useEffect(()=>{
    const map=sdkRef.current?.mapLibreMap;
    if(!ready||!patrolView||!map||!coords(currentLocation)||patrolCenteredRef.current||userInteractedRef.current||navigationActive)return;
    patrolCenteredRef.current=true;
    map.easeTo({center:[Number(currentLocation[1]),Number(currentLocation[0])],zoom:NAVIGATION_PATROL_ZOOM,duration:350});
  },[ready,patrolView,currentLocation,navigationActive]);
  const navigationFollow = navigation?.follow !== false;
  const wasNavigatingRef = useRef(false);
  useEffect(()=>{
    const sdk=sdkRef.current;
    if (!ready || !navigationActive || !sdk) return;
    let cancelled=false;
    let restoreBuildings;
    void import('@tomtom-org/maps-sdk/map')
      .then(({BaseMapModule}) => cancelled ? null : BaseMapModule.get(sdk))
      .then(baseMap => {
        if (!baseMap || cancelled) return;
        const group={layerGroups:{show:'only',values:['buildings3D']}};
        const wasVisible=baseMap.isVisible(group);
        if (!wasVisible) {
          baseMap.setVisible(true,group);
          restoreBuildings=()=>baseMap.setVisible(false,group);
        }
      })
      .catch(error => { if (!cancelled) console.warn('3D buildings unavailable',error?.message); });
    return ()=>{cancelled=true;if(sdkRef.current===sdk)restoreBuildings?.();};
  },[ready,navigationActive]);
  useEffect(()=>{
    const map=sdkRef.current?.mapLibreMap;
    if (!ready || !map) return;
    if (wasNavigatingRef.current && !navigationActive) {
      map.easeTo({pitch:0,bearing:0,duration:350});
    }
    if (navigationActive && !wasNavigatingRef.current) {
      userInteractedRef.current=false;
      lastFollowAtRef.current=0;
    }
    wasNavigatingRef.current=navigationActive;
  },[ready,navigationActive]);
  useEffect(()=>{
    const map=sdkRef.current?.mapLibreMap;
    const driving=navigationActive || Number(speedMph)>=5;
    if (!ready || !map || !coords(currentLocation) || !driving || (!navigationFollow && navigationActive) || userInteractedRef.current) return;
    const now=Date.now();
    if(now-lastFollowAtRef.current<700)return;
    lastFollowAtRef.current=now;
    const bearing=heading != null && Number.isFinite(Number(heading)) ? Number(heading) : map.getBearing();
    map.easeTo({center:[Number(currentLocation[1]),Number(currentLocation[0])],
      zoom:navigationActive ? 17.5 : safeZoom(Math.max(map.getZoom(),16)),
      pitch:navigationActive ? 53 : map.getZoom()>=18?TOMTOM_CLOSE_PITCH:45,
      offset:navigationActive ? [0, Math.round(map.getContainer().clientHeight * 0.19)] : [0,0],
      bearing,duration:650,essential:true});
  },[ready,currentLocation,heading,navigationActive,navigationFollow,speedMph]);
  useEffect(()=>{
    if(!ready || !recenterRevision)return;
    userInteractedRef.current=false;
    const map=sdkRef.current?.mapLibreMap;
    if(map && coords(currentLocation))map.easeTo({center:[Number(currentLocation[1]),Number(currentLocation[0])],
      zoom:navigationActive?17.5:patrolView?NAVIGATION_PATROL_ZOOM:16,pitch:navigationActive?53:map.getPitch(),
      offset:navigationActive?[0,Math.round(map.getContainer().clientHeight*0.19)]:[0,0],duration:550});
  },[ready,recenterRevision]);
  // Explicit tactical map controls. Do not recenter on background GPS updates.
  useEffect(()=>{
    const map=sdkRef.current?.mapLibreMap;
    if(!ready||!map||!tacticalCamera)return;
    const {mode,points}=tacticalCamera;
    if(mode==='in'||mode==='out'){userInteractedRef.current=true;map.easeTo({zoom:safeZoom(map.getZoom()+(mode==='in'?1:-1)),duration:200});return;}
    const valid=(points||[]).filter(p=>mapped(p?.[0],p?.[1])).map(p=>[Number(p[1]),Number(p[0])]);
    if(!valid.length){if(mode==='overview')map.easeTo({center:[-77.436,37.541],zoom:11.5,pitch:0,bearing:0,duration:300});return;}
    if(mode==='focus'||valid.every(p=>p[0]===valid[0][0]&&p[1]===valid[0][1])){map.easeTo({center:valid[0],zoom:mode==='focus'?15:13,pitch:0,bearing:0,duration:300});return;}
    const bounds=valid.reduce((b,p)=>[[Math.min(b[0][0],p[0]),Math.min(b[0][1],p[1])],[Math.max(b[1][0],p[0]),Math.max(b[1][1],p[1])]],[[Infinity,Infinity],[-Infinity,-Infinity]]);
    map.fitBounds(bounds,{padding:45,maxZoom:13.5,pitch:0,bearing:0,duration:300});
  },[ready,tacticalCamera]);
  const surface = <div role={embedded ? 'region' : 'dialog'} aria-modal={embedded ? undefined : 'true'} aria-label="TomTom SDK interactive map" className={embedded ? 'absolute inset-0 flex h-full w-full flex-col overflow-hidden bg-[#07101b] text-white' : 'fixed inset-0 z-[2147482900] flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#07101b] text-white'} style={embedded ? {height:'100%',minHeight:0,width:'100%'} : {height:'100dvh',minHeight:'100dvh',width:'100vw',paddingTop:'env(safe-area-inset-top)',paddingBottom:'env(safe-area-inset-bottom)'}}>
    {!embedded && <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-cyan-900 bg-[#0b1d2b] p-2 sm:flex-nowrap sm:gap-3 sm:p-3">
      <div className="flex min-w-0 items-center gap-2"><Shield className="h-5 w-5 shrink-0 text-cyan-300"/><div className="min-w-0"><h2 className="truncate text-sm font-black">TomTom Maps SDK</h2><p className="truncate text-[10px] text-slate-300">Interactive map preview · CAD remains available underneath</p></div></div>
      <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
        <button type="button" disabled={!ready||trafficLoading} onClick={toggleTraffic} className="flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-slate-600 px-3 text-xs font-bold disabled:opacity-50" aria-pressed={trafficVisible} title="Optional TomTom traffic overlay; load only when requested"><CloudSun size={17}/>{trafficLoading?'Loading traffic…':trafficVisible?'Traffic on':'Show traffic'}</button>
        <button type="button" onClick={()=>{const map=sdkRef.current?.mapLibreMap;if(map&&coords(currentLocation))map.flyTo({center:[Number(currentLocation[1]),Number(currentLocation[0])],zoom:16});}} className="flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-slate-600 px-3 text-xs font-bold" title="Recenter TomTom map on your GPS"><Crosshair size={17}/><span className="hidden sm:inline">Recenter</span></button>
        <button type="button" onClick={onClose} className="flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-cyan-700 px-3 text-xs font-bold"><X size={17}/>Back to CAD</button>
      </div>
    </div>}
    {!embedded && navigation && <div role="status" className="shrink-0 border-b border-emerald-700 bg-[#0a251b] px-3 py-2 text-white"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{navigation.distance} · {navigation.instruction}</strong><span className="text-xs font-bold text-emerald-200">{navigation.eta} ETA · {navigation.provider === 'TomTom' ? 'TomTom routing' : 'Fallback routing'}</span></div>{navigation.then && <div className="mt-1 text-xs text-slate-200">Then: {navigation.then}</div>}</div>}
    <div className="relative min-h-0 w-full flex-1 overflow-hidden" style={embedded ? {height:'100%',minHeight:0,flex:'1 1 auto'} : {height:'calc(100dvh - 100px)',minHeight:'240px',flex:'1 1 auto'}}>
      <div ref={elementRef} className="absolute inset-0 h-full w-full" style={{width:'100%',height:'100%',minHeight:embedded ? 0 : '240px'}} aria-label="TomTom interactive map"/>
      {selectedUnitKey&&selectedMembers.length>0&&<div role="dialog" aria-label="Nearby unit details" className="absolute right-3 bottom-3 z-[1250] max-w-[calc(100%-24px)] w-[290px] rounded-xl border border-slate-500 bg-[#0c1b2c] p-3 text-white shadow-xl">
        <div className="mb-2 flex items-center justify-between gap-2"><strong className="text-sm">{selectedMembers.length>1?selectedMembers.length+' nearby units':'Unit details'}</strong><button type="button" aria-label="Close unit details" onClick={()=>setSelectedUnitKey(null)} className="rounded p-1 hover:bg-slate-700"><X size={18}/></button></div>
        <MapUnitGroupDetails members={selectedMembers}/>
      </div>}
      {error && <div role="alert" className="pointer-events-none absolute inset-x-3 top-3 rounded-xl border border-amber-500 bg-slate-950/95 p-4 text-sm text-amber-100 shadow-lg">{error}</div>}
      {!ready && !error && <div role="status" className="pointer-events-none absolute inset-x-3 top-3 rounded-xl bg-slate-950/90 p-3 text-xs text-white">Loading TomTom map resources…</div>}
      {(error || !ready) && <div role="status" className="pointer-events-none absolute bottom-4 right-3 max-w-[70%] rounded-lg bg-slate-950/85 p-2 text-[10px] text-slate-200"><div>{resourceStatus}</div>{error && <div className="mt-0.5 opacity-75">{renderStatus}</div>}</div>}
      {!embedded && ready && <div className="pointer-events-none absolute bottom-4 left-3 rounded-lg bg-slate-950/85 p-2 text-[10px] text-slate-200"><MapPin className="mr-1 inline h-3 w-3"/>Red: CAD calls · Blue: units · Green: your GPS</div>}
    </div>
  </div>;
  return embedded ? surface : createPortal(surface,document.body);
}
