// Expand suffixes only at road-name boundaries; preserve Saint in St Paul,
// route identifiers, exit numbers, and words that merely contain abbreviations.
const suffixes={pl:'Place',rd:'Road',st:'Street',ave:'Avenue',av:'Avenue',blvd:'Boulevard',dr:'Drive',ln:'Lane',ct:'Court',pkwy:'Parkway',cir:'Circle',ter:'Terrace',hwy:'Highway',trl:'Trail',way:'Way',sq:'Square',cres:'Crescent',cv:'Cove',pt:'Point',rte:'Route',expy:'Expressway',fwy:'Freeway',tpke:'Turnpike',aly:'Alley',bnd:'Bend',xing:'Crossing',ctr:'Center',loop:'Loop',jct:'Junction'};
const directions={n:'North',s:'South',e:'East',w:'West',ne:'Northeast',nw:'Northwest',se:'Southeast',sw:'Southwest'};
const boundary='(?=\\s*(?:$|[,;/.()]|\\s+(?:toward|towards|onto|on|then|at|and|for|in|to)\\b))';
const suffixPattern=new RegExp('\\b('+Object.keys(suffixes).join('|')+')\\.?(?=\\s+(?:NE|NW|SE|SW|N|S|E|W)\\b'+boundary+'|'+boundary+')','gi');
const directionPattern=new RegExp('\\b(NE|NW|SE|SW|N|S|E|W)\\.?'+boundary,'gi');
export function formatNavigationSpeech(instruction){
 return String(instruction||'').replace(suffixPattern,(match,key)=>suffixes[key.toLowerCase()])
 .replace(directionPattern,(match,key)=>directions[key.toLowerCase()])
 .replace(/\b(onto|on|towards?|at)\s+(NE|NW|SE|SW|N|S|E|W)\.?\s+(?=[A-Z0-9])/gi,(_,prep,dir)=>prep+' '+directions[dir.toLowerCase()]+' ')
 .replace(/\bI[- ](\d+)(?=\b)/gi,'Interstate $1')
 .replace(/\bUS[- ](\d+)(?=\b)/gi,'U.S. Route $1')
 .replace(/\bVA[- ](\d+)(?=\b)/gi,'Virginia Route $1');
}
