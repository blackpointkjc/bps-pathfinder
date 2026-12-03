import {navigationManeuver} from '@/lib/navigationManeuver';
import {MapPin} from 'lucide-react';

// Branch arrows show the highway continuing, unlike an intersection turn.
const paths={
 straight:{main:'M12 21V3 M6 9L12 3l6 6'},
 turn:{main:'M6 21V12a4 4 0 0 1 4-4h11 M15 2l6 6-6 6'},
 bear:{main:'M8 21v-6q0-4 4-8l5-5 M10 3l7-1 1 7'},
 sharp:{main:'M6 21V8q0-5 4-5 3 0 5 4l5 9 M13 14l7 2 1-7'},
 exit:{other:'M6 21V2 M2.5 5.5L6 2l3.5 3.5',main:'M6 21v-4q0-3 4-6l11-8 M14 3h7v7'},
 ramp:{other:'M17 21V3',main:'M3 21v-3q0-3 4-6l10-9 M10 3h7v7'},
 merge:{other:'M17 21V12',main:'M5 21v-4q0-3 5-6l4-3q3-2 3-5 M11 9l6-6 5 6'},
 fork:{other:'M12 15L3 5',main:'M12 21v-6l9-12 M14 3h7v7'},
 uturn:{main:'M6 21V8a6 6 0 0 1 12 0v8 M13 11l5 5 5-5'},
 roundabout:{main:'M12 22v-5a7 7 0 1 1 7-7 M15 6l4 4 4-4'}
};
export default function ManeuverIcon({step,className='h-8 w-8'}){
 const {glyph,side}=navigationManeuver(step);
 const label=glyph==='exit'?'Highway exit':glyph==='ramp'?'Entrance ramp':glyph==='arrive'?'Destination':glyph==='roundabout'?'Roundabout':glyph==='uturn'?'U-turn':glyph==='bear'?'Bear':glyph==='fork'?'Keep':glyph==='merge'?'Merge':glyph==='sharp'?'Sharp turn':glyph==='turn'?'Turn':'Continue straight';
 if(glyph==='arrive')return <MapPin className={className} role="img" aria-label={label}/>;
 // A directionless exit/ramp must not invent a right or left instruction.
 const neutral=['exit','ramp','merge','fork'].includes(glyph)&&side==='ahead';
 const p=paths[neutral?'straight':glyph]||paths.straight;
 return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={label+(side!=='ahead'&&glyph!=='roundabout'?' '+side:'')} data-maneuver={glyph}>
  <g transform={side==='left'&&glyph!=='roundabout'?'translate(24 0) scale(-1 1)':undefined}>
   {p.other&&<path d={p.other} opacity=".42"/>}<path d={p.main}/>
  </g>
  {neutral&&<path d="M12 14L4 6 M12 14l8-8" opacity=".42"/>}
 </svg>;
}
