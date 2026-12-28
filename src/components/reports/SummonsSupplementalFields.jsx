import React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const choices = [['yes','Yes'],['no','No']];
const sections = {
  court: ['Court address and contact', [['issuing_agency_name','Issuing agency name (leave blank to write on form)'],['court_name','Court jurisdiction / name'],['court_address','Court full street address'],['court_room','Courtroom'],['court_phone','Court telephone'],['appearance_requirement','Court appearance instruction',[['required','Appearance required'],['prepayment_authorized','Prepayment authorized by court']]]]],
  residence: ['Residence details', [['residential_jurisdiction','Residential jurisdiction']]],
  vehicle: ['Vehicle registration', [['vehicle_plate','Vehicle registration plate'],['vehicle_plate_state','Plate state'],['vehicle_registration_year','Registration year'],['vehicle_type','Vehicle body type'],['cdl_holder','CDL holder',choices]]],
  offense: ['Applicable law and additional offense details', [['violation_jurisdiction','Law jurisdiction',[['state','State'],['county','County'],['city','City'],['town','Town']]],['state_code_section','Virginia Code section'],['local_code_section','Local ordinance section'],['offense_zone','Offense zone']]],
  officer: ['Officer assignment', [['officer_precinct','Precinct / assignment']]],
  agency: ["Agency reporting (when applicable)", [["agency_incident_number", "Agency incident number"], ["agency_arrestee_number", "Agency arrestee number"], ["agency_arrest_type", "Agency arrest type code"], ["agency_weapon_classification", "Agency arrest weapon classification code"], ["agency_criminal_activity", "Agency criminal activity reporting code"], ["agency_drug_category", "Agency drug category code"], ["agency_multiple_clearances", "Agency multiple clearances / indictments code"], ["agency_ethnicity", "Agency ethnicity reporting code"], ["agency_residence_status", "Agency residence status code"], ["agency_under18_disposition", "Agency disposition for under-18 arrestee"], ["agency_ucr_code", "Agency UCR offense code"]]],
  flags: ['Separate offense classifications', [['hazmat_status','Hazardous materials',choices],['fatality_status','Resulted in fatality',choices]]],
};

export const supplementalDefaults = Object.fromEntries(Object.values(sections).flatMap(([, fields]) => fields.map(([key]) => [key,''])));

export default function SummonsSupplementalFields({ group, data, onChange }) {
  const [title, fields] = sections[group];
  const change = (key,value) => onChange(previous => ({...previous,[key]:value}));
  return <section className="space-y-3">
    <h3 className="font-semibold text-lg border-b pb-2">{title}</h3>
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {fields.map(([key,label,options]) => <div key={key} className="space-y-2">
        <Label htmlFor={key}>{label}</Label>
        {options ? <Select value={data[key] || 'unknown'} onValueChange={value => change(key,value === 'unknown' ? '' : value)}>
          <SelectTrigger id={key}><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="unknown">Not recorded / unknown</SelectItem>{options.map(([value, name]) => <SelectItem value={value} key={value}>{name}</SelectItem>)}</SelectContent>
        </Select> : <Input id={key} value={data[key] ?? ''} onChange={event => change(key,event.target.value)} />}
      </div>)}
    </div>
    {group === 'agency' && <p className="text-sm text-slate-600">Use the validated agency reporting codes only. These fields are printed on the agency copy, not the defendant copy.</p>}
    {group === 'flags' && (data.hazmat_resulted_fatality_yes === true || data.hazmat_resulted_fatality_no === true) && <p className="text-sm text-amber-700">This older record contains a combined hazardous-materials/fatality answer. Verify the two independent answers; the previous answer cannot establish either separately.</p>}
  </section>;
}
