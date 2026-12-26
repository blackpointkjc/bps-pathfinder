// Existing routes remain permission-checked bookmarks into the consolidated center.
export const PERSONNEL_VIEWS={
 HRManageCompanyEmployees:'people',ManageCompanyEmployees:'people',OfficerRoster:'people',
 AdminOfficerRoster:'roster-records',AdminOfficerManagement:'availability',Personnel:'account-controls',
 HROverview:'workforce',RankStructure:'command',RankDuties:'duties',DivisionDirectory:'organization',
 AdminDivisions:'organization',AdminPlatoonAssignments:'assignments',AdminPromotions:'promotions',
};
export const PERSONNEL_PAGES=Object.keys(PERSONNEL_VIEWS);
export const personnelViewUrl=(view,search='')=>{
 const params=new URLSearchParams(search);params.set('view',view);return '/PersonnelCenter?'+params.toString();
};
export const personnelAliasUrl=(page,search='')=>PERSONNEL_VIEWS[page]?personnelViewUrl(PERSONNEL_VIEWS[page],search):null;

export const PERSONNEL_LABELS={HRManageCompanyEmployees:'Employee records HR company directory',ManageCompanyEmployees:'Company directory employee records',OfficerRoster:'Officer roster',AdminOfficerRoster:'Officer roster administration',AdminOfficerManagement:'Personnel command officer availability',Personnel:'Personnel administration account duty controls',HROverview:'HR workforce overview operations dashboard',RankStructure:'Chain of command rank structure',RankDuties:'Rank duties',DivisionDirectory:'Division directory regions',AdminDivisions:'Divisions regions company structure',AdminPlatoonAssignments:'Platoon assignments regional assignment',AdminPromotions:'Promotions rank changes'};
