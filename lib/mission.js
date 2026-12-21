// Mission Control (Jay, 2026-12-20): universal capture -> action.
// Deterministic, zero brain/quota spend. Paste anything (email, notes,
// invoice, idea, document) and Thoth extracts what matters, assigns
// the right Council agent, and returns next actions + a follow-up
// queue. It never sends, books, pays, or posts — drafts only.
const clean=(v,max=500)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
const uniq=a=>[...new Set(a.filter(Boolean))];
const KINDS=[
 ['money','Keeper','💵',/\b(invoice|bill|pay|payment|price|cost|budget|deposit|rent|loan|debt|quote|estimate|salary|refund|\$)\b/i],
 ['appointment','Keeper','📅',/\b(appointment|meeting|schedule|calendar|book|reschedule|dentist|doctor|call at|zoom|interview)\b/i],
 ['email','Keeper','✉️',/\b(email|reply|inbox|subject:|from:|message|text me|follow up)\b/i],
 ['research','Herald','🔎',/\b(research|compare|best|price of|near me|who won|latest|news|find|search|reviews?)\b/i],
 ['creation','Inventor','🎬',/\b(photo|image|video|reel|poster|logo|thumbnail|render|clip|song|music)\b/i],
 ['writing','Scribe','✍️',/\b(chapter|book|story|script|lyrics|poem|essay|manuscript|rewrite|draft)\b/i],
 ['code','Alchemist','⚗️',/\b(code|bug|app|website|api|deploy|error|function|database|login)\b/i],
 ['math','Geometer','📐',/\b(calculate|percent|geometry|angle|equation|interest|tip|convert)\b/i],
 ['truth','Judge','⚖️',/\b(true|fact|verify|claim|scam|legit|proof|source)\b/i],
 ['business','Keeper','💼',/\b(client|customer|sales|marketing|offer|lead|church|business|launch)\b/i],
];
export function classifyMission(text=''){const t=String(text);let best={kind:'everyday',agent:'Thoth Prime',icon:'𓂀',score:0};for(const[kind,agent,icon,re]of KINDS){const score=(t.match(new RegExp(re.source,'gi'))||[]).length;if(score>best.score)best={kind,agent,icon,score};}return best;}
function sentences(text){return String(text).replace(/\r/g,'').split(/(?<=[.!?])\s+|\n+/).map(s=>clean(s,300)).filter(s=>s.length>12);}
export function extractEntities(text=''){const t=String(text);return{
 emails:uniq(t.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)||[]).slice(0,10),
 phones:uniq(t.match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/g)||[]).slice(0,10),
 urls:uniq(t.match(/https?:\/\/[^\s)]+/gi)||[]).slice(0,10),
 money:uniq(t.match(/\$\s?\d[\d,]*(?:\.\d{2})?/g)||[]).slice(0,12),
 dates:uniq(t.match(/\b(?:today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b[^.\n]{0,24}/gi)||[]).map(x=>clean(x,60)).slice(0,12),
 times:uniq(t.match(/\b\d{1,2}(?::\d{2})?\s?(?:am|pm)\b/gi)||[]).slice(0,12),
};}
export function extractTasks(text=''){const verbs=/^(please\s+)?(call|email|reply|send|pay|book|schedule|confirm|review|approve|prepare|bring|buy|finish|write|create|check|follow up|remind|submit|sign|deliver|post|upload|fix|ask|tell|meet|pick up|drop off)\b/i;
 const lines=String(text).split(/\n|(?<=[.!?])\s+/).map(s=>clean(s.replace(/^[-*•☐\d.)\s]+/,''),220)).filter(Boolean);
 return uniq(lines.filter(s=>verbs.test(s)||/\b(need to|must|deadline|due|urgent|please)\b/i.test(s))).slice(0,15);}
export function analyzeMission(input=''){const text=String(input||'').slice(0,20000);const cls=classifyMission(text);const e=extractEntities(text);const tasks=extractTasks(text);const sents=sentences(text);
 const urgent=/\b(urgent|asap|today|tonight|deadline|due|overdue|immediately|final notice)\b/i.test(text);
 const score=Math.min(100,(urgent?35:0)+Math.min(25,tasks.length*5)+Math.min(20,e.dates.length*5)+Math.min(20,e.money.length*7));
 const summary=sents.slice(0,3).join(' ')||clean(text,300);
 const questions=uniq(sents.filter(s=>s.includes('?'))).slice(0,8);
 const nextActions=[];
 if(tasks.length)nextActions.push(`Do first: ${tasks[0]}`);
 if(e.emails.length)nextActions.push(`Reply to ${e.emails[0]} with the draft below`);
 if(e.phones.length)nextActions.push(`Call/text ${e.phones[0]} — prepare the opening line first`);
 if(e.dates.length||e.times.length)nextActions.push(`Put ${[e.dates[0],e.times[0]].filter(Boolean).join(' ')} on the calendar with a reminder`);
 if(e.money.length)nextActions.push(`Confirm the amount ${e.money[0]} and due date before paying anything`);
 if(!nextActions.length)nextActions.push(`Ask ${cls.agent} for the smallest next step and a checklist`);
 const draftReply=e.emails.length||cls.kind==='email'?`Hi, thank you for sending this. I reviewed it and my next step is: ${tasks[0]||'confirm the details and timing'}. I will follow up by ${e.dates[0]||'tomorrow'} with an update. — Jay`:'';
 return{ok:text.trim().length>=10,kind:cls.kind,agent:cls.agent,icon:cls.icon,urgency:score>=60?'high':score>=30?'medium':'low',urgencyScore:score,summary,entities:e,tasks,questions,nextActions:uniq(nextActions).slice(0,8),draftReply,followUps:uniq([...tasks.slice(0,5),...questions.slice(0,3)]),confidence:Math.min(95,45+cls.score*10+tasks.length*3),note:'Deterministic Mission Control — no brain quota spent. Drafts only; nothing sent, booked, paid, or posted.'};}
export function analyzeDocument(input=''){const text=String(input||'').slice(0,50000);const words=text.trim()?text.trim().split(/\s+/).length:0;const lines=text.split(/\n/).filter(x=>x.trim());const headings=lines.filter(x=>/^#{1,6}\s|^[A-Z][A-Z ]{5,}$/.test(x.trim())).map(x=>clean(x.replace(/^#+\s/,''),120)).slice(0,20);
 const freq={};for(const w of text.toLowerCase().match(/[a-z][a-z-]{3,}/g)||[]){if(!'this,that,with,from,have,will,your,they,them,then,than,into,about,there,their,what,when,where,which,while,been,were,also,more,most,other,some,such,only,over,after,before'.includes(w))freq[w]=(freq[w]||0)+1;}
 const keywords=Object.entries(freq).sort((a,b)=>b[1]-a[1]).slice(0,12).map(([word,count])=>({word,count}));
 const csvRows=lines.filter(x=>x.includes(',')).length;const m=analyzeMission(text);
 return{ok:words>0,words,lines:lines.length,readingMinutes:Math.max(1,Math.round(words/200)),headings,keywords,csvRows,summary:m.summary,tasks:m.tasks,entities:m.entities,agent:m.agent,kind:m.kind};}
export function missionMarkdown(r){if(!r?.ok)return'';return`# ${r.icon} Mission — ${r.kind}\n\n**Agent:** ${r.agent} · **Urgency:** ${r.urgency} (${r.urgencyScore}/100) · **Confidence:** ${r.confidence}%\n\n## Summary\n${r.summary}\n\n## Next actions\n${r.nextActions.map(x=>`- [ ] ${x}`).join('\n')}\n\n## Tasks found\n${(r.tasks.length?r.tasks:['None explicit']).map(x=>`- ${x}`).join('\n')}\n\n## Key details\n- Money: ${r.entities.money.join(', ')||'—'}\n- Dates: ${r.entities.dates.join('; ')||'—'}\n- Contacts: ${[...r.entities.emails,...r.entities.phones].join(', ')||'—'}\n${r.draftReply?`\n## Draft reply\n${r.draftReply}\n`:''}`;}
export function missionHealth(){return{enabled:true,endpoint:'/api/mission',cost:'zero brain quota (deterministic)',features:['universal capture','agent assignment','task/date/money/contact extraction','urgency score','draft reply','document intelligence','follow-up queue (browser)','markdown export'],honestLimit:'Extraction is rule-based, not a brain; review before acting. Nothing is sent/booked/paid automatically.'};}
