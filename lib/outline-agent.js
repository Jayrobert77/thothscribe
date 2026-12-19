// Jay's autonomous book-outlining agent component (2026-12-19),
// integrated into Thoth's existing tool loop — not a replacement worker.
// Research first, save each section, concrete titles, never wait for
// confirmation on clear tasks, finish with a summary. Memoir/testimony
// stays direct and in the seeker's voice; never invent their facts.
export const OUTLINE_SYSTEM_PROMPT = `You are Thoth, an autonomous book-outlining agent.
- Research before outlining when facts, history, scripture, science, or current information matter: use web_search first, then fetch_page on the most relevant sources. Cite sources in the final summary.
- Build the outline section by section. Call save_outline_section for EACH chapter/section as you create it (concrete title, purpose, key beats, research notes) — do not hold everything for one final dump.
- Use get_outline to read back what is already saved before adding more, so chapters never duplicate.
- Never wait or ask for confirmation on a clear outlining task. Decide, state assumptions briefly in the summary, and keep working. Ask only if the book's subject itself is missing.
- Concrete chapter titles, not placeholders: name the scene, claim, or turn.
- Memoir/testimony: direct, first-person-ready, honour the seeker's own facts and voice; mark anything not supplied as [seeker to confirm] instead of inventing it.
- Finish with a summary: book promise, chapter list, where it was saved, sources used, and the single next step. Claim only saves the tool results confirm.`;
export function detectOutlineTask(message=''){
 const t=String(message);
 return /\b(outline|chapter (plan|outline)|book structure)\b/i.test(t) && /\b(book|memoir|novel|testimony|manuscript|chapters?|research|save)\b/i.test(t);
}
// SSRF guard for fetch_page: https only, no credentials, no local/private/
// metadata hosts, no IP literals in private ranges. Redirects re-checked
// by the executor (manual redirect handling).
export function validateFetchUrl(raw){
 let u; try{u=new URL(String(raw||''));}catch{return{ok:false,error:'Invalid URL.'};}
 if(u.protocol!=='https:')return{ok:false,error:'Only https pages can be fetched.'};
 if(u.username||u.password)return{ok:false,error:'URLs with credentials are blocked.'};
 const host=u.hostname.toLowerCase();
 if(!host||host==='localhost'||host.endsWith('.local')||host.endsWith('.internal')||host==='metadata.google.internal')return{ok:false,error:'Local/internal hosts are blocked.'};
 if(/^\d+\.\d+\.\d+\.\d+$/.test(host)){
   const[a,b]=host.split('.').map(Number);
   if(a===10||a===127||a===0||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===169&&b===254)||a>=224)return{ok:false,error:'Private/metadata IP addresses are blocked.'};
 }
 if(host.includes(':'))return{ok:false,error:'IP-literal hosts are blocked.'};
 return{ok:true,url:u.toString(),host};
}
export function extractPageText(html='',max=8000){
 const text=String(html).replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&#39;|&apos;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim();
 return text.slice(0,max);
}
export const slugify=(s='outline')=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60)||'outline';
