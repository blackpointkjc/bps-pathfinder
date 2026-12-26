# Pathfinder page inventory and consolidation

Every JSX page is inventoried below. Canonical routes preserve deep links and both route permissions; retained pages have not been deleted or rewritten solely because they share entities. CAD/dispatch workstations and role-scoped officer/client/student views remain separate. The source column is a static list of direct entity/function dependencies (up to eight) or page imports, not a runtime verification of every action.

| Page | Route disposition | Direct source/component references |
|---|---|---|
| AccountingCenter | Independent workflow / role view — retained | AccountingPayroll, PayrollDates, AccountingInvoices, AccountingExpenses, AccountingProfit |
| AccountingExpenses | Independent workflow / role view — retained | getAccountingData, manageAccountingExpenses |
| AccountingInvoices | Independent workflow / role view — retained | applyInvoiceLateFees, generateWeeklyInvoices, getAccountingData, manageAccountingRecords |
| AccountingOverview | Independent workflow / role view — retained | getAccountingData |
| AccountingPayroll | Independent workflow / role view — retained | generateScheduledPayroll, getAccountingData, manageAccountingPayroll |
| AccountingProfit | Independent workflow / role view — retained | getAccountingData |
| AccountingTaxLiability | Retired → AccountingPayroll | Shared component / client-side UI |
| AccountingW2Generator | Retired → AccountingPayroll | Shared component / client-side UI |
| ActiveTracker | Independent workflow / role view — retained | Shared component / client-side UI |
| AdminAIScheduling | Canonical → AdminScheduling | CallOut, OfficerAvailability, Schedule, TimeOffRequest |
| AdminAbsenceCoverage | Canonical → PersonnelCenter | Shared component / client-side UI |
| AdminAnalytics | Independent workflow / role view — retained | DutyAttendanceAdjustment, getCompanyAnalyticsSegment, getCompanyPerformanceData, sendDailyCompanySummary |
| AdminAnnouncements | Independent workflow / role view — retained | Announcement, AnnouncementReceipt |
| AdminAssets | Independent workflow / role view — retained | Shared component / client-side UI |
| AdminAutoDispatchControls | Operational route — unchanged | manageAutoDispatchConfig |
| AdminBrowserControl | Independent workflow / role view — retained | Shared component / client-side UI |
| AdminCenter | Independent workflow / role view — retained | AdminDashboard |
| AdminCertificationAlerts | Canonical → TrainerCenter | CertificationTodo |
| AdminClientFeedback | Canonical → AdminReports | ClientFeedback, Commendation, Complaint |
| AdminClientReports | Canonical → AdminReports | IncidentReport, MaintenanceReport, ParkingViolation, PayrollPeriod, ShiftReport, TimeEntry, TrespassingNotice |
| AdminCommendations | Canonical → ProfessionalStandards | Announcement, Commendation, Notification |
| AdminComplaints | Canonical → ProfessionalStandards | Complaint, Notification |
| AdminConfidentialReports | Canonical → ProfessionalStandards | ConfidentialReport |
| AdminDashboard | Independent workflow / role view — retained | ActiveOfficer, TimeEntry, User, getRoleWorkQueue, getWorkforceSnapshot |
| AdminDivisions | Canonical → PersonnelCenter / organization | Division, Location, manageCompanyPlatoons, manageHRDivisions |
| AdminDocuments | Canonical → TrainerCenter | TrainingDocument, manageTrainingDocuments |
| AdminDutyAttendance | Independent workflow / role view — retained | DutyAttendanceAdjustment, getCompanyAnalyticsSegment, getRoleWorkQueue, syncDutyAttendanceFollowUps |
| AdminEquipment | Canonical → AdminAssets | Equipment |
| AdminExpenseApproval | Canonical → AccountingExpenses | Shared component / client-side UI |
| AdminGeofenceAlerts | Independent workflow / role view — retained | GeofenceAlert, manageGeofenceAlerts, manageLocations |
| AdminLocationTracker | Independent workflow / role view — retained | GeofenceAlert, LocationHistory, TimeEntry, getLocationAuditReport |
| AdminLocations | Independent workflow / role view — retained | manageClientAssignments, manageLocations |
| AdminManualPTO | Independent workflow / role view — retained | getPTORequests |
| AdminMessages | Independent workflow / role view — retained | DirectMessage |
| AdminNotifications | Independent workflow / role view — retained | Notification |
| AdminOfficerManagement | Canonical → PersonnelCenter / availability | AvailabilityRequest, OfficerAvailability, Schedule, User, updateUser |
| AdminOfficerRoster | Canonical → PersonnelCenter / roster-records | OfficerRoster |
| AdminPTOApproval | Independent workflow / role view — retained | TimeOffRequest, getPTORequests |
| AdminPTOLossReport | Independent workflow / role view — retained | manageHRTimeEntries |
| AdminPTOReview | Canonical → AdminPTOApproval | AdminPTOApproval |
| AdminPayroll | Independent workflow / role view — retained | ExpenseReport, PayrollPeriod, TimeEntry, getPayrollPTOUsage |
| AdminPayrollConfig | Independent workflow / role view — retained | getAccountingData |
| AdminPerformanceReviews | Canonical → ProfessionalStandards | PerformanceReview, managePerformanceReviews |
| AdminPlannedShifts | Canonical → AdminScheduling | Location, managePlannedShifts |
| AdminPlatoonAssignments | Canonical → PersonnelCenter / assignments | getAppDirectory, manageCompanyPlatoons, reconcilePlatoonReporting, updateUser |
| AdminPortal | Independent workflow / role view — retained | Shared component / client-side UI |
| AdminPortalSettings | Independent workflow / role view — retained | Shared component / client-side UI |
| AdminPostOrders | Independent workflow / role view — retained | Shared component / client-side UI |
| AdminPromotions | Canonical → PersonnelCenter / promotions | manageCompanyPlatoons, managePromotions |
| AdminPropertyDutyRules | Canonical → AdminQRCenter | JobDutyRule, Location, QRCheckpoint |
| AdminQRCenter | Independent workflow / role view — retained | Shared component / client-side UI |
| AdminQRCheckpoints | Canonical → AdminQRCenter | JobDutyRule, Location, QRCheckpoint |
| AdminQRPrintManager | Canonical → AdminQRCenter | QRCheckpoint |
| AdminQRReports | Canonical → AdminQRCenter | JobDutyRule, QRCheckpoint, QRScanEvent |
| AdminReports | Independent workflow / role view — retained | CriminalComplaint, DailyActivityReport, DispatcherShiftReport, IncidentReport, ParkingViolation, ShiftReport, Summons, TrespassingNotice |
| AdminScheduling | Independent workflow / role view — retained | Shared component / client-side UI |
| AdminShiftBids | Canonical → AdminScheduling | Notification, OfficerAvailability, Schedule, ShiftBid, TimeOffRequest |
| AdminSpecialRequests | Independent workflow / role view — retained | Schedule, SpecialCoverageRequest, TimeOffRequest |
| AdminSupervisorCodes | Independent workflow / role view — retained | SupervisorDailyCode, SupervisorSiteCheck, generateSupervisorCode |
| AdminSupervisorReports | Canonical → ProfessionalStandards | IncidentReport, InspectionReport, Schedule, ShiftBid, SupervisorSiteCheck, TimeEntry, TrainingCompletion, WriteUpReport |
| AdminSupportStaffClock | Independent workflow / role view — retained | TimeEntry, createVerifiedTimeEntry |
| AdminTraining | Canonical → TrainerCenter | Notification, TrainingCompletion, TrainingModule |
| AdminTrainingCompliance | Canonical → TrainerCenter | Notification, TrainingAssignment, TrainingCompletion, TrainingModule, TrainingRequirement, TrainingSubmission, manageOfficerCertifications |
| AdminUsers | Independent workflow / role view — retained | AccessRequest, Announcement, AuditLog, CompanyImapMailbox, User, approveStudentAccount, companyImapMail, createPortalAccount |
| Announcements | Independent workflow / role view — retained | Announcement, AnnouncementReceipt, ScheduleWeekStatus |
| BOLOAlerts | Operational route — unchanged | BOLOAlert, manageBolo |
| CADCenter | Operational route — unchanged | TenantBranding |
| CallHistory | Operational route — unchanged | DispatchCall, IncidentReport, Location, PropertyAlert, getCallHistoryFeed |
| CallsForService | Independent workflow / role view — retained | CallForService, TimeEntry |
| ClientAlerts | Independent workflow / role view — retained | getClientSecurityAlerts |
| ClientCallHistory | Operational route — unchanged | CallHistory, CallNote, DispatchCall, IncidentReport, PropertyAlert |
| ClientCenter | Independent workflow / role view — retained | ClientDashboard, ClientAlerts, ClientCallHistory, ClientSchedule, ClientSupervisors |
| ClientDashboard | Independent workflow / role view — retained | CriminalComplaint, IncidentReport, MaintenanceReport, OpenDoorReport, ParkingViolation, ShiftReport, SpecialCoverageRequest, TrespassingNotice |
| ClientDocuments | Independent workflow / role view — retained | GeneralPostOrder, PostOrder |
| ClientFeedback | Independent workflow / role view — retained | ClientFeedback, getClientOfficerDirectory |
| ClientLocation | Independent workflow / role view — retained | updateMyClientLocation |
| ClientParkingRecords | Role-scoped shared component — retain separate access | ParkingRecords |
| ClientPayrollReport | Independent workflow / role view — retained | getClientBillingData |
| ClientQRReports | Independent workflow / role view — retained | JobDutyRule, QRCheckpoint, QRScanEvent, getClientOfficerDirectory |
| ClientReports | Independent workflow / role view — retained | CriminalComplaint, DailyActivityReport, IncidentReport, ParkingViolation, ShiftReport, Summons, TrespassingNotice, getClientOfficerDirectory |
| ClientSchedule | Independent workflow / role view — retained | Schedule, ScheduleWeekStatus, getClientOfficerDirectory |
| ClientSpecialRequests | Independent workflow / role view — retained | SpecialCoverageRequest, getClientOfficerDirectory |
| ClientSupervisors | Independent workflow / role view — retained | Shared component / client-side UI |
| ClientTrespass | Independent workflow / role view — retained | TrespassingNotice |
| CommandDashboard | Operational route — unchanged | Shared component / client-side UI |
| ConfidentialReport | Independent workflow / role view — retained | ConfidentialReport |
| CorporateBrowser | Independent workflow / role view — retained | Shared component / client-side UI |
| CriminalComplaints | Canonical → VACriminalComplaints | CriminalComplaint, TimeEntry |
| DailyActivityReports | Independent workflow / role view — retained | DailyActivityReport, OfficerRoster, ReportTodo, TimeEntry |
| Dashboard | Independent workflow / role view — retained | PayrollPeriod, Schedule, TimeEntry, TimeOffRequest, getMyTimeEntries |
| DispatchCenter | Operational route — unchanged | CallAssignment, CallNote, CallStatusLog, Message, OfficerWelfareCheck, manageOfficerWelfare, requestSupervisorAssist, sharedCadTimeline |
| DispatcherShiftReports | Operational route — unchanged | CallAssignment, DispatcherShiftReport, Unit, manage-dispatcher-shift-report |
| DivisionDirectory | Canonical → PersonnelCenter / organization | Shared component / client-side UI |
| DutySupervisorScheduling | Independent workflow / role view — retained | DutySupervisorAssignment, getSupervisorWorkspaceRecords, manageDutySupervisorSchedule |
| ExpenseReports | Independent workflow / role view — retained | ExpenseReport |
| FleetVehicleAssignments | Independent workflow / role view — retained | Schedule, Vehicle, VehicleAssignment, getFleetScheduleData |
| HRCenter | Independent workflow / role view — retained | ManageTimeEntries, AdminManualPTO, AdminPTOLossReport, AdminSupportStaffClock, HROverview |
| HRManageCompanyEmployees | Canonical → PersonnelCenter / people | ManageCompanyEmployees |
| HROverview | Canonical → PersonnelCenter / workforce | Schedule, TimeEntry, getRoleWorkQueue, getWorkforceSnapshot |
| HelpMe | Independent workflow / role view — retained | publicDispatch |
| Home | Independent workflow / role view — retained | Shared component / client-side UI |
| IAFORM | Independent workflow / role view — retained | PublicProfessionalStandards |
| IncidentReports | Independent workflow / role view — retained | BOLOAlert, IncidentReport, Notification, ReportTodo, TimeEntry, getIncidentReportHistory |
| MDCriminalComplaints | Independent workflow / role view — retained | MDCriminalComplaint, TimeEntry |
| MDTrespassNotices | Independent workflow / role view — retained | MDTrespassNotice, TimeEntry |
| MaintenanceReports | Independent workflow / role view — retained | MaintenanceReport, TimeEntry |
| ManageClients | Independent workflow / role view — retained | createPortalAccount, manageClientAssignments, updateUser |
| ManageCompanyEmployees | Canonical → PersonnelCenter / people | AuditLog, CompanyImapMailbox, Equipment, companyImapMail, getHRUsers, manageFormerEmployee, manageHREquipment, manageOfficerCertifications |
| ManageStudents | Canonical → TrainerCenter | TrainingCompletion, TrainingModule, approveStudentAccount, createPortalAccount, getTrainingUsers, updateUser |
| ManageTimeEntries | Independent workflow / role view — retained | Location, TimeEntry, calculatePTOForOfficer, manageHRTimeEntries |
| MyPerformanceAnalytics | Independent workflow / role view — retained | DutyAttendanceAdjustment, getMyPerformanceData |
| Navigation | Operational route — unchanged | Schedule, Unit, User, geocodeMissingCalls, geocodeNavigationDestination, getRoadSpeedLimit, routeNavigation, updateMyCallAssignment |
| OAuthConsent | Independent workflow / role view — retained | Shared component / client-side UI |
| OfficerAnalytics | Canonical → MyPerformanceAnalytics | MyPerformanceAnalytics |
| OfficerAvailability | Independent workflow / role view — retained | AvailabilityRequest, OfficerAvailability |
| OfficerCenter | Independent workflow / role view — retained | ConfidentialReport, OfficerPerformanceReviews, Dashboard, TimeClock, Schedule |
| OfficerChat | Independent workflow / role view — retained | ChatMention, OfficerChatMessage, getChatDirectory |
| OfficerDispatchQueue | Operational route — unchanged | CallAssignment, CallNote, getMyDispatchQueue, manageOfficerWelfare, requestSupervisorAssist, sharedCadTimeline, updateMyFieldCallStatus |
| OfficerInbox | Independent workflow / role view — retained | Shared component / client-side UI |
| OfficerPayrollDates | Role-scoped shared component — retain separate access | PayrollDates |
| OfficerPerformance | Canonical → MyPerformanceAnalytics | MyPerformanceAnalytics |
| OfficerPerformanceReviews | Independent workflow / role view — retained | manageOfficerPerformanceReviews |
| OfficerProfile | Independent workflow / role view — retained | Commendation, Complaint, Equipment, PerformanceReview, User, companyImapMail, enforceOfficerDutyStatus, updateMyHomeAddress |
| OfficerRoster | Canonical → PersonnelCenter / people | OfficerRoster |
| OfficerTraining | Independent workflow / role view — retained | Notification, TrainingAssignment, TrainingCompletion, TrainingModule, TrainingSubmission, officerTrainingAction |
| OpenDoorReports | Independent workflow / role view — retained | OpenDoorReport, TimeEntry |
| OpenShifts | Independent workflow / role view — retained | Notification, OfficerAvailability, PayrollPeriod, Schedule, ShiftBid |
| OutlookMail | Independent workflow / role view — retained | companyImapMail |
| ParkingRecords | Independent workflow / role view — retained | manageParkingRecords |
| PayrollDates | Independent workflow / role view — retained | PayrollPeriod, maintainRollingPayrollPeriods |
| Personnel | Canonical → PersonnelCenter / account-controls | AccountLock, ActiveOfficer, OfficerStatusOverride, User, forceOfficerStatus, forceUserSignOut |
| PersonnelCenter | Independent workflow / role view — retained | Shared component / client-side UI |
| PostOrders | Independent workflow / role view — retained | GeneralPostOrder, PostOrder, TimeEntry |
| ProfessionalStandards | Independent workflow / role view — retained | professionalStandardsDailyDigest, professionalStandardsDeadlines |
| PublicProfessionalStandards | Independent workflow / role view — retained | professionalStandards |
| QRPatrolScan | Independent workflow / role view — retained | JobDutyRule, QRCheckpoint, QRScanEvent, TimeEntry |
| RankDuties | Canonical → PersonnelCenter / duties | Shared component / client-side UI |
| RankStructure | Canonical → PersonnelCenter / command | getSupervisorWorkspaceRecords |
| RecordViewer | Independent workflow / role view — retained | searchCompanyRecords |
| RecordsAssistant | Independent workflow / role view — retained | manageParkingRecords, searchCompanyRecords |
| Reports | Independent workflow / role view — retained | DispatchCall, UnitStatusLog |
| Schedule | Independent workflow / role view — retained | DutySupervisorAssignment, Schedule, ScheduleWeekStatus, VehicleAssignment, claimOpenShift, getMyScheduleData |
| ShiftHandover | Independent workflow / role view — retained | Schedule, ShiftHandover |
| ShiftReports | Independent workflow / role view — retained | OfficerRoster, ReportTodo, ShiftReport, TimeEntry |
| StudentPortal | Independent workflow / role view — retained | TrainingCompletion, TrainingModule, submitStudentRegistration |
| Summons | Independent workflow / role view — retained | Summons, TimeEntry |
| SupervisorCallOuts | Independent workflow / role view — retained | getCallOutShifts, getSupervisorWorkspaceRecords, recordSupervisorCallOut |
| SupervisorCenter | Independent workflow / role view — retained | SupervisorComplaints, SupervisorUseOfForce, SupervisorWriteUps, SupervisorPerformanceReview, SupervisorInspections |
| SupervisorChat | Independent workflow / role view — retained | ChatMention, SupervisorChatMessage, getSupervisorWorkspaceRecords |
| SupervisorCommandBoard | Independent workflow / role view — retained | escalateCadWelfare, getSupervisorWelfareBoard, getWorkforceSnapshot, requestSupervisorAssist |
| SupervisorComplaints | Independent workflow / role view — retained | Complaint, Notification |
| SupervisorDailyCode | Independent workflow / role view — retained | SupervisorSiteCheck, generateSupervisorCode |
| SupervisorDutyTimeline | Independent workflow / role view — retained | getSupervisorWorkspaceRecords |
| SupervisorFieldOversight | Independent workflow / role view — retained | escalateCadWelfare, getSupervisorWelfareBoard, manageOfficerWelfare |
| SupervisorInspections | Independent workflow / role view — retained | getSupervisorWorkspaceRecords, updateInspectionDraft |
| SupervisorOverview | Independent workflow / role view — retained | getSupervisorScopedTasks, getSupervisorWelfareBoard |
| SupervisorPerformanceReview | Independent workflow / role view — retained | completeSupervisorPerformanceReview, getSupervisorScopedTasks |
| SupervisorShiftHandover | Independent workflow / role view — retained | getSupervisorWorkspaceRecords |
| SupervisorTasks | Independent workflow / role view — retained | getSupervisorScopedTasks, manageParkingRecords |
| SupervisorUseOfForce | Independent workflow / role view — retained | getSupervisorWorkspaceRecords |
| SupervisorWriteUps | Independent workflow / role view — retained | getSupervisorWorkspaceRecords |
| SystemStatus | Independent workflow / role view — retained | SystemOutage, SystemScanRun, publishSystemScan, runSystemAudit |
| TeamChat | Canonical → OfficerChat | Shared component / client-side UI |
| TimeClock | Independent workflow / role view — retained | TimeEntry, calculatePTOForOfficer, checkOfficerClockInEligibility, createVerifiedTimeEntry, enforceOfficerDutyStatus, generateQRPatrolReport, getMyTimeEntries, switchMyDutySite |
| TimeRequests | Independent workflow / role view — retained | PTOAdjustment, TimeOffRequest, getPTORequests |
| TrainerCenter | Independent workflow / role view — retained | ManageStudents, AdminTrainingCompliance, TrainingRecords, AdminTraining, AdminDocuments |
| TrainerOverview | Canonical → TrainerCenter | completeTrainerCertificationReview |
| TrainingComplianceTracker | Canonical → TrainerCenter | Notification, TrainingAssignment, TrainingCompletion, TrainingModule, TrainingRequirement, TrainingSubmission |
| TrainingManageCompanyEmployees | Canonical → TrainerCenter | Shared component / client-side UI |
| TrainingRecords | Canonical → TrainerCenter | TrainingAttendee, TrainingCertificate, TrainingClass, TrainingSchoolSettings, syncCertToOfficer |
| TrespassingNotices | Canonical → VATrespassNotices | ReportTodo, TimeEntry, TrespassingNotice |
| UnitStatus | Operational route — unchanged | Shared component / client-side UI |
| VAContactSheet | Independent workflow / role view — retained | Shared component / client-side UI |
| VACriminalComplaints | Independent workflow / role view — retained | CriminalComplaint, TimeEntry |
| VATrespassNotices | Independent workflow / role view — retained | ReportTodo, TimeEntry, TrespassingNotice |
| VirginiaFieldLawAssistant | Independent workflow / role view — retained | Shared component / client-side UI |
| VisitorPortal | Independent workflow / role view — retained | Shared component / client-side UI |
| WitnessSubpoenaRequest | Independent workflow / role view — retained | WitnessSubpoenaRequest |
