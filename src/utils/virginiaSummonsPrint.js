const esc = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
const dateValue = (value) => {
  if (!value) return '';
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  return match ? match[2] + '/' + match[3] + '/' + match[1] : String(value);
};
const timeValue = (value, period) => {
  if (!value) return '';
  const m = String(value).match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return String(value);
  const hour = Number(m[1]);
  return (hour % 12 || 12) + ':' + m[2] + ' ' + (hour >= 12 ? 'PM' : 'AM');
};
const field = (label, value = '', size = '') => '<div class="field '+size+'"><div class="label">'+esc(label)+'</div><div class="value">'+esc(value)+'</div></div>';
const row = (...fields) => '<div class="row" style="grid-template-columns:repeat('+fields.length+',minmax(0,1fr))">'+fields.join('')+'</div>';
const check = (checked, label) => '<span class="check"><span class="square">'+(checked ? 'X' : '')+'</span> '+esc(label)+'</span>';
const boolValue = (yes,no) => yes === true && no !== true ? 'yes' : no === true && yes !== true ? 'no' : '';
const yn = (label,value) => '<div class="yn"><span>'+esc(label)+'</span><span>'+check(value==='yes','Yes')+check(value==='no','No')+'</span></div>';
const section = (title,content) => '<div class="section"><h2>'+esc(title)+'</h2>'+content+'</div>';
const signature = label => field(label,'','signature');
const dateDay = value => {
  const m = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const date = new Date(m[1]+'-'+m[2]+'-'+m[3]+'T12:00:00Z');
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en-US',{weekday:'long',timeZone:'UTC'}).format(date);
};
const fees = [
  ['110/201 fine','fine_110_201'],['114/129/237 civil penalty','fine_114_129_237_civil'],
  ['460 traffic fee','fine_460_fixed_traffic'],['461 misdemeanor fee','fine_461_misdemeanor'],
  ['462 drug fee','fine_462_drugs'],['121 trial absence fee','tried_in_absence_fee'],
  ['244 security fee','ch_security_fee'],['120/217 attorney fee','ct_appt_atty_fee'],
  ['113 witness fee','witness_fee'],['243 academy fee','local_training_academy_fee'],
  ['Total recorded','total_amount'],['109 interest','interest_charge'],['Total with interest','total_with_interest']
];
const amount = value => value !== '' && value != null && Number.isFinite(Number(value)) ? '$'+Number(value).toFixed(2) : '';

