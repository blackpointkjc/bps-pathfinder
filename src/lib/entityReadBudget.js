// Advisory estimate of entity-list work, including server-side fanout. The
// provider is authoritative; the browser does not control its 140/minute cap.
// Keep room for live calls, GPS, authentication and explicit officer actions.
export const ENTITY_BUDGET_WINDOW_MS=60_000;
export const ENTITY_BUDGET_LIMITS={background:85,foreground:105,operational:125};
const weights={
 getActiveDispatchCalls:6,getOnDutyUnits:7,getMyDispatchQueue:9,sharedCadTimeline:5,
 getWelcomeBriefingData:12,getAppDirectory:4,getSupervisorWelfareBoard:7,
 getWorkforceSnapshot:10,getCompanyAnalyticsData:25,getCompanyAnalyticsSegment:20,
 getCompanyPerformanceData:20,getAccountingData:12,getDispatchCallLinkFeed:12,
 getIncidentReportHistory:10,logLocation:6,ingestGractivecalls:12,
};
export function entityListCost(meta={}){
 if(meta.kind==='entity')return ['list','filter'].includes(meta.method)?1:0;
 if(meta.kind!=='function')return 0;
 if(meta.name==='getCallHistoryFeed')return meta.action==='recent_property_incidents'?16:meta.action==='call_details'?10:30;
 if(meta.name==='cad-voice-broadcast')return meta.action==='list'?3:2;
 if(meta.name==='portalSession'||meta.name==='portalRegistration')return 2;
 return weights[meta.name]??3;
}
export function liveBudgetEntries(entries,now=Date.now()){
 return (Array.isArray(entries)?entries:[]).filter(row=>Array.isArray(row)&&Number.isFinite(row[0])&&Number.isFinite(row[1])&&row[1]>0&&row[0]<=now&&now-row[0]<ENTITY_BUDGET_WINDOW_MS).sort((a,b)=>a[0]-b[0]);
}
export function budgetUsed(entries,now=Date.now()){
 return liveBudgetEntries(entries,now).reduce((sum,row)=>sum+row[1],0);
}
export function entityBudgetWait(entries,cost,tier='foreground',now=Date.now()){
 if(!cost)return 0;
 const live=liveBudgetEntries(entries,now);
 const limit=ENTITY_BUDGET_LIMITS[tier]??ENTITY_BUDGET_LIMITS.foreground;
 let excess=budgetUsed(live,now)+cost-limit;
 if(excess<=0)return 0;
 for(const [at,units] of live){
   excess-=units;
   if(excess<=0)return Math.max(0,at+ENTITY_BUDGET_WINDOW_MS-now+50);
 }
 return 0;
}
