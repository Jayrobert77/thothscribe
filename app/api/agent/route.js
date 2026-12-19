// /api/agent — SSE status wrapper over the existing tool-loop agent
// (/api/generate mode=tool_agent). Streams status, then final result
// with tool trace. Auth header is forwarded; no new powers.
export async function POST(request){
 let body; try{body=await request.json();}catch{return Response.json({error:'Invalid JSON.'},{status:400});}
 const message=String(body?.message||body?.prompt||'').slice(0,4000);
 if(!message) return Response.json({error:'message or prompt required.'},{status:400});
 const enc=new TextEncoder();
 const stream=new ReadableStream({async start(c){
  const send=(o)=>c.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`));
  send({type:'status',status:'working',message:'Thoth is working…'});
  try{
   const origin=new URL(request.url).origin;
   const res=await fetch(`${origin}/api/generate`,{method:'POST',headers:{'content-type':'application/json',authorization:request.headers.get('authorization')||''},body:JSON.stringify({...body,message,mode:'tool_agent'})});
   const data=await res.json().catch(()=>({error:'Agent failed.'}));
   for(const t of data.toolTrace||[]) send({type:'tool',...t});
   send({type:'final',status:res.ok?'done':'failed',...data});
  }catch(e){send({type:'final',status:'failed',error:String(e?.message||e).slice(0,300)});}
  c.close();
 }});
 return new Response(stream,{headers:{'Content-Type':'text/event-stream','Cache-Control':'no-store'}});
}
