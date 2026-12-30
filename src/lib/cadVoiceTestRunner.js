// Transport-injected runner so the live browser test and automated test use
// the same step order, silent-step check, and actual speech completion contract.
export async function runCadVoiceTestScenario(steps,{play,onStep=()=>{},isCancelled=()=>false}){
 let played=0,silent=0;
 for(const step of steps){
  if(isCancelled())return {played,silent,stopped:true};
  if(!step.message){onStep(step,'silent');silent++;continue;}
  onStep(step,'playing');
  let completed=false;
  try{completed=await play(step);}catch{}
  if(isCancelled())return {played,silent,stopped:true};
  onStep(step,completed?'completed':'failed');
  if(!completed)return {played,silent,failed:true,failedStep:step.id};
  played++;
 }
 return {played,silent,passed:true};
}
