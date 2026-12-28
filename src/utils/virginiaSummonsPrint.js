// Source artwork: user-provided Virginia Uniform Summons court copy, VUS REV. 7-01-14.
// This is a historical print reference, not the unavailable current 2021 printing proof.
// Only the shared identity / charge / appearance area is reused for the other reference copies.
const esc = value => String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;');
const dateParts = value => String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/)?.slice(1) || [];
const dateValue = value => {const [y,m,d]=dateParts(value);return y?m+'/'+d+'/'+y:String(value??'');};
const clock = value => {
  const m=String(value??'').match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if(!m||Number(m[1])>23||Number(m[2])>59)return {time:String(value??''),period:''};
  const h=Number(m[1]); return {time:(h%12||12)+':'+m[2],period:h>=12?'PM':'AM'};
};
const dateDay = value => {
  const [y,m,d]=dateParts(value); if(!y)return '';
  const dt=new Date(y+'-'+m+'-'+d+'T12:00:00Z');
  return Number.isNaN(dt.getTime())?'':new Intl.DateTimeFormat('en-US',{weekday:'short',timeZone:'UTC'}).format(dt);
};
const yesNo = (yes,no) => yes===true&&no!==true?'yes':no===true&&yes!==true?'no':'';
const nonempty = value => value!==undefined&&value!==null&&value!=='';
const rect = (x,y,w,h) => 'left:'+((x-46)/1104*100).toFixed(4)+'%;top:'+((y-100)/850*100).toFixed(4)+'%;width:'+(w/1104*100).toFixed(4)+'%;height:'+(h/850*100).toFixed(4)+'%';
const agencyFields=[['Agency incident number','agency_incident_number'],['Arrestee number','agency_arrestee_number'],['Arrest type','agency_arrest_type'],['Arrest weapon classification','agency_weapon_classification'],['Criminal activity code','agency_criminal_activity'],['Drug category','agency_drug_category'],['Multiple clearances / indictments','agency_multiple_clearances'],['Ethnicity code','agency_ethnicity'],['Residence status','agency_residence_status'],['Disposition if under 18','agency_under18_disposition'],['UCR offense code','agency_ucr_code']];
const feeFields = [['110/201 Fine','fine_110_201'],['114/129/237 Civil penalty','fine_114_129_237_civil'],['460 Traffic fee','fine_460_fixed_traffic'],['461 Misdemeanor fee','fine_461_misdemeanor'],['462 Drug fee','fine_462_drugs'],['121 Trial absence fee','tried_in_absence_fee'],['244 Security fee','ch_security_fee'],['120/217 Attorney fee','ct_appt_atty_fee'],['113 Witness fee','witness_fee'],['243 Academy fee','local_training_academy_fee'],['Total amount','total_amount'],['109 Interest','interest_charge'],['Total with interest','total_with_interest']];
const fmtMoney = value => nonempty(value)&&Number.isFinite(Number(value))?'$'+Number(value).toFixed(2):'';

