// Keep floating workstations within the physical application viewport,
// independent of the CAD content's zoom and any scroll containers.
export function clampCadWindow(rect,width,height){
 const vw=Math.max(1,width), vh=Math.max(1,height);
 const w=Math.min(vw,Math.max(Math.min(540,vw),rect.width));
 const h=Math.min(vh,Math.max(Math.min(360,vh),rect.height));
 return {width:w,height:h,left:Math.max(0,Math.min(vw-w,rect.left)),top:Math.max(0,Math.min(vh-h,rect.top))};
}
export function initialCadWindow(id,width,height){
 const w=Math.min(width-32,Math.max(1050,Math.round(width*.9)));
 const h=Math.min(height-30,Math.max(670,Math.round(height*.88)));
 return clampCadWindow({width:w,height:h,left:id==='map'?16:width-w-16,top:id==='map'?18:height-h-15},width,height);
}
export function updateCadWindows(windows,id,patch){
 return windows.map(entry=>entry.id===id?{...entry,...patch}:entry);
}
