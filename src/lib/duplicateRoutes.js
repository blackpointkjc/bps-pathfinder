// The original route stays permission-checked. Only redirect when the caller
// also has permission for the canonical workbench; no role grant is implied.
export const DUPLICATE_ROUTES={
 AdminPTOReview:['AdminPTOApproval',{},'PTO review'],
 AdminExpenseApproval:['AccountingExpenses',{},'Expense approvals'],
 CriminalComplaints:['VACriminalComplaints',{},'Virginia criminal complaints'],
 TrespassingNotices:['VATrespassNotices',{},'Virginia trespass notices'],
 OfficerPerformance:['MyPerformanceAnalytics',{},'My performance'],
 OfficerAnalytics:['MyPerformanceAnalytics',{},'Officer analytics'],
 TeamChat:['OfficerChat',{},'Team chat'],
 AdminClientReports:['AdminReports',{report_view:'clientreports'},'Client reports'],
 AdminClientFeedback:['AdminReports',{report_view:'feedback'},'Client feedback'],
 TrainerOverview:['TrainerCenter',{section:'overview'},'Training overview'],
 ManageStudents:['TrainerCenter',{section:'students'},'Students & approvals'],
 AdminTraining:['TrainerCenter',{section:'courses'},'Build & assign training'],
 AdminTrainingCompliance:['TrainerCenter',{section:'compliance',compliance_view:'officer-records'},'Certification review'],
 TrainingComplianceTracker:['TrainerCenter',{section:'compliance',compliance_view:'overview'},'Compliance tracker'],
 AdminCertificationAlerts:['TrainerCenter',{section:'compliance',compliance_view:'alerts'},'Certification alerts'],
 TrainingManageCompanyEmployees:['TrainerCenter',{section:'compliance',compliance_view:'officer-records'},'Training personnel'],
 TrainingRecords:['TrainerCenter',{section:'classes'},'Training records'],
 AdminDocuments:['TrainerCenter',{section:'documents'},'Training documents'],
 AdminQRCheckpoints:['AdminQRCenter',{site_view:'manage'},'QR checkpoints'],
 AdminPropertyDutyRules:['AdminQRCenter',{site_view:'manage'},'Property duty rules'],
 AdminQRPrintManager:['AdminQRCenter',{site_view:'print'},'Print patrol codes'],
 AdminQRReports:['AdminQRCenter',{site_view:'reports'},'Patrol verification reports'],
 AdminEquipment:['AdminAssets',{asset_view:'equipment'},'Equipment'],
 AdminPlannedShifts:['AdminScheduling',{admin_schedule_tool:'planned'},'Staffing plans'],
 AdminShiftBids:['AdminScheduling',{admin_schedule_tool:'bids'},'Open shifts & bids'],
 AdminAIScheduling:['AdminScheduling',{admin_schedule_tool:'assistant'},'Scheduling assistant'],
 AdminAbsenceCoverage:['PersonnelCenter',{view:'availability'},'Absence coverage'],
};
export function duplicateRouteUrl(page,search='',allowed=()=>true){
 const entry=DUPLICATE_ROUTES[page];
 if(!entry||!allowed(page)||!allowed(entry[0]))return null;
 const params=new URLSearchParams(search);
 for(const [key,value] of Object.entries(entry[1]))params.set(key,value);
 return '/'+entry[0]+(params.size?'?'+params.toString():'');
}
export const duplicateRouteParams=page=>DUPLICATE_ROUTES[page]?new URLSearchParams(DUPLICATE_ROUTES[page][1]).toString():undefined;
