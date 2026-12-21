import { analyzeMission, analyzeDocument, missionHealth, missionMarkdown } from '../../../lib/mission.js';
const noStore={headers:{'Cache-Control':'no-store'}};
export async function GET(){return Response.json({ok:true,mission:missionHealth()},noStore);}
export async function POST(request){let b={};try{b=await request.json();}catch{}const text=String(b.text||b.message||'');
 if(text.trim().length<10)return Response.json({ok:false,error:'Paste a little more — an email, note, invoice, idea, or document.'},{status:400,...noStore});
 if(b.action==='document')return Response.json({ok:true,document:analyzeDocument(text)},noStore);
 const result=analyzeMission(text);return Response.json({ok:true,result,markdown:missionMarkdown(result)},noStore);}
