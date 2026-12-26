import {resolveReportTeam} from '../../shared/reportTeam.ts';
const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { createClientFromRequest } from 'npm:@base44/sdk';
import { portalSessionState } from '../../shared/portalLoginGuard.ts';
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
const __limitFullAccess = (user:any) => user && String(user.id)!=='6ae7d733d4b1a647cd3e6f38' ? {...user,additional_roles:(user.additional_roles||[]).filter((role:any)=>String(role).toLowerCase()!=='full_access')} : user;

// Property and person data is ONLY served through this authenticated, site-
// scoped endpoint. Both new entities deny all direct browser CRUD via RLS.
const clean = (value: unknown, max=160) => String(value ?? '').trim().slice(0,max);
const siteKey = (value: unknown) => clean(value).split(' - ')[0].split(':')[0].trim().toLowerCase();
const plateKey = (value: unknown) => clean(value).toUpperCase().replace(/[^A-Z0-9]/g,'');
const dates = () => new Date().toISOString();
const fail = (error: string, status=400) => Response.json({error},{status});
const history = (user:any, action:string, notes:string) => ({actor:clean(user.email||user.id),action,notes:clean(notes,600),at:dates()});
// Company properties may be linked to clients by assigned_client_email rather
// than by the user's assigned_locations array. Cache only this site's names,
// never resident data; users still authenticate on every function request.
const clientSiteCache = new Map<string,{expires:number,names:string[]}>();
const easternClock=()=>{
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
  const val=(key:string)=>Number(parts.find(part=>part.type===key)?.value||0);
  return {date:`${val('year')}-${String(val('month')).padStart(2,'0')}-${String(val('day')).padStart(2,'0')}`,hour:val('hour')};
};
const activeLocation=(location:any,clock=easternClock())=>{
  if(!location||location.active===false||['false','0','inactive','closed','terminated','expired'].includes(clean(location.active).toLowerCase())||
    ['inactive','closed','terminated','expired'].includes(clean(location.status).toLowerCase()))return false;
  const from=clean(location.contract_start_date).slice(0,10),until=clean(location.contract_end_date).slice(0,10);
  return (!from||from<=clock.date)&&(!until||until>clock.date||(until===clock.date&&clock.hour<12));
};