export function getSummonsPlacements(s, options={}) {
  const entries=[], notes=[];
  function add(key,label,value,x,y,w,h=14,size=9,lines=1) {
    const raw=String(value??''); let display=raw;
    // Keep long values intact rather than hiding text under printed borders.
    const max=Math.max(4,Math.floor(w/(size/0.90*0.61))*lines);
    if(raw.length>max || (lines===1&&/[\n\r]/.test(raw))){notes.push([label,raw]);display='See addendum';}
    entries.push({key,label,value:display,raw,x,y,w,h,size,lines});
  }
  function mark(key,label,val,x,y){add(key,label,val?'X':'',x,y,11,13,9,1);}
  function yn(key,label,v,x,y){mark(key+'_yes',label+' — Yes',v==='yes',x,y);mark(key+'_no',label+' — No',v==='no',x+44,y);}
  const hearing=clock(s.hearing_time), offense=clock(s.offense_time||s.time_offense);
  const [hy,hm,hd]=dateParts(s.hearing_date), [dy,dm,dd]=dateParts(s.defendant_dob);
  const same=s.mailing_address_same_above===true;
  const court=s.court_name||'';
  const code=[s.state_code_section?'VA: '+s.state_code_section:'',s.local_code_section?'LOCAL: '+s.local_code_section:''].filter(Boolean).join('  /  ')||s.violation_law_section;
  add('agency','Issuing agency','BLACK POINT',331,133,240,15,10);
  add('case_number','Stamped case number',s.case_number,889,133,170,15);
  add('court_name','Court / jurisdiction',court,234,168,407,27,10,2);
  mark('traffic','General District Court (Traffic)',s.court_type==='traffic',233,205);
  mark('criminal','General District Court (Criminal)',s.court_type==='criminal',233,221);
  mark('juvenile','Juvenile & Domestic Relations District Court',s.court_type==='juvenile_domestic',233,237);
  if(['general_district','other'].includes(s.court_type))notes.push(['Court type (verify appropriate box)',s.court_other||s.court_type]);
  add('court_address','Court address',[s.court_address,s.court_room?'Room '+s.court_room:''].filter(Boolean).join(' · '),234,255,407,45,9,2);
  add('hearing_date','Hearing date',hy?hm+'/'+hd:'',252,318,182,15);
  add('hearing_year','Hearing year',hy?hy.slice(2):'',465,318,27,15);
  add('hearing_time','Hearing time',hearing.time,515,318,62,15);
  mark('hearing_am','Hearing AM',hearing.period==='AM',580,305);
  mark('hearing_pm','Hearing PM',hearing.period==='PM',580,320);
  for(const [name,x] of [['state',347],['county',415],['city',491],['town',541]])
    mark('law_'+name,'Violation of '+name,s.violation_jurisdiction===name,x,336);
  add('law_section','State/local law section',code,317,359,201,16,8);
  add('charge','Describe charge',s.violation_charge_description||s.violation_description,234,377,405,41,9,3);
  add('vcc','VCC / recorded violation code',s.violation_code,500,437,145,29,9,2);
  yn('cmv','Commercial motor vehicle',yesNo(s.cmv_yes,s.cmv_no),414,421);
  yn('hazmat','Hazardous materials',s.hazmat_status,414,433);
  yn('fatality','Resulted in fatality',s.fatality_status,414,445);
  yn('corridor','Highway safety corridor',yesNo(s.highway_safety_corridor_yes,s.highway_safety_corridor_no),414,457);
  mark('prepayment','Prepayment indicated in record',s.appearance_requirement==='prepayment_authorized',234,579);
  add('court_phone','Court telephone',s.court_phone,297,620,178,15,9);
  mark('mail_same','Mailing address same as residence',same,343,642);
  mark('mail_changed','Change from DL',s.mailing_address_change_from_dl===true,343,658);
  if(!same){
    add('mail_street','Mailing P.O. box / street',s.mailing_address_po_box,518,656,277,24,9,2);
    add('mail_city','Mailing city',s.mailing_city_town,798,656,111,24,9,2);
    add('mail_state','Mailing state',s.mailing_state,914,656,70,24);
    add('mail_zip','Mailing ZIP',s.mailing_zip,990,656,70,24);
  }
  add('last','Last name',s.defendant_name_last,652,163,148,32,10,2);
  add('first','First name',s.defendant_name_first,808,163,139,32,10,2);
  add('middle','Middle name',s.defendant_name_middle,948,163,111,32,10,2);
  add('residence','Residential address',s.defendant_address,651,208,348,30,10,2);
  add('res_juris','Residence jurisdiction',s.residential_jurisdiction,1006,208,53,30,8,2);
  add('city','City/town',s.defendant_city_town,651,252,208,29,10,2);
  add('state','State',s.defendant_state,865,252,100,29);
  add('zip','ZIP',s.defendant_zip,989,252,69,29);
  add('race','Race',s.defendant_race,652,299,42,26,8);
  add('sex','Sex',s.defendant_sex,699,299,40,26,8);
  add('dob_month','Date of birth month',dm,746,308,30,17,8);
  add('dob_day','Date of birth day',dd,780,308,29,17,8);
  add('dob_year','Date of birth year',dy,813,308,30,17,8);
  add('height_ft','Height feet',s.defendant_height_ft,846,308,31,17,8);
  add('height_in','Height inches',s.defendant_height_in,880,308,22,17,8);
  add('weight','Weight',s.defendant_weight,905,299,50,27,8);
  add('eyes','Eyes',s.defendant_eyes,959,299,46,27,8);
  add('hair','Hair',s.defendant_hair,1010,299,48,27,8);
  add('dl','Driver license/CDL',s.defendant_license_no,651,338,354,15,9);
  add('dl_state','License state',s.defendant_license_state||s.defendant_dl_state,1011,338,48,19,8);
  mark('cdl_yes','CDL holder yes',s.cdl_holder==='yes',719,350);
  mark('cdl_no','CDL holder no',s.cdl_holder==='no',756,350);
  add('vehicle_year','Vehicle year',s.vehicle_year||s.defendant_dl_year,673,377,38,27,8);
  add('vehicle_make','Vehicle make',s.vehicle_make||s.defendant_dl_make,715,377,40,27,8,2);
  add('vehicle_type','Vehicle type',s.vehicle_type,758,377,40,27,8,2);
  add('vehicle_plate','Plate number',s.vehicle_plate,804,377,164,27,9);
  add('registration_year','Registration year',s.vehicle_registration_year||s.defendant_license_year,971,377,36,27,8);
  add('plate_state','Plate state',s.vehicle_plate_state,1011,377,48,27,8);
  add('offense_jurisdiction','Jurisdiction of offense',s.jurisdiction,652,419,129,31,9,2);
  add('offense_date','Date of offense',dateValue(s.offense_date||s.date_of_offense),787,419,95,31,9);
  add('offense_day','Day of week',s.day_of_week||dateDay(s.offense_date||s.date_of_offense),887,419,75,31,9);
  add('offense_time_am','AM offense time',offense.period==='AM'?offense.time:'',967,421,63,14,8);
  add('offense_time_pm','PM offense time',offense.period==='PM'?offense.time:'',967,437,63,14,8);
  add('direction','Direction',s.direction,653,467,66,32,9);
  mark('accident_yes','Accident yes',s.accident_yes_no==='yes',737,479);
  mark('accident_no','Accident no',s.accident_yes_no==='no',771,479);
  add('weather','Weather',s.weather,790,467,60,32,8,2);
  add('route','Route number/street',s.route_street,855,467,205,32,9,2);
  add('location','Location of offense',s.location_of_offense||s.location,652,515,407,28,9,2);
  add('arrest_date','Arrest date',dateValue(s.arrest_date),652,558,107,27,9);
  add('arrest_location','Arrest location',s.arrest_location,764,558,294,27,9,2);
  add('officer','Officer',s.officer_name||options.officerName,651,602,305,36,10,2);
  add('badge','Badge / code',s.officer_code_badge||options.badge,964,602,97,35,9,2);
  if(s.offense_zone)notes.push(['Offense zone',s.offense_zone]);
  if(s.officer_precinct)notes.push(['Officer precinct',s.officer_precinct]);
  if(s.offense_county_city)notes.push(['Offense locality',s.offense_county_city]);
  if(s.violation_law_section&&code!==s.violation_law_section)notes.push(['Previously recorded law section',s.violation_law_section]);
  if((s.hazmat_resulted_fatality_yes===true||s.hazmat_resulted_fatality_no===true)&&(!s.hazmat_status||!s.fatality_status))notes.push(['Classification','Legacy combined hazardous materials / fatality answer requires verification; not split into independent answers.']);
  return {entries,notes};
}
const field = (label,value='') => '<div class="panel-field"><b>'+esc(label)+'</b><span>'+esc(value)+'</span></div>';
const panel = (title,body,x,y,w,h) => '<section class="panel" style="'+rect(x,y,w,h)+'"><h2>'+esc(title)+'</h2>'+body+'</section>';
const renderField = f => '<div class="overlay" data-field="'+esc(f.key)+'" aria-label="'+esc(f.label)+'" style="'+rect(f.x,f.y,f.w,f.h)+';font-size:'+f.size+'px;line-height:1.1">'+esc(f.value)+'</div>';
const copyNames={court:'COURT COPY',defendant:'DEFENDANT COPY',agency:'AGENCY COPY',officer:'OFFICER COPY'};
const sourceNote='2014 REFERENCE / NOT FOR SERVICE OR FILING';
const footer = copy => '<div class="ref-caption">'+esc(copy)+' • '+sourceNote+'</div>';
const stylesheet = '@page{size:letter landscape;margin:.24in .28in}*{box-sizing:border-box}body{margin:0;background:#e9edf2;color:#000;font-family:Arial,Helvetica,sans-serif}.toolbar{position:sticky;top:0;z-index:20;background:#162a3e;color:white;padding:10px 14px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;font:14px Arial}.toolbar button{border:1px solid #98a9b6;border-radius:4px;background:white;color:#182b3e;padding:7px 12px;cursor:pointer;font-weight:700}.toolbar button[aria-pressed=true]{background:#b8d7f0}.toolbar .warning{flex-basis:100%;font-size:12px;color:#f6d38e}.sheet{width:10in;margin:14px auto;background:white;break-after:page;page-break-after:always;overflow:visible}.sheet[hidden]{display:none!important}.sheet.last-selected{break-after:auto;page-break-after:auto}.art{position:relative;width:100%;aspect-ratio:1104/850;isolation:isolate}.art>img{position:absolute;inset:0;width:100%;height:100%;object-fit:fill;z-index:-1}.overlay{position:absolute;white-space:pre-wrap;overflow-wrap:anywhere;overflow:visible;font-weight:600;padding:0 1px;color:#112334}.panel{position:absolute;border:1px solid #000;color:black;background:white;padding:5px;font:9px/1.17 Arial;overflow:visible}.panel h2{font-size:10px;text-align:center;text-transform:uppercase;line-height:1.1;padding:3px 0;margin:0 0 4px;border-bottom:1px solid black}.panel-field{padding:4px 0;border-bottom:1px solid #888;min-height:26px;overflow-wrap:anywhere}.panel-field b{display:block;font-size:8px;text-transform:uppercase}.panel-field span{display:block;min-height:10px;font-weight:600}.panel p{margin:5px 0;line-height:1.2}.agency-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0 8px}.agency-grid .panel-field{min-height:42px}.ref-caption{text-align:center;font:700 9px/18px Arial;letter-spacing:.25px;color:#444}.vertical{position:absolute;writing-mode:vertical-rl;text-orientation:mixed;display:flex;justify-content:center;align-items:center;border:1px solid black;font:bold 12px Arial;text-align:center}.appendix{padding:.35in;min-height:7.5in;font-size:13px}.appendix h1{font-size:20px;margin-top:0}.appendix h2{font-size:15px}.appendix dl>div{border-bottom:1px solid #bbb;padding:7px 0;overflow-wrap:anywhere}.appendix dt{font-weight:bold}.appendix dd{margin:3px 0;white-space:pre-wrap}.appendix .note{padding:12px;border:1px solid #999;line-height:1.5}.copy-heading{position:absolute;font:700 11px Arial;text-align:center}.reference-footer{position:absolute;font:700 9px Arial;text-align:center}.notice-title{font-weight:700} @media print{body{background:white!important}.toolbar{display:none!important}.sheet{margin:0 auto}.art img{print-color-adjust:exact;-webkit-print-color-adjust:exact}.overlay{color:black}.panel{background:white}.ref-caption{color:black}.sheet:not([hidden]){break-inside:avoid}.appendix{break-inside:auto}}';
const scripts = 'function setCopy(key){document.querySelectorAll(".sheet").forEach(el=>{el.hidden=key!=="all"&&el.dataset.group!==key;el.classList.remove("last-selected")});const visible=[...document.querySelectorAll(".sheet:not([hidden])")];visible[visible.length-1]?.classList.add("last-selected");document.querySelectorAll("[data-select]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.select===key)));} async function printCopies(){try{await Promise.all([...document.querySelectorAll(".sheet:not([hidden]) img")].map(img=>img.decode()));window.print()}catch(e){alert("The source artwork did not load. Reload the preview before printing.")}}setCopy("all");';

