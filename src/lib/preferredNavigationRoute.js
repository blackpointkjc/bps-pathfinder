// Preserve TomTom priority without waiting indefinitely for a failed provider.
// Once returned, the chosen route is stable: no mid-drive provider swaps.
export async function preferTomTomRoute(primary,fallback,graceMs=2500){
 const p=Promise.resolve(primary), f=Promise.resolve(fallback);
 const winner=await Promise.any([p,f]);
 if(winner.provider==='TomTom')return winner;
 let timer;
 try{
  const preferred=await Promise.race([p.catch(()=>null),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),graceMs);})]);
  return preferred?.provider==='TomTom'?preferred:winner;
 }finally{clearTimeout(timer);}
}
