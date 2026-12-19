// /api/outline — signed-in seeker's saved outline sections (KV).
import { sessionEmail } from '../../../lib/account.js';
import { kvBinding } from '../../../lib/kv.js';
import { saveOutlineSection, getOutline } from '../../../lib/outline-store.js';
async function gate(request){
 let env={}; try{const{getCloudflareContext}=await import('@opennextjs/cloudflare');env=getCloudflareContext()?.env||{};}catch{}
 const kv=kvBinding(env); if(!kv) return{error:Response.json({ok:false,error:'Outline store not configured.'},{status:503})};
 const token=(request.headers.get('authorization')||'').replace(/^Bearer\s+/i,'').trim();
 const email=await sessionEmail(kv,token,Date.now());
 if(!email) return{error:Response.json({ok:false,error:'Sign in to use your outline store.'},{status:401})};
 return{kv,email};
}
export async function GET(request){const g=await gate(request);if(g.error)return g.error;const book=new URL(request.url).searchParams.get('book')||'untitled-book';return Response.json({ok:true,book,sections:await getOutline(g.kv,g.email,book)});}
export async function POST(request){const g=await gate(request);if(g.error)return g.error;let b;try{b=await request.json();}catch{return Response.json({ok:false,error:'Invalid JSON.'},{status:400});}
 if(!b?.title||!b?.content) return Response.json({ok:false,error:'title and content required.'},{status:400});
 const rec=await saveOutlineSection(g.kv,g.email,{book:b.book||'untitled-book',title:String(b.title).slice(0,160),content:String(b.content).slice(0,12000)});
 return Response.json({ok:true,section:{book:rec.book,title:rec.title,savedAt:rec.savedAt}});}