export function buildVirginiaSummonsHtml(s, options={}) {
  const {entries,notes}=getSummonsPlacements(s,options);
  const origin=options.assetBase||'';
  const common=entries.map(renderField).join('');
  const source=(name)=>esc(origin+'/summons-templates/vus-2014-'+name+'.png');
  const feeNotes=feeFields.filter(([,key])=>nonempty(s[key])).map(([label,key])=>[label+' (recorded, not assessed)',fmtMoney(s[key])]);
  const extraAgency=[['Linked CAD call',s.linked_call_number],['Internal tracking number',s.summons_number],['Recorded date',dateValue(s.summons_date)]].filter(([,v])=>nonempty(v));
  function appendix(copy,fields,heading='Additional recorded details'){
    if(!fields.length)return '';
    return '<main class="sheet appendix" data-group="'+copy+'" data-copy="'+copy+' addendum"><h1>'+copyNames[copy]+' — '+esc(heading)+'</h1><p>Case number: '+esc(s.case_number)+'</p><dl>'+fields.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>'+footer(copyNames[copy])+'</main>';
  }
  const defendantLeft=panel('Waiver of trial / plea', '<p>Current approved waiver language not supplied.</p>'+field('Defendant signature')+field('Date')+'<h2>Juvenile / guardian</h2>'+field('Parent / legal guardian')+field('Date')+field('Clerk / notary / magistrate')+field('Commission expiration'),49,151,173,520);
  const defendantBottom=panel('Pretrial waiver and prepayment instructions','<p>The authorized defendant instructions and reverse-side notices must be taken from the current approved original. This reference does not establish prepayment eligibility or a payment amount.</p>'+field('Court contact',s.court_phone)+field('Appearance instruction as recorded',s.appearance_requirement==='required'?'Appearance required':s.appearance_requirement==='prepayment_authorized'?'Prepayment recorded as authorized':''),230,691,832,231);
  const agencyLeft=panel('Agency record',field('Case number',s.case_number)+field('Internal tracking number',s.summons_number)+field('Incident / CAD reference',s.linked_call_number)+field('Arrestee reference',s.agency_arrestee_number)+field('Reporting classification',s.agency_ucr_code)+field('Precinct',s.officer_precinct),49,151,173,520);
  const agencyBottom=panel('Agency reporting / record routing','<div class="agency-grid">'+agencyFields.map(([label,key])=>field(label,s[key])).join('')+'</div>',230,691,832,231);
  const officerLeft=panel('Officer record',field('Case number',s.case_number)+field('Internal record',s.summons_number)+field('CAD reference',s.linked_call_number)+field('Officer',s.officer_name||options.officerName)+field('Badge',s.officer_code_badge||options.badge)+field('Precinct',s.officer_precinct),49,151,173,520);
  const officerBottom=panel('Officer notes',field('Recorded date',dateValue(s.summons_date))+field('Offense zone',s.offense_zone)+field('Officer notes'),230,691,832,231);
  const copyHeader = copy => copy==='court'?'':'<div class="copy-heading" style="'+rect(48,107,175,31)+'">'+copyNames[copy]+'</div>';
  const rightNotice='<div class="vertical" style="'+rect(1074,151,69,531)+'">READ THE APPROVED NOTICE ON REVERSE</div>';
  const make=(copy,side='',bottom='')=>{
    const art='<main class="sheet" data-group="'+copy+'" data-copy="'+copy+' front"><div class="art"><img alt="2014 Virginia Uniform Summons reference artwork" src="'+source(copy==='court'?'court':'core')+'">'+common+copyHeader(copy)+side+bottom+(copy==='defendant'?rightNotice:'')+(copy==='court'?'':'<div class="reference-footer" style="'+rect(230,927,832,15)+'">'+copyNames[copy]+' · Reference layout from 2014 artwork</div>')+'</div>'+footer(copyNames[copy])+'</main>';
    // Court fee entries are listed separately: court decision and assessment blocks remain blank.
    const extras=copy==='court'?[...notes,...extraAgency,...feeNotes]:copy==='defendant'?notes:notes;
    return art+appendix(copy,extras);
  };
  const reverse='<main class="sheet appendix" data-group="defendant" data-copy="defendant reverse"><h1>DEFENDANT COPY — REVERSE</h1><div class="note"><strong>Official reverse page has not been supplied.</strong><p>This space is reserved for the current approved Virginia Uniform Summons reverse. It is not the official notice and must not be substituted for it.</p></div><h2>Recorded hearing and contact details</h2><dl><div><dt>Court</dt><dd>'+esc(s.court_name)+'</dd></div><div><dt>Court address</dt><dd>'+esc(s.court_address)+'</dd></div><div><dt>Hearing date / time</dt><dd>'+esc(dateValue(s.hearing_date)+' '+clock(s.hearing_time).time+' '+clock(s.hearing_time).period)+'</dd></div><div><dt>Court telephone</dt><dd>'+esc(s.court_phone)+'</dd></div></dl>'+footer('DEFENDANT REVERSE')+'</main>';
  return '<!doctype html><html><head><meta charset="utf-8"><title>Summons print preview — '+esc(s.case_number||s.summons_number)+'</title><style>'+stylesheet+'</style></head><body data-no-company-footer="true"><div class="toolbar"><strong>Print preview</strong>'+[['all','All copies'],['court','Court'],['defendant','Defendant + reverse'],['agency','Agency'],['officer','Officer']].map(([key,name])=>'<button data-select="'+key+'" aria-pressed="false" onclick="setCopy(\''+key+'\')">'+esc(name)+'</button>').join('')+'<button onclick="printCopies()">Print selected copies</button><button onclick="window.close()">Close</button><span class="warning">Uses the supplied 2014 court artwork. Current approved copies and defendant reverse are not verified; reference only, not for service or filing.</span></div>'+make('court')+make('defendant',defendantLeft,defendantBottom)+reverse+make('agency',agencyLeft,agencyBottom)+make('officer',officerLeft,officerBottom)+'<script>'+scripts+'</script></body></html>';
}
export function openVirginiaSummonsPrint(summons,options={}) {
  const printWindow=window.open('','','width=1250,height=960');
  if(!printWindow)throw new Error('Pop-up blocked. Allow pop-ups to review the summons.');
  printWindow.document.write(buildVirginiaSummonsHtml(summons,{...options,assetBase:window.location.origin}));
  printWindow.document.close();printWindow.focus();
}