Deno.serve(async req => {
  let currentAction='';
  try {
    const sdk = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await sdk.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&(await portalSessionState(req,sdk,__portalCaller)).state==='invalid')return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await sdk.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    sdk.auth.me = async () => __portalCaller;

    const user = await sdk.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if (!user?.id) return fail('Sign in required',401);
    const roles = new Set((user.additional_roles||[]).map((role:unknown)=>clean(role).toLowerCase()));
    const client = user.user_type==='client' || user.rank==='Client' || user.role==='client' || roles.has('client');
    const admin = !client && (user.role==='admin'||roles.has('full_access'));
    const supervisor = admin || (!client && (roles.has('supervisor')||user.is_supervisor===true||['sergeant','lieutenant','captain','major','colonel'].some(rank=>clean(user.rank).toLowerCase().includes(rank))));
    const officer = !client && (supervisor||['officer','dispatch','admin'].includes(user.role)||['officer','dispatch','cad_access'].some(role=>roles.has(role)));
    if(!client && !officer) return fail('Parking records access required',403);
    const entities = sdk.asServiceRole.entities;
    let locationSnapshot:any[]|null=null;
    const getLocations=async()=>{
      if(locationSnapshot)return locationSnapshot;
      // Small, paged reads avoid the brittle single 750-row directory request.
      // A transient 429/5xx is retried before reporting a degraded directory.
      const full:any[]=[];
      try {
        for(let skip=0;skip<4000;skip+=200){
          let rows:any[]|null=null;
          for(let attempt=0;attempt<3;attempt++){
            try {
              const result=await entities.Location.list('site_name',200,skip);
              if(!Array.isArray(result))throw Error('Location page format invalid');
              rows=result;break;
            }catch(error){
              if(attempt===2)throw error;
              await new Promise(resolve=>setTimeout(resolve,350*(attempt+1)));
            }
          }
          if(!rows)throw Error('Location directory page missing');
          full.push(...rows);
          if(rows.length<200)break;
          if(skip===3800)throw Error('Active property directory exceeded the safe pagination limit');
        }
        locationSnapshot=[...new Map(full.filter(row=>row?.id).map(row=>[String(row.id),row])).values()];
        return locationSnapshot;
      }catch(error:any){
        console.warn('Parking directory read failed after retries',String(error?.message||error));
        throw Error('Property directory temporarily unavailable. Your records were not changed. Retry loading this property.');
      }
    };
    const reviewerArea = (person:any) => {
      if(admin)return true;
      const n=(value:any)=>clean(value).toLowerCase();
      const hierarchy=['colonel','lt colonel','major','captain','lieutenant','first sergeant','sergeant','corporal','senior officer','officer','unarmed officer'];
      const level=(value:any)=>{const raw=n(value).replace(/[.]/g,'');return hierarchy.indexOf(raw==='lieutenant colonel'||raw==='lt col'?'lt colonel':raw);};
      if(level(user.rank)<0||level(person.rank)<=level(user.rank))return false;
      const platoon=n(user.oversight_platoon || user.platoon);
      if((!platoon || platoon==='command') || n(person?.platoon)!==platoon) return false;
      if(!n(user.division) || !n(user.subdivision) || n(person?.division)!==n(user.division) || n(person?.subdivision)!==n(user.subdivision))return false;
      const senior=['colonel','lt colonel','lieutenant colonel','major','captain','lieutenant','lt','lt col'].includes(n(user.rank));
      return senior || !!(n(user.substation) && n(person?.substation)===n(user.substation));
    };
    let scopedOfficerIds:Set<string>|null=null;
    const allowedOfficers=async()=>{
      if(admin)return null;
      if(scopedOfficerIds)return scopedOfficerIds;
      const people=await entities.User.list('-last_name',1000);
      scopedOfficerIds=new Set((people||[]).filter(reviewerArea).map((person:any)=>String(person.id)));
      return scopedOfficerIds;
    };
    const assignedNames=[...(Array.isArray(user.assigned_locations)?user.assigned_locations:[]),
      ...(Array.isArray(user.assigned_sites)?user.assigned_sites:[]),
      ...(user.assigned_location?[user.assigned_location]:[])].map(value=>clean(value)).filter(Boolean);
    if(client&&user.email){
      const email=clean(user.email).toLowerCase();
      const locations=await getLocations();
      assignedNames.push(...locations.filter((location:any)=>activeLocation(location)&&
        clean(location.assigned_client_email).toLowerCase()===email).map((location:any)=>clean(location.site_name)));
    }
    const sites=new Set(assignedNames.map(siteKey).filter(Boolean));
    const scope = (selected:unknown) => !!siteKey(selected) && (!client || sites.has(siteKey(selected)));
    const data = await req.json().catch(()=>({}));
    const action = clean(data.action);
    currentAction=action;
    const site = clean(data.site_name||data.location);
    const sitePermitted = async () => {
      if(!scope(site))return fail('Property not assigned or not selected',403);
      const locations=await getLocations();
      const matched=locations.find((location:any)=>siteKey(location.site_name)===siteKey(site));
      if(!matched)return fail('This property is not in the active property directory',404);
      if(!activeLocation(matched))return fail('This property is inactive or its contract has ended. Parking and Rent Roll access is disabled.',403);
      return null;
    };
    const residentFields = ['site_name','full_name','unit_number','lease_status','phone','email','notes','lease_start','lease_end','lease_id','building','resident_type','emergency_contact','vehicle_plate','vehicle_state','vehicle_year','vehicle_make','vehicle_model','vehicle_color','vehicle_vin'];
    const parkingFields = ['violation_date','violation_time','location','citation_number','call_number','vehicle_year','vehicle_make','vehicle_model','vehicle_color','license_plate','license_state','vehicle_vin','vehicle_owner','subject_name','subject_dob','unit_number','violation_type','description','photo_url','warning_issued','linked_call_id','linked_call_number','resident_id','resident_verified','vehicle_record_id'];
    const siteRecords = async (entity:any,limit=200,kind='') => {
      const unpack=(v:any)=>Array.isArray(v)?v:Array.isArray(v?.items)?v.items:Array.isArray(v?.data)?v.data:Array.isArray(v?.entities)?v.entities:[];
      // Read the complete site-specific registry, not just a stale first page.
      // Clients are verified against sitePermitted BEFORE this read executes.
      const rows:any[]=[];
      const batchSize=Math.min(300,Math.max(1,limit));
      for(let offset=0;offset<limit;offset+=batchSize){
        const page=unpack(await entity.filter({site_name:site},'-created_date',Math.min(batchSize,limit-offset),offset));
        rows.push(...page.filter((row:any)=>siteKey(row.site_name)===siteKey(site)));
        if(page.length<batchSize)break;
      }
      // Some existing rent-roll rows were created through the platform entity
      // import API. On an unexpectedly empty filtered response, recover them
      // from a bounded service-role listing, *then* enforce exact site scope.
      // This never returns a resident from another client's property.
      if(kind==='resident'&&rows.length===0){
        const all:any[]=[];
        for(let offset=0;offset<2400;offset+=300){
          const page=unpack(await entities.PropertyResident.list('-created_date',300,offset));
          all.push(...page.filter((row:any)=>siteKey(row.site_name)===siteKey(site)));
          if(page.length<300)break;
        }
        if(all.length){console.info('Recovered property rent roll through unfiltered listing; site=',siteKey(site),'count=',all.length);return all.slice(0,limit);}
      }
      return rows;
    };
    // Returned parking notices are officer correction tasks. Restrict this
    // overview to the issuing officer, unless the caller is a full admin.
    if(action==='officer_tasks'){
      if(!officer)return fail('Officer access required',403);
      const returned=await entities.ParkingViolation.filter(admin?{status:'rejected'}:{officer_id:String(user.id)},'-created_date',120);
      const allowed=new Set((await getLocations()).filter((l:any)=>activeLocation(l)).map((loc:any)=>siteKey(loc.site_name)));
      return Response.json({tasks:(returned||[]).filter((v:any)=>allowed.has(siteKey(v.location))&&v.status==='rejected'&&v.supervisor_review_status==='returned').map((v:any)=>({
        id:v.id,citation_number:v.citation_number,location:v.location,violation_date:v.violation_date,
        license_plate:v.license_plate,officer_id:v.officer_id,supervisor_notes:v.supervisor_notes,status:v.status,
      }))});
    }
    // Supervisor Action Items can display parking approvals without loading
    // resident PII or scanning every property's vehicle registry.
    if(action==='review_queue'){
      if(!supervisor)return fail('Supervisor approval access required',403);
      const pending=await entities.ParkingViolation.filter({status:'issued'},'-created_date',100);
      const allowed=new Set((await getLocations()).filter(activeLocation).map((loc:any)=>siteKey(loc.site_name)));
      const scoped=await allowedOfficers();
      return Response.json({reviews:(pending||[]).filter((v:any)=>allowed.has(siteKey(v.location))
        && (!scoped || scoped.has(String(v.officer_id))) && v.supervisor_review_status!=='approved').map((v:any)=>({
        id:v.id,citation_number:v.citation_number,location:v.location,violation_date:v.violation_date,
        license_plate:v.license_plate,violation_type:v.violation_type,officer_name:v.officer_name,
        status:v.status,supervisor_review_status:v.supervisor_review_status,
      }))});
    }
    if (action==='sites') {
      // Property options are returned without resident PII. Always prefer a
      // verified active duty assignment in officer apps; otherwise let staff
      // choose a property explicitly before any resident search.
      const activeDirectory=(await getLocations()).filter(activeLocation);
      const assignedSet=new Set(assignedNames.map(siteKey));
      const reviewerSiteAllowed=(site:any)=>{
        if(admin||!supervisor)return true;
        const n=(value:any)=>clean(value).toLowerCase();
        if((!n(user.oversight_platoon||user.platoon) || n(user.oversight_platoon||user.platoon)==='command'))return false;
        if(!n(user.division)||!n(user.subdivision)||n(site.division)!==n(user.division)||n(site.subdivision)!==n(user.subdivision))return false;
        return ['colonel','lt colonel','lieutenant colonel','major','captain','lieutenant','lt','lt col'].includes(n(user.rank))
          || !!(n(user.substation)&&n(site.substation)===n(user.substation));
      };
      const options=[...new Map(activeDirectory.filter((loc:any)=>(!client||assignedSet.has(siteKey(loc.site_name)))&&reviewerSiteAllowed(loc))
        .map((loc:any)=>[siteKey(loc.site_name),clean(loc.site_name)]).filter(([key,value]:any)=>key&&value)).values()];
      let dutySite='';
      if(officer&&user.email){try{
        const shifts=await entities.TimeEntry.filter({officer_email:user.email},'-clock_in',10);
        const current=(shifts||[]).find((row:any)=>row.clock_in&&!row.clock_out);
        const duty=clean(current?.location||'');
        dutySite=options.find(name=>siteKey(name)===siteKey(duty))||'';
      }catch(error){console.warn('Parking duty property lookup unavailable',String((error as Error)?.message||error));}}
      return Response.json({sites:options,duty_site:dutySite,role:client?'client':admin?'admin':supervisor?'supervisor':'officer'});
    }
    if (['overview','residents','rules','violations','resident_save','rule_save','issue','resubmit','review','records_check','export','rent_roll','vehicle_save','resident_lookup','import_residents','import_verify'].includes(action)) {
      const rejected=await sitePermitted();if(rejected)return rejected;
    }
    // Single property-scoped resident/vehicle registry shared by the client,
    // officers' parking workflow, and incident/trespass party selectors.
    // A legacy single-car resident is projected as a vehicle until migrated,
    // without rewriting or losing any pre-existing lease record.
    const publicResident=(row:any)=>({id:row.id,site_name:row.site_name,full_name:row.full_name,
      unit_number:row.unit_number,building:row.building,phone:row.phone,email:row.email,lease_id:row.lease_id,lease_status:row.lease_status,
      lease_start:row.lease_start,lease_end:row.lease_end,resident_type:row.resident_type,
      vehicle_plate:row.vehicle_plate,vehicle_state:row.vehicle_state,vehicle_year:row.vehicle_year,
      vehicle_make:row.vehicle_make,vehicle_model:row.vehicle_model,vehicle_color:row.vehicle_color,vehicle_vin:row.vehicle_vin});
    const publicVehicle=(v:any)=>({id:v.id,resident_id:v.resident_id,site_name:v.site_name,
      plate:v.plate,state:v.state,year:v.year,make:v.make,model:v.model,color:v.color,vin:v.vin,
      permit_number:v.permit_number,permit_status:v.permit_status,vehicle_status:v.vehicle_status,unit_number:v.unit_number});
    const residentCars=(residents:any[],registered:any[])=>{
      const cars=registered.map(publicVehicle);
      for(const row of residents){
        if(!plateKey(row.vehicle_plate))continue;
        if(cars.some(v=>v.resident_id===row.id&&plateKey(v.plate)===plateKey(row.vehicle_plate)&&clean(v.state).toUpperCase()===clean(row.vehicle_state).toUpperCase()))continue;
        cars.push({id:'legacy:'+row.id,resident_id:row.id,site_name:site,plate:plateKey(row.vehicle_plate),state:clean(row.vehicle_state)||'VA',year:row.vehicle_year||'',make:row.vehicle_make||'',model:row.vehicle_model||'',color:row.vehicle_color||'',vin:row.vehicle_vin||'',permit_number:'',permit_status:'unknown',vehicle_status:'registered',unit_number:row.unit_number||''});
      }
      return cars;
    };
    // Property-specific, idempotent CSV/list import. Client/admin can stage up
    // to 30 rows per request, with per-row results and no cross-property writes.
    // Each repeated resident with a new plate links an additional vehicle.
    // Records AI searches every ACTIVE company property automatically.
    // This endpoint is restricted to authorized operational employees. No
    // client portal user can use it to search another property's residents.
    if(action==='search_all'){
      if(!officer)return fail('Authorized officer records search required',403);
      const term=clean(data.query,120).toLowerCase();
      if(term.length<2)return fail('Enter at least two characters',400);
      const tokens=term.split(/\s+/).filter(Boolean);
      const allowed=new Set((await getLocations()).filter(activeLocation).map((l:any)=>siteKey(l.site_name)));
      if(!allowed.size)return Response.json({matches:[],total_matches:0,source:'Authorized company property registry'});
      // Page the complete authorized registry rather than silently losing older residents/vehicles.
      const readAll=async(entity:any)=>{const rows=[];for(let skip=0;;skip+=500){const page=await entity.list('id',500,skip);rows.push(...page);if(page.length<500)return rows;}};
      const [people,cars]=await Promise.all([readAll(entities.PropertyResident),readAll(entities.PropertyVehicle)]);
      const vehicles=(cars||[]).filter((v:any)=>allowed.has(siteKey(v.site_name)));
      const carsByResident=new Map();
      for(const car of vehicles){const rows=carsByResident.get(car.resident_id)||[];rows.push(car);carsByResident.set(car.resident_id,rows);}
      const matches=(people||[]).filter((p:any)=>allowed.has(siteKey(p.site_name))).filter((p:any)=>{
        const related=carsByResident.get(p.id)||[];
        const fields=[p.full_name,p.unit_number,p.building,p.phone,p.email,p.lease_status,p.lease_id,p.site_name,p.vehicle_plate,p.vehicle_vin,
          ...related.flatMap((v:any)=>[v.plate,v.vin,v.make,v.model,v.year,v.color,v.permit_number])].map((v:any)=>clean(v,240).toLowerCase());
        return tokens.every(token=>fields.some(value=>value.includes(token)));
      }).map((p:any)=>({id:p.id,entity:'PropertyResident',source:'Property resident registry',
        ...publicResident(p),address:clean(p.unit_number),vehicles:(carsByResident.get(p.id)||[]).map(publicVehicle)}));
      const vehicleMatches=vehicles.filter((v:any)=>{
        const fields=[v.plate,v.vin,v.make,v.model,v.year,v.color,v.permit_number,v.site_name,v.unit_number].map(value=>clean(value,240).toLowerCase());
        return tokens.every(token=>fields.some(value=>value.includes(token)));
      }).map((v:any)=>({...publicVehicle(v),entity:'PropertyVehicle',source:'Property vehicle registry',label:[v.plate,v.state,v.year,v.make,v.model].filter(Boolean).join(' '),vehicle_plate:v.plate,vehicle_state:v.state,vehicle_vin:v.vin,location:v.site_name,status:v.vehicle_status}));
      return Response.json({success:true,matches:[...matches,...vehicleMatches],total_matches:matches.length+vehicleMatches.length,source:'Authorized property registry',partial:false});
    }
    if(action==='import_verify'){
      if(!client&&!admin)return fail('Rent roll verification requires client or administrator access',403);
      const rows=await siteRecords(entities.PropertyResident,1500,'resident');
      if(rows.length>=1500)return fail('Rent roll exceeds the verification limit; narrow the property scope.',409);
      return Response.json({success:true,site_name:site,verified_resident_count:rows.length,verified_at:dates()});
    }
    if(action==='import_residents'){
      if(!client&&!admin)return fail('Rent roll import is for assigned clients and administrators only',403);
      const inputRows=Array.isArray(data.rows)?data.rows:[];
      if(!inputRows.length||inputRows.length>30)return fail('Import 1 to 30 rows per batch. The importer will submit larger CSV files in batches.');
      const existing=await siteRecords(entities.PropertyResident,700,'resident');
      const cars=await siteRecords(entities.PropertyVehicle,950);
      if(existing.length>=700||cars.length>=950)return fail('Property registry exceeds the safe import batch limit. Contact an administrator before importing.',409);
      const keys=(name:any,unit:any)=>clean(name).toLowerCase().replace(/\s+/g,' ')+'|'+clean(unit).toLowerCase().replace(/\s+/g,' ');
      let created=0,updated=0,vehicles_created=0,duplicates=0;
      const errors:any[]=[];
      for(let i=0;i<inputRows.length;i++){
        const row=inputRows[i]||{};
        try{
          if(typeof row!=='object'||Array.isArray(row))throw Error('Invalid resident row');
          if(row.site_name&&siteKey(row.site_name)!==siteKey(site))throw Error('Property in CSV does not match the selected site');
          const full_name=clean(row.full_name,160),unit_number=clean(row.unit_number,80);
          if(!full_name||!unit_number)throw Error('Resident full name and apartment/unit are required');
          const identity=keys(full_name,unit_number);
          const matches=existing.filter((item:any)=>keys(item.full_name,item.unit_number)===identity);
          if(matches.length>1)throw Error('Multiple existing residents share this name and unit; edit manually to avoid merging the wrong person');
          const old=matches[0];
          const record:any={site_name:site,full_name,unit_number,updated_by:clean(user.email),updated_at:dates()};
          const fields=['building','lease_id','lease_start','lease_end','resident_type','phone','email','emergency_contact','notes'];
          for(const field of fields)if(row[field]!==undefined&&clean(row[field]))record[field]=clean(row[field],field==='notes'?1000:160);
          if(row.lease_status!==undefined&&clean(row.lease_status)){
            const value=clean(row.lease_status).toLowerCase();
            if(!['active','pending','former'].includes(value))throw Error('Lease status must be active, pending or former');
            record.lease_status=value;
          }else if(!old)record.lease_status='active';
          if(row.monthly_rent!==undefined&&clean(row.monthly_rent)){
            const amount=Number(row.monthly_rent);
            if(!Number.isFinite(amount)||amount<0||amount>100000)throw Error('Invalid monthly rent');
            record.monthly_rent=amount;
          }
          if(row.rent_due_day!==undefined&&clean(row.rent_due_day)){
            const due=Number(row.rent_due_day);
            if(!Number.isSafeInteger(due)||due<1||due>31)throw Error('Rent due day must be 1-31');
            record.rent_due_day=due;
          }
          const plate=plateKey(row.vehicle_plate||row.license_plate||row.plate);
          const state=clean(row.vehicle_state||row.license_state||'VA',3).toUpperCase();
          if(plate&&plate.length<2)throw Error('Vehicle plate must have at least 2 characters');
          if(plate){
            const conflict=cars.find((v:any)=>plateKey(v.plate)===plate&&clean(v.state).toUpperCase()===state);
            if(conflict&&conflict.resident_id!==old?.id)throw Error('License plate already registered to a different resident at this property');
            const legacyConflict=existing.find((v:any)=>keys(v.full_name,v.unit_number)!==identity&&plateKey(v.vehicle_plate)===plate&&clean(v.vehicle_state||'VA').toUpperCase()===state);
            if(legacyConflict)throw Error('License plate belongs to another resident in the existing rent roll');
          }
          let saved;
          if(old){await entities.PropertyResident.update(old.id,record);Object.assign(old,record);saved=old;updated++;}
          else{saved=await entities.PropertyResident.create({...record,registered_by:clean(user.email)});existing.push(saved);created++;}
          if(!plate)continue;
          const matched=cars.find((v:any)=>v.resident_id===saved.id&&plateKey(v.plate)===plate&&clean(v.state).toUpperCase()===state);
          if(matched){duplicates++;continue;}
          // Historical single-car records remain searchable without duplicating
          // their vehicle registration on reimport.
          if(plateKey(saved.vehicle_plate)===plate&&clean(saved.vehicle_state||'VA').toUpperCase()===state){duplicates++;continue;}
          const car:any={site_name:site,resident_id:saved.id,resident_name:saved.full_name,unit_number:saved.unit_number,
            plate,state,year:clean(row.vehicle_year||row.year),make:clean(row.vehicle_make||row.make),
            model:clean(row.vehicle_model||row.model),color:clean(row.vehicle_color||row.color),
            vin:clean(row.vehicle_vin||row.vin,25),permit_number:clean(row.permit_number),
            permit_status:clean(row.permit_status||'active'),vehicle_status:'registered',updated_at:dates(),updated_by:clean(user.email)};
          const vehicle=await entities.PropertyVehicle.create(car);cars.push(vehicle);vehicles_created++;
        }catch(error:any){errors.push({row:i+1,error:clean(error?.message||'Import row failed',240)});}
      }
      return Response.json({success:true,site_name:site,processed:inputRows.length,successful_rows:created+updated,
        failed_rows:errors.length,residents_created:created,
        residents_updated:updated,vehicles_created,duplicates,errors});
    }
    if(action==='vehicle_save'){
      if(!client&&!admin)return fail('Client or administrator registration required',403);
      const input=data.vehicle||{};
      const resident=await entities.PropertyResident.get(clean(input.resident_id));
      if(!resident||siteKey(resident.site_name)!==siteKey(site))return fail('Select a resident on this property rent roll',404);
      const plate=plateKey(input.plate);
      if(plate.length<2)return fail('Vehicle license plate required');
      const state=clean(input.state||'VA',3).toUpperCase();
      const conflict=(await siteRecords(entities.PropertyVehicle,500)).find((car:any)=>
        car.id!==clean(data.id)&&plateKey(car.plate)===plate&&clean(car.state).toUpperCase()===state);
      if(conflict)return fail(conflict.resident_id===resident.id?
        'This plate is already registered to this resident. Edit its existing vehicle record instead.':
        'This plate is registered to a different resident at this property. Resolve the duplicate before saving.',409);
      const legacyConflict=(await siteRecords(entities.PropertyResident,300,'resident')).find((other:any)=>
        other.id!==resident.id&&plateKey(other.vehicle_plate)===plate&&clean(other.vehicle_state).toUpperCase()===state);
      if(legacyConflict)return fail('This plate is already associated with another resident in the legacy property rent roll. Resolve that resident record before adding a second registration.',409);
      const record:any={site_name:site,resident_id:resident.id,resident_name:resident.full_name,unit_number:resident.unit_number,
        plate,state,year:clean(input.year),make:clean(input.make),
        model:clean(input.model),color:clean(input.color),vin:clean(input.vin,25).toUpperCase(),
        permit_number:clean(input.permit_number),permit_status:clean(input.permit_status||'active'),
        vehicle_status:clean(input.vehicle_status||'registered'),updated_at:dates(),updated_by:clean(user.email)};
      let result;
      if(data.id){const existing=await entities.PropertyVehicle.get(clean(data.id));
        if(!existing||siteKey(existing.site_name)!==siteKey(site)||existing.resident_id!==resident.id)return fail('Vehicle is not linked to that resident at this property',404);
        result=await entities.PropertyVehicle.update(existing.id,record);
      }else result=await entities.PropertyVehicle.create(record);
      return Response.json({success:true,vehicle:publicVehicle(result)});
    }
    if (['overview','residents','records_check','rent_roll','resident_lookup'].includes(action)) {
      const rows=await siteRecords(entities.PropertyResident,['resident_lookup','records_check'].includes(action)?2400:800,'resident');
      const registered=await siteRecords(entities.PropertyVehicle,action==='resident_lookup'?1200:500);
      const vehicles=residentCars(rows,registered);
      if(action==='rent_roll'||action==='resident_lookup'){
        const q=clean(data.query,120).toLowerCase();
        if(action==='resident_lookup'&&!officer)return fail('Officer resident lookup access required',403);
        if(action==='resident_lookup'&&q.length<2)return Response.json({residents:[],vehicles:[],total_matches:0,query_required:true,source:'Property rent roll (not DMV/NCIC)'});
        const tokens=q.split(/\s+/).filter(Boolean);
        const residents=(action==='rent_roll'&&(client||admin)?rows:rows.map(publicResident)).filter(row=>{
          if(!q)return true;
          const cars=vehicles.filter(v=>v.resident_id===row.id);
          const indexed=[row.full_name,row.unit_number,row.building,row.phone,row.email,row.lease_id,row.lease_status,row.resident_type,row.lease_start,row.lease_end,
            ...cars.flatMap(v=>[v.plate,v.state,v.year,v.make,v.model,v.color,v.vin,v.permit_number,v.permit_status,v.vehicle_status,v.unit_number])].map(value=>clean(value,240).toLowerCase()).filter(Boolean);
          return tokens.every(token=>indexed.some(value=>value.includes(token)));
        });
        // Return every matching resident on the authorized property. A former
        // 60-person UI cap hid household members with the same name/address.
        const ids=new Set(residents.map(row=>row.id));
        return Response.json({residents,vehicles:vehicles.filter(v=>ids.has(v.resident_id)),total_matches:residents.length,verified_resident_count:rows.length,site_name:site,query:q,source:'Property rent roll (not DMV/NCIC)'});
      }
      if(action==='residents'||action==='overview') {
        const residents=client?rows:rows.map(publicResident);
        if(action==='residents')return Response.json({residents,vehicles});
        const [rules,violations]=await Promise.all([siteRecords(entities.PropertyParkingRule,100),entities.ParkingViolation.filter({location:site},'-created_date',200)]);
        return Response.json({residents,vehicles,rules,violations:violations.filter((v:any)=>siteKey(v.location)===siteKey(site)&&(!client||v.client_visible!==false))});
      }
      if(!officer)return fail('Officer records access required',403);
      const query=clean(data.query,100).toLowerCase();if(query.length<2)return fail('Enter a person name, plate or VIN');
      const terms=query.split(/\s+/).filter(term=>/[a-z0-9]{2,}/i.test(term));
      if(!terms.length)return fail('Enter a name or a complete plate/VIN');
      const found=rows.filter((row:any)=> {
        const cars=vehicles.filter(v=>v.resident_id===row.id);
        const searchable=[row.full_name,row.unit_number,row.building,row.phone,row.email,row.lease_id,row.resident_type,row.lease_status,
          ...cars.flatMap((v:any)=>[v.plate,v.state,v.year,v.make,v.model,v.color,v.vin,v.permit_number,v.permit_status])]
          .map(value=>clean(value,240).toLowerCase()).filter(Boolean);
        return terms.every(term=>searchable.some(value=>value.includes(term)));
      }).map((row:any)=>({id:row.id,source:'Property resident registry',...publicResident(row),
        // Address is intentionally taken from the saved rent-roll unit field.
        // Letter-coded Creighton streets were expanded at import; don't invent
        // a postal address when a resident has a numeric apartment only.
        address:clean(row.unit_number),
        vehicles:vehicles.filter(v=>v.resident_id===row.id)}));
      const parking=await entities.ParkingViolation.filter({location:site},'-created_date',150);
      const past=parking.filter((p:any)=>siteKey(p.location)===siteKey(site) && (plateKey(p.license_plate).includes(plateKey(query))||clean(p.subject_name||p.vehicle_owner).toLowerCase().includes(query))).slice(0,20)
        .map((p:any)=>({id:p.id,source:'Parking violation',citation_number:p.citation_number,date:p.violation_date,status:p.status,license_plate:p.license_plate,violation_type:p.violation_type}));
      return Response.json({matches:[...found,...past],resident_matches:found.length,prior_violations:past.length,source:'Internal Pathfinder records only; not DMV/NCIC'});
    }
    if(action==='resident_save') {
      if(!client&&!admin)return fail('Client or admin property access required',403);
      const input=data.resident||{};
      const record:any={site_name:site};for(const field of residentFields)if(field!=='site_name')record[field]=clean(input[field],field==='notes'?1000:180);
      if(!record.full_name)return fail('Resident name required');
      if(!['active','pending','former'].includes(record.lease_status))record.lease_status='pending';
      if(input.monthly_rent!==undefined&&clean(input.monthly_rent)){
        const monthly=Number(input.monthly_rent);
        if(!Number.isFinite(monthly)||monthly<0||monthly>100000)return fail('Enter a valid nonnegative monthly rent amount');
        record.monthly_rent=monthly;
      }
      if(input.rent_due_day!==undefined&&clean(input.rent_due_day)){
        const due=Number(input.rent_due_day);
        if(!Number.isSafeInteger(due)||due<1||due>31)return fail('Rent due day must be from 1 through 31');
        record.rent_due_day=due;
      }
      if(record.vehicle_plate)record.vehicle_plate=plateKey(record.vehicle_plate);
      record.updated_by=clean(user.email);record.updated_at=dates();
      let result;
      if(data.id){const old=await entities.PropertyResident.get(clean(data.id));if(!old||siteKey(old.site_name)!==siteKey(site))return fail('Resident not found at this property',404);result=await entities.PropertyResident.update(old.id,record);}
      else result=await entities.PropertyResident.create({...record,registered_by:clean(user.email)});
      return Response.json({success:true,resident:result});
    }
    if(action==='rule_save'){
      if(!client&&!admin)return fail('Client or admin property access required',403);
      const r=data.rule||{};
      const amount=Number(r.fine_amount||0);
      if(!clean(r.label)||!clean(r.violation_type)||!Number.isFinite(amount)||amount<0||amount>10000)return fail('A violation label, type, and valid fine are required');
      const record={site_name:site,label:clean(r.label),violation_type:clean(r.violation_type),description:clean(r.description,1200),fine_amount:amount,warning_only:r.warning_only===true,active:r.active!==false,updated_by:clean(user.email),updated_at:dates()};
      let result;
      if(data.id){const old=await entities.PropertyParkingRule.get(clean(data.id));if(!old||siteKey(old.site_name)!==siteKey(site))return fail('Rule not found at property',404);result=await entities.PropertyParkingRule.update(old.id,record);}
      else result=await entities.PropertyParkingRule.create(record);
      return Response.json({success:true,rule:result});
    }
    if(action==='issue'){
      if(!officer)return fail('Only officers can issue parking notices',403);
      const input=data.violation||{};
      const entry:any={};for(const field of parkingFields)if(input[field]!==undefined)entry[field]=typeof input[field]==='string'?clean(input[field],field==='description'?2200:300):input[field];
      if(!plateKey(entry.license_plate)||!clean(entry.violation_type))return fail('Plate and violation type are required');
      entry.license_plate=plateKey(entry.license_plate);entry.location=site;
      // Never trust a flag or linked resident id supplied by the officer.
      // Plate verification happens against server-side property records only.
      entry.resident_id='';entry.resident_verified=false;
      const residents=await siteRecords(entities.PropertyResident,300,'resident');
      const registeredVehicles=await siteRecords(entities.PropertyVehicle,500);
      const match=registeredVehicles.find((v:any)=>plateKey(v.plate)===entry.license_plate && clean(v.state).toUpperCase()===clean(entry.license_state).toUpperCase());
      const matchingResident=match?residents.find((r:any)=>r.id===match.resident_id):residents.find((r:any)=>plateKey(r.vehicle_plate)===entry.license_plate && clean(r.vehicle_state).toUpperCase()===clean(entry.license_state).toUpperCase());
      if(matchingResident){entry.resident_id=matchingResident.id;entry.resident_verified=clean(matchingResident.lease_status)==='active';entry.vehicle_record_id=match?.id||'';
        entry.unit_number=entry.unit_number||matchingResident.unit_number;entry.vehicle_owner=entry.vehicle_owner||matchingResident.full_name;}
      entry.violation_date=entry.violation_date||dates().slice(0,10);
      entry.violation_time=entry.violation_time||dates().slice(11,16);
      entry.citation_number=`BPS-PV-${crypto.randomUUID().slice(0,12).toUpperCase()}`;
      const rules=await siteRecords(entities.PropertyParkingRule,100);
      const rule=rules.find((r:any)=>r.violation_type===entry.violation_type&&r.active!==false);
      entry.warning_issued=rule?.warning_only===true||entry.warning_issued===true;
      entry.fine_amount=entry.warning_issued?0:Number(rule?.fine_amount||0);
      entry.status='issued';entry.supervisor_review_status='pending';entry.client_review_status='pending';entry.client_visible=true;
      entry.officer_name=clean(user.full_name||`${user.first_name||''} ${user.last_name||''}`.trim()||user.email);
      entry.officer_id=String(user.id);
      entry.approval_history=[history(user,'issued',entry.description||'Officer submitted parking notice')];
      Object.assign(entry,await resolveReportTeam(sdk,user,entry));
      const result=await entities.ParkingViolation.create(entry);
      return Response.json({success:true,violation:result});
    }
    if(action==='resubmit'){
      if(!officer)return fail('Officer report access required',403);
      const id=clean(data.id);
      const original=await entities.ParkingViolation.get(id);
      if(!original||!scope(original.location)||siteKey(original.location)!==siteKey(site))return fail('Notice not found at site',404);
      if(original.status!=='rejected'&&original.supervisor_review_status!=='returned')return fail('Only returned notices can be resubmitted');
      if(!admin && String(original.officer_id||original.created_by_id||original.created_by||'')!==String(user.id)
        && clean(original.created_by).toLowerCase()!==clean(user.email).toLowerCase())return fail('Only the issuing officer or an administrator may edit this notice',403);
      const input=data.violation||{};
      const patch:any={};for(const field of parkingFields){if(input[field]!==undefined)patch[field]=typeof input[field]==='string'?clean(input[field],field==='description'?2200:300):input[field];}
      if(patch.license_plate)patch.license_plate=plateKey(patch.license_plate);
      patch.location=original.location;patch.citation_number=original.citation_number;
      // The server's property registry is authoritative; a client payload
      // cannot mark an arbitrary plate as an active registered resident.
      const currentPlate=plateKey(patch.license_plate||original.license_plate);
      const currentState=clean(patch.license_state||original.license_state).toUpperCase();
      const residents=await siteRecords(entities.PropertyResident,300,'resident');
      const car=(await siteRecords(entities.PropertyVehicle,500)).find((v:any)=>plateKey(v.plate)===currentPlate&&clean(v.state).toUpperCase()===currentState);
      const registered=car?residents.find((r:any)=>r.id===car.resident_id):residents.find((r:any)=>plateKey(r.vehicle_plate)===currentPlate&&clean(r.vehicle_state).toUpperCase()===currentState);
      patch.resident_id=registered?.id||'';patch.resident_verified=!!registered&&clean(registered.lease_status)==='active';patch.vehicle_record_id=car?.id||'';
      patch.fine_amount=original.fine_amount;patch.status='issued';patch.supervisor_review_status='pending';patch.was_rejected=true;
      patch.approval_history=[...(Array.isArray(original.approval_history)?original.approval_history:[]),history(user,'resubmitted',patch.description||'Officer revised returned parking notice')].slice(-60);
      Object.assign(patch,await resolveReportTeam(sdk,user,{...original,...patch}));
      return Response.json({success:true,violation:await entities.ParkingViolation.update(id,patch)});
    }
    if(action==='violations'||action==='export'){
      const since=action==='export'?new Date(Date.now()-30*86400000).toISOString().slice(0,10):'';
      const chunkSize=action==='export'?250:150;
      let offset=Math.max(0,Math.min(2500,Number(data.offset)||0));
      const startingOffset=offset;
      const rows:any[]=[];
      let hasMore=false;
      const maxReads=action==='export'?12:1;
      for(let page=0;page<maxReads;page++){
        const batch=await entities.ParkingViolation.filter({location:site},'-created_date',chunkSize,offset);
        if(!Array.isArray(batch))throw Error('Parking records service returned invalid data');
        rows.push(...batch);
        offset+=batch.length;
        hasMore=batch.length===chunkSize;
        if(!hasMore)break;
      }
      const violations=rows.filter((row:any)=>siteKey(row.location)===siteKey(site) && (!since||String(row.violation_date||'')>=since)
        && (!client || row.client_visible!==false));
      return Response.json({violations,window_days:action==='export'?30:null,next_offset:hasMore?offset:null,
        truncated:action==='export'&&hasMore,starting_offset:startingOffset});
    }
    if(action==='review'){
      const id=clean(data.id);if(!id)return fail('Notice ID required');
      const old=await entities.ParkingViolation.get(id);
      if(!old||!scope(old.location)||siteKey(old.location)!==siteKey(site))return fail('Notice not found at this property',404);
      const status=clean(data.status);
      const notes=clean(data.notes,1000);
      let patch:any={};
      if(client){if(!['acknowledged','disputed','resolved'].includes(status))return fail('Invalid client response');patch={client_review_status:status,client_notes:notes};}
      else if(supervisor){
        const scoped=await allowedOfficers();
        if(scoped && !scoped.has(String(old.officer_id)))return fail('This notice is outside your assigned platoon and operational area',403);
        if(!['approved','returned','rejected'].includes(status))return fail('Invalid supervisor decision');
        if(old.status!=='issued')return fail('Only submitted, pending notices can be approved or returned');
        if((status==='returned'||status==='rejected')&&!notes)return fail('A reason is required when returning a notice');
        patch=status==='approved'?{supervisor_review_status:'approved',status:'approved',supervisor_notes:notes}:{supervisor_review_status:'returned',status:'rejected',supervisor_notes:notes,admin_notes:notes,was_rejected:true};}
      else return fail('Review access required',403);
      patch.approval_history=[...(Array.isArray(old.approval_history)?old.approval_history:[]),history(user,client?'client_review':'supervisor_review',`${status}: ${notes}`)].slice(-60);
      const result=await entities.ParkingViolation.update(id,patch);
      return Response.json({success:true,violation:result});
    }
    return fail('Unknown parking action',400);
  } catch(error:any){
    const message=String(error?.message||error||'Unknown failure');
    console.error('manageParkingRecords',currentAction||'unknown',message);
    if(message.includes('Active property directory'))return fail(message,503);
    if(/rate limit|too many requests|429|throttl/i.test(message))return fail('Parking and Rent Roll are temporarily rate limited. Retry after the API cooldown.',429);
    if(/PropertyVehicle|PropertyResident|not found|entity.*does not exist/i.test(message))return fail('The property resident or vehicle registry could not load. Please retry or contact an administrator.',503);
    return fail(`Unable to complete ${currentAction||'property records'} for this property. The server could not load the required records; retry or contact administration.`,503);
  }
});