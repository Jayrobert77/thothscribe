'use client';
import {useEffect,useState} from 'react';
import {analyzeMission,analyzeDocument,missionMarkdown} from '../lib/mission.js';
const SAMPLE=`From: Pastor Reed <reed@church.example>\nSubject: Sunday sermon clips\nJay, we loved the sample. Please send the $349 starter details today. We need 5 clips by Friday and an invite reel for Sunday at 10:00 AM. Can you call 510-555-1212 to confirm the $175 deposit?`;
const KEY='thoth-mission-queue-v1';
function download(name,text){const u=URL.createObjectURL(new Blob([text],{type:'text/markdown'}));const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),3000);}
export function MissionControl(){const[text,setText]=useState('');const[result,setResult]=useState(null);const[doc,setDoc]=useState(null);const[queue,setQueue]=useState([]);const[copied,setCopied]=useState('');
 useEffect(()=>{try{setQueue(JSON.parse(localStorage.getItem(KEY)||'[]'));}catch{}},[]);
 const save=q=>{setQueue(q);try{localStorage.setItem(KEY,JSON.stringify(q));}catch{}};
 const run=()=>{const r=analyzeMission(text);setResult(r);setDoc(analyzeDocument(text));};
 const addQueue=()=>{if(!result)return;const items=result.nextActions.map((x,i)=>({id:Date.now()+'-'+i,text:x,done:false,agent:result.agent}));save([...items,...queue].slice(0,50));};
 const copy=async(t)=>{try{await navigator.clipboard.writeText(t);setCopied('Copied');}catch{}};
 return <section className="rounded-3xl border border-amber-300/30 bg-black p-5 text-stone-100 shadow-2xl">
  <p className="text-xs uppercase tracking-[0.3em] text-amber-200">🚀 Mission Control</p>
  <h1 className="mt-2 text-3xl text-amber-50">Paste anything. Thoth turns it into action.</h1>
  <p className="mt-2 text-stone-300">Email, invoice, notes, idea, or document → right agent, urgency, tasks, dates, money, contacts, draft reply, follow-up queue. <strong className="text-teal-200">Zero brain quota spent.</strong> Drafts only — nothing sent, booked, or paid.</p>
  <textarea className="field mt-4 min-h-40 w-full" value={text} onChange={e=>setText(e.target.value)} placeholder="Paste it here…" aria-label="Mission input"/>
  <div className="mt-3 flex flex-wrap gap-2"><button className="btn btn-gold" onClick={run} disabled={text.trim().length<10}>⚡ Analyze mission</button><button className="btn btn-ghost" onClick={()=>setText(SAMPLE)}>Try sample church lead</button>{result&&<><button className="btn btn-ghost" onClick={addQueue}>＋ Add to follow-up queue</button><button className="btn btn-ghost" onClick={()=>download('thoth-mission.md',missionMarkdown(result))}>⬇ Export plan</button></>}{copied&&<span className="self-center text-teal-200">{copied}</span>}</div>
  {result&&<div className="mt-5 grid gap-4 md:grid-cols-2">
   <article className="rounded-2xl border border-white/10 bg-white/5 p-4"><h2 className="text-xl text-amber-100">{result.icon} {result.agent} owns this</h2><p className="mt-1 text-sm text-stone-300">{result.kind} · urgency <b className={result.urgency==='high'?'text-red-300':'text-amber-200'}>{result.urgency} {result.urgencyScore}/100</b> · confidence {result.confidence}%</p><p className="mt-3">{result.summary}</p><h3 className="mt-4 text-amber-100">Next actions</h3><ul className="mt-1 space-y-1">{result.nextActions.map((x,i)=><li key={i}>☐ {x}</li>)}</ul></article>
   <article className="rounded-2xl border border-white/10 bg-white/5 p-4"><h2 className="text-xl text-amber-100">Key details found</h2><ul className="mt-2 space-y-1 text-stone-200"><li>💵 {result.entities.money.join(', ')||'No money found'}</li><li>📅 {[...result.entities.dates,...result.entities.times].join(' · ')||'No date/time found'}</li><li>✉️ {[...result.entities.emails,...result.entities.phones].join(', ')||'No contact found'}</li><li>📄 {doc?.words||0} words · {doc?.readingMinutes||1} min read · keywords: {doc?.keywords.slice(0,5).map(k=>k.word).join(', ')}</li></ul>
   {result.draftReply&&<><h3 className="mt-4 text-amber-100">Draft reply</h3><p className="mt-1 rounded-xl bg-black/50 p-3 text-sm">{result.draftReply}</p><button className="btn btn-ghost mt-2" onClick={()=>copy(result.draftReply)}>Copy draft</button></>}</article>
  </div>}
  <div className="mt-6 rounded-2xl border border-teal-300/20 bg-teal-300/[0.04] p-4"><h2 className="text-lg text-teal-100">🔁 Follow-up queue ({queue.filter(x=>!x.done).length} open)</h2>{queue.length===0?<p className="text-sm text-stone-400">Analyze a mission and add its actions here. Saved in this browser.</p>:<ul className="mt-2 space-y-2">{queue.map(x=><li key={x.id} className="flex gap-2"><input type="checkbox" checked={x.done} onChange={()=>save(queue.map(y=>y.id===x.id?{...y,done:!y.done}:y))}/><span className={x.done?'line-through text-stone-500':''}><b className="text-amber-100">{x.agent}:</b> {x.text}</span></li>)}</ul>}</div>
 </section>;}