export function buildVirginiaSummonsHtml(s, options = {}) {
  const officer = s.officer_name || options.officerName || '';
  const badge = s.officer_code_badge || options.badge || '';
  const court = s.court_name || '';
  const jurisdiction = s.violation_jurisdiction || '';
  const same = s.mailing_address_same_above === true;
  const mail = same ? [s.defendant_address,s.defendant_city_town,s.defendant_state,s.defendant_zip] : [s.mailing_address_po_box,s.mailing_city_town,s.mailing_state,s.mailing_zip];
  const header = copy => '<header><div>'+field('Agency','BLACK POINT')+field('Pathfinder record #',s.summons_number)+'</div><div class="heading"><h1>Virginia Uniform Summons</h1><strong>REVIEW WORKSHEET — NOT FOR SERVICE OR FILING</strong><div>'+esc(copy)+'</div></div>'+field('Stamped case number',s.case_number)+'</header>';
  const courtSection = section('Court appearance',
    field('Court / jurisdiction',court) +
    '<div class="choices">'+check(s.court_type==='traffic','General district — traffic')+check(s.court_type==='criminal','General district — criminal')+check(s.court_type==='juvenile_domestic','Juvenile / domestic relations')+check(s.court_type==='general_district','General district — unspecified')+check(s.court_type==='other','Other')+'</div>'+
    (s.court_other ? field('Other court',s.court_other) : '')+
    field('Court street address',s.court_address)+row(field('Hearing date',dateValue(s.hearing_date)),field('Hearing time',timeValue(s.hearing_time)),field('Room',s.court_room))+
    field('Court telephone',s.court_phone));
  const chargeSection = section('Charge',
    '<div class="choices inline">'+['state','county','city','town'].map(v => check(jurisdiction===v,v)).join('')+'</div>'+
    row(field('Virginia Code',s.state_code_section),field('Local ordinance',s.local_code_section))+
    row(field('Law section as recorded',s.violation_law_section),field('Recorded VCC / code',s.violation_code))+
    field('Description of charge',s.violation_charge_description || s.violation_description,'charge')+
    yn('Commercial motor vehicle',boolValue(s.cmv_yes,s.cmv_no))+
    yn('Hazardous materials',s.hazmat_status)+yn('Resulted in fatality',s.fatality_status)+
    yn('Highway safety corridor',boolValue(s.highway_safety_corridor_yes,s.highway_safety_corridor_no))+
    ((s.hazmat_resulted_fatality_yes===true || s.hazmat_resulted_fatality_no===true) && (!s.hazmat_status || !s.fatality_status) ? '<p class="note">Legacy combined classification is recorded; verify the separate answers.</p>' : ''));
  const appearance = section('Appearance and signature',
    '<div class="choices">'+check(s.appearance_requirement==='required','Appearance required (as recorded)')+check(s.appearance_requirement==='prepayment_authorized','Prepayment authorized (as recorded)')+'</div>'+
    '<p class="note">Promise-to-appear statement and signature must be completed on the approved summons.</p>'+signature('Defendant signature — approved form only'));
  const address = section('Mailing address',
    '<div class="choices inline">'+check(same,'Same as residence')+check(s.mailing_address_change_from_dl===true,'Changed from DL')+'</div>'+
    field('P.O. box / street',mail[0])+row(field('City / town',mail[1]),field('State',mail[2]),field('ZIP',mail[3])));
  const person = section('Defendant',
    row(field('Last',s.defendant_name_last),field('First',s.defendant_name_first),field('Middle',s.defendant_name_middle))+
    row(field('Residence address',s.defendant_address),field('Residence jurisdiction',s.residential_jurisdiction))+
    row(field('City / town',s.defendant_city_town),field('State',s.defendant_state),field('ZIP',s.defendant_zip))+
    row(field('Race',s.defendant_race),field('Sex',s.defendant_sex),field('Date of birth',dateValue(s.defendant_dob)))+
    row(field('Height', [s.defendant_height_ft!=null && s.defendant_height_ft!=='' ? s.defendant_height_ft+' ft' : '',s.defendant_height_in!=null && s.defendant_height_in!=='' ? s.defendant_height_in+' in' : ''].filter(Boolean).join(' ')),field('Weight',s.defendant_weight),field('Eyes',s.defendant_eyes),field('Hair',s.defendant_hair))+
    row(field('Driver license / CDL',s.defendant_license_no),field('DL state',s.defendant_license_state || s.defendant_dl_state))+
    yn('CDL holder',s.cdl_holder));
  const vehicle = section('Vehicle',
    row(field('Year',s.vehicle_year || s.defendant_dl_year),field('Make',s.vehicle_make || s.defendant_dl_make),field('Body type',s.vehicle_type))+
    row(field('Plate no.',s.vehicle_plate),field('Registration year',s.vehicle_registration_year || s.defendant_license_year),field('Plate state',s.vehicle_plate_state)));
  const offense = section('Offense / arrest',
    row(field('Offense jurisdiction',s.jurisdiction),field('County / city / town',s.offense_county_city))+
    row(field('Offense date',dateValue(s.offense_date || s.date_of_offense)),field('Day',s.day_of_week || dateDay(s.offense_date || s.date_of_offense)),field('Time',timeValue(s.offense_time || s.time_offense)))+
    row(field('Direction',s.direction),field('Accident',s.accident_yes_no),field('Weather',s.weather))+
    row(field('Route / street',s.route_street),field('Zone',s.offense_zone))+
    field('Offense location',s.location_of_offense || s.location)+
    row(field('Arrest date',dateValue(s.arrest_date)),field('Arrest location',s.arrest_location))+
    row(field('Officer',officer),field('Badge / code',badge),field('Precinct',s.officer_precinct)));
  const courtPanel = section('Court use only — blank',
    field('Counsel / attorney')+field('Plea')+field('Findings / disposition')+field('Sentence / conditions')+field('Suspended sentence / probation')+field('Continuance / next hearing')+field('Appeal / bond')+signature('Judge / clerk'));
  const defendantPanel = section('Trial waiver / plea',
    '<p class="note">Reserved for the approved waiver wording. Do not sign or use this worksheet as a waiver.</p>'+signature('Defendant signature')+field('Date')+
    '<h2>Juvenile / guardian</h2>'+signature('Parent or legal guardian signature')+field('Date')+signature('Notary / clerk / magistrate')+field('Commission expiration'));
  const agencyPanel = section('Agency / officer record',
    field('Linked CAD reference',s.linked_call_number)+field('Internal tracking number',s.summons_number)+field('Recorded date',dateValue(s.summons_date))+field('Officer',officer)+field('Badge / code',badge)+field('Precinct',s.officer_precinct)+
    field('Incident / arrestee reference')+field('Arrest type / classification')+field('UCR / reporting classification'));
  const payment = section('Pretrial waiver & payment instructions',
    '<p class="note">Use the current approved defendant-copy instructions and reverse-side notices. No amount or payment option is authorized by this worksheet.</p>');
  const feePanel = section('Recorded fee entries — not a court assessment',
    '<div class="fees">'+fees.map(([label,key]) => field(label,amount(s[key]))).join('')+'</div>');
  const front = (copy, left, bottom) => '<main class="sheet" data-copy="'+esc(copy)+'">'+header(copy)+'<div class="columns"><aside>'+left+'</aside><article>'+courtSection+chargeSection+appearance+address+'</article><article>'+person+vehicle+offense+'</article></div>'+bottom+'<footer>'+esc(copy)+' — INTERNAL REVIEW ONLY · Use approved form before service.</footer></main>';
  const reverse = '<main class="sheet reverse" data-copy="Defendant reverse">'+header('Defendant reverse — notice checklist')+
    '<div class="reverse-content"><h2>Reverse-side instructions</h2><p>The approved defendant reverse must accompany the approved summons. This page is a completeness checklist, not a substitute for the court’s required notices.</p>'+
    ['Court appearance requirements','Prepayment eligibility and instructions','Waiver of trial and plea wording','Juvenile and guardian requirements','Payment and court contact information','Consequences and other mandated notices'].map(v => '<div class="checkline">'+check(false,v+' — verify against approved reverse')+'</div>').join('')+
    field('Recorded court telephone',s.court_phone)+field('Recorded court address',s.court_address)+'</div><footer>DEFENDANT REVERSE — REVIEW ONLY</footer></main>';
  return '<!doctype html><html><head><meta charset="utf-8"><title>Summons review — '+esc(s.case_number || s.summons_number)+'</title><style>'+
    '@page {size:letter landscape;margin:.27in .3in} *{box-sizing:border-box} html,body{margin:0;background:#e9ebee;color:#111;font-family:Arial,Helvetica,sans-serif;font-size:7pt} .toolbar{position:sticky;top:0;z-index:10;background:#172536;color:white;padding:10px;display:flex;gap:10px;align-items:center;font-size:11pt}.toolbar button{padding:7px 13px;cursor:pointer}.sheet{width:10.4in;min-height:7.68in;margin:12px auto;background:white;border:1px solid #222;display:flex;flex-direction:column;break-after:page;page-break-after:always}.sheet:last-child{break-after:auto;page-break-after:auto}header{display:grid;grid-template-columns:1.6in 1fr 1.7in;border-bottom:1px solid #111;align-items:center}.heading{text-align:center;padding:4px}.heading h1{font-size:13pt;line-height:1.05;margin:2px 0;text-transform:uppercase}.heading strong{display:block;font-size:8pt;color:#9b1717}.heading div{font-size:8pt;margin-top:2px}.columns{display:grid;grid-template-columns:1.82in 4.02in minmax(0,1fr);flex:1;align-items:stretch}.columns>aside,.columns>article{border-right:1px solid #222;min-width:0}.columns>article:last-child{border-right:0}.section{border-bottom:1px solid #222}.section h2,.reverse h2{font-size:7pt;text-transform:uppercase;line-height:1.1;background:#eee;text-align:center;margin:0;padding:3px;border-bottom:1px solid #222}.field{padding:2px 3px;min-height:23px;border-bottom:1px solid #999;overflow-wrap:anywhere}.field:last-child{border-bottom:0}.label{font-size:5pt;font-weight:bold;text-transform:uppercase;line-height:1.05}.value{font-size:7pt;line-height:1.15;min-height:10px;white-space:pre-wrap}.row{display:grid;border-bottom:1px solid #999}.row>.field{border-bottom:0;border-right:1px solid #999}.row>.field:last-child{border-right:0}.signature{min-height:33px}.charge{min-height:40px}.choices{padding:3px;display:flex;flex-direction:column;gap:2px;border-bottom:1px solid #999}.choices.inline{flex-direction:row;flex-wrap:wrap;gap:7px}.check{display:inline-flex;align-items:center;gap:3px;text-transform:uppercase;font-size:6.2pt}.square{display:inline-flex;width:8px;height:8px;border:1px solid #111;justify-content:center;align-items:center;font-size:7px;line-height:1}.yn{display:flex;justify-content:space-between;align-items:center;padding:2px 4px;border-bottom:1px solid #bbb;font-size:6.5pt}.yn>span:last-child{display:flex;gap:7px}.note{font-size:6.5pt;line-height:1.2;margin:4px}.fees{display:grid;grid-template-columns:repeat(7,1fr)}.fees .field{border-right:1px solid #999}.reverse-content{padding:20px;font-size:11pt;line-height:1.5}.checkline{padding:10px;border-bottom:1px solid #bcbcbc}.checkline .check{font-size:10pt}footer{padding:3px 5px;margin-top:auto;font-weight:bold;text-align:center;border-top:1px solid #111;font-size:6.5pt} @media print {html,body{background:white}.toolbar{display:none!important}.sheet{margin:0 auto;min-height:7.68in}.heading strong{color:black}.section h2{background:#eee} }'+
    '</style></head><body data-no-company-footer="true"><div class="toolbar"><button onclick="window.print()">Print review worksheets</button><button onclick="window.close()">Close</button><span>Internal drafts only — not approved for service, filing, or signature.</span></div>'+
    front('Court copy review',courtPanel,feePanel)+front('Defendant copy review',defendantPanel,payment)+reverse+front('Agency copy review',agencyPanel,'')+front('Officer copy review',agencyPanel,'')+'</body></html>';
}

export function openVirginiaSummonsPrint(summons, options = {}) {
  const printWindow = window.open('', '', 'width=1200,height=900');
  if (!printWindow) throw new Error('Pop-up blocked. Allow pop-ups to review the summons.');
  printWindow.document.write(buildVirginiaSummonsHtml(summons, options));
  printWindow.document.close();
  printWindow.focus();
}
