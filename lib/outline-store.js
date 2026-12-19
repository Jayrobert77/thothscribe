import { sha256Hex } from './vault.js';
import { slugify } from './outline-agent.js';
// Outline sections in KV (OUTLINE alias / SIGNUPS namespace), keyed by
// hashed email so addresses never appear in keys. Also mirrored to R2
// vault by the tool executor when signed in.
export async function outlineKey(email, book, title){
 const h=(await sha256Hex(String(email).trim().toLowerCase())).slice(0,32);
 return `outline:${h}:${slugify(book)}:${slugify(title)}`;
}
export async function saveOutlineSection(kv,email,{book,title,content}){
 const key=await outlineKey(email,book,title);
 const record={book,title,content:String(content).slice(0,12000),savedAt:new Date().toISOString()};
 await kv.put(key,JSON.stringify(record));
 return {key,...record};
}
export async function getOutline(kv,email,book){
 const h=(await sha256Hex(String(email).trim().toLowerCase())).slice(0,32);
 const prefix=`outline:${h}:${slugify(book)}:`;
 const listed=await kv.list({prefix,limit:100});
 const sections=[];
 for(const k of listed.keys||[]){const raw=await kv.get(k.name);if(raw){try{sections.push(JSON.parse(raw));}catch{}}}
 sections.sort((a,b)=>String(a.savedAt).localeCompare(String(b.savedAt)));
 return sections;
}
