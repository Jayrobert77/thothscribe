// Deterministic tools: exact answers without spending Neurons.
// Calculator (safe parser, no eval), unit conversion, date math,
// percentages, tip/split, compound interest.
const fmt=(n)=>{ if(!isFinite(n))return String(n); const r=Math.round(n*1e6)/1e6; return r.toLocaleString('en-US',{maximumFractionDigits:6}); };

function tokenize(s){const t=[];let i=0;while(i<s.length){const c=s[i];if(/\s/.test(c)){i++;continue}if(/[\d.]/.test(c)){let j=i;while(j<s.length&&/[\d.]/.test(s[j]))j++;t.push(parseFloat(s.slice(i,j)));i=j;continue}if('+-*/^()%'.includes(c)){t.push(c);i++;continue}return null}return t}
export function calc(expr){
 const t=tokenize(expr); if(!t||!t.length)return null; let p=0;
 const peek=()=>t[p];
 function parseExpr(){let v=parseTerm();while(peek()==='+'||peek()==='-'){const op=t[p++];const r=parseTerm();v=op==='+'?v+r:v-r}return v}
 function parseTerm(){let v=parseFactor();while(peek()==='*'||peek()==='/'||peek()==='%'){const op=t[p++];const r=parseFactor();v=op==='*'?v*r:op==='/'?v/r:v%r}return v}
 function parseFactor(){let v=parseAtom();if(peek()==='^'){p++;v=Math.pow(v,parseFactor())}return v}
 function parseAtom(){const x=t[p++];if(typeof x==='number')return x;if(x==='-')return -parseAtom();if(x==='+')return parseAtom();if(x==='('){const v=parseExpr();if(t[p++]!==')')throw 0;return v}throw 0}
 try{const v=parseExpr();return p===t.length&&isFinite(v)?v:null}catch{return null}
}

const UNITS={mile:['km',1.609344,'miles','kilometers'],miles:['km',1.609344,'miles','kilometers'],km:['miles',0.621371,'kilometers','miles'],kilometer:['miles',0.621371,'kilometers','miles'],kilometers:['miles',0.621371,'kilometers','miles'],kg:['lb',2.20462,'kilograms','pounds'],lb:['kg',0.453592,'pounds','kilograms'],lbs:['kg',0.453592,'pounds','kilograms'],meter:['feet',3.28084,'meters','feet'],meters:['feet',3.28084,'meters','feet'],feet:['meters',0.3048,'feet','meters'],foot:['meters',0.3048,'feet','meters'],inch:['cm',2.54,'inches','centimeters'],inches:['cm',2.54,'inches','centimeters'],cm:['inches',0.393701,'centimeters','inches'],liter:['gallons',0.264172,'liters','gallons'],liters:['gallons',0.264172,'liters','gallons'],gallon:['liters',3.78541,'gallons','liters'],gallons:['liters',3.78541,'gallons','liters'],acre:['hectares',0.404686,'acres','hectares'],acres:['hectares',0.404686,'acres','hectares']};

export function runTool(message){
 const m=(message||'').trim(); const low=m.toLowerCase();
 let x;
 // temperature
 if(x=low.match(/(-?[\d.]+)\s*(?:°\s*)?(fahrenheit|f\b|celsius|c\b)\s+(?:to|in)\s+(fahrenheit|f\b|celsius|c\b)/)){
   const v=parseFloat(x[1]); const from=x[2][0],to=x[3][0]; if(from!==to){const r=from==='f'?(v-32)*5/9:v*9/5+32;return{text:`${fmt(v)}°${from.toUpperCase()} = ${fmt(Math.round(r*100)/100)}°${to.toUpperCase()}.`,tool:'convert'};}
 }
 // unit conversion
 if(x=low.match(/(?:convert\s+)?(-?[\d.]+)\s*([a-z]+)\s+(?:to|in)\s+([a-z]+)/)){
   const u=UNITS[x[2]]; if(u&&(u[0]===x[3]||u[3]===x[3])){const v=parseFloat(x[1]);return{text:`${fmt(v)} ${u[2]} = ${fmt(Math.round(v*u[1]*1e5)/1e5)} ${u[3]}.`,tool:'convert'};}
 }
 // percent of
 if(x=low.match(/([\d.]+)\s*%\s*of\s*([\d,.]+)/)){const r=parseFloat(x[1])/100*parseFloat(x[2].replace(/,/g,''));return{text:`${x[1]}% of ${x[2]} is ${fmt(r)}.`,tool:'calculator'};}
 // tip / split
 if(x=low.match(/tip\s+(?:on\s+)?\$?([\d.]+)(?:\s+at\s+([\d.]+)\s*%)?(?:\s+split\s+(?:by\s+)?(\d+))?/)){
   const bill=parseFloat(x[1]),pct=parseFloat(x[2]||'20'),tip=bill*pct/100,total=bill+tip;let s=`${pct}% tip on $${fmt(bill)} is $${fmt(Math.round(tip*100)/100)}; total $${fmt(Math.round(total*100)/100)}.`;if(x[3])s+=` Split ${x[3]} ways: $${fmt(Math.round(total/parseInt(x[3])*100)/100)} each.`;return{text:s,tool:'calculator'};
 }
 // compound interest
 if(x=low.match(/\$?([\d,.]+).*?([\d.]+)\s*%.*?(?:for\s+)?(\d+)\s*years?/)){
   const p=parseFloat(x[1].replace(/,/g,'')),r=parseFloat(x[2])/100,y=parseInt(x[3]);const a=p*Math.pow(1+r,y);return{text:`$${fmt(p)} at ${x[2]}% for ${y} years grows to $${fmt(Math.round(a*100)/100)} (interest $${fmt(Math.round((a-p)*100)/100)}), compounded yearly.`,tool:'calculator'};
 }
 // date diff
 if(x=low.match(/days?\s+between\s+(\d{4}-\d{2}-\d{2})\s+and\s+(\d{4}-\d{2}-\d{2})/)){
   const d=Math.round((new Date(x[2]+'T00:00:00Z')-new Date(x[1]+'T00:00:00Z'))/864e5);return{text:`${Math.abs(d)} days between ${x[1]} and ${x[2]}.`,tool:'date'};
 }
 // date add
 if(x=low.match(/(\d+)\s+days?\s+(?:after|from)\s+(\d{4}-\d{2}-\d{2})/)){
   const d=new Date(x[2]+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+parseInt(x[1]));return{text:`${x[1]} days after ${x[2]} is ${d.toISOString().slice(0,10)}.`,tool:'date'};
 }
 // what day / today
 if(/\b(what('s| is) (the )?(date|day)|today'?s date)\b/.test(low)){
   const now=new Date();return{text:`Today is ${now.toUTCString().slice(0,16)} (UTC).`,tool:'date'};
 }
 // pure arithmetic: "calculate X" or bare expression
 const expr=m.replace(/^(calculate|compute|what is|what's|solve)\s+/i,'').replace(/\?+$/,'').trim();
 if(/^[-+*/^()%.\d\s]+$/.test(expr)&&/\d/.test(expr)&&/[+\-*/^%]/.test(expr)){
   const v=calc(expr); if(v!==null)return{text:`${expr} = ${fmt(v)}.`,tool:'calculator'};
 }
 return null;
}
