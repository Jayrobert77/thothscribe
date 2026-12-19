// Thoth artifact vault (R2) — LIVE since 2026-12-18 (bucket thoth-vault,
// THOTH_VAULT binding, THOTH_R2_ENABLED=1 in wrangler.jsonc). The gate
// below still applies: without flag+binding every call answers an
// honest 503 and nothing is saved. User-facing panel:
// components/vault-panel.jsx (📁 My Vault in the sidebar Tools).
//
// Layout (per-user, email never in key — SHA-256 prefix):
//   users/<hash>/files/<id>/<name>                 uploads
//   users/<hash>/exports/<slug>/<stamp>-<hash>.md  versioned exports
//   users/<hash>/voice/<hash>.mp3                  cached TTS
// Pure core over an R2-like bucket {put,get,head,list,delete} so it is
// unit-testable with a mock; app/api/files adds HTTP + session auth.

export const VAULT_BINDING = 'THOTH_VAULT';
export const VAULT_BUCKET = 'thoth-vault';
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_EXPORT_CHARS = 2_000_000;
const ALLOWED_EXT = new Set(['pdf','txt','md','ics','mp3','wav','m4a','png','jpg','jpeg','webp','json','csv','docx']);
const enc = new TextEncoder();

export function vaultStatus(env = {}) {
    const enabled = env.THOTH_R2_ENABLED === '1' || env.THOTH_R2_ENABLED === 'true';
    const binding = Boolean(env[VAULT_BINDING]);
    return {
        enabled, binding, ready: enabled && binding, bucket: VAULT_BUCKET,
        nextStep: !enabled
            ? 'Vault flag off. To switch on: bucket thoth-vault, THOTH_VAULT r2_buckets binding, THOTH_R2_ENABLED=1, deploy preserving secret_text.'
            : !binding ? 'Enabled flag set but THOTH_VAULT binding missing — add r2_buckets binding and redeploy.'
            : 'Vault ready.'
    };
}

export async function sha256Hex(data) {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    const d = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2,'0')).join('');
}
export async function userPrefix(email) {
    return `users/${(await sha256Hex(String(email).trim().toLowerCase())).slice(0,32)}/`;
}
export function sanitizeName(name) {
    const base = String(name||'file').split(/[\\/]/).pop().replace(/[^\w.\- ]+/g,'').trim().slice(0,120);
    return base || 'file';
}
export function validateUpload(name, size) {
    const clean = sanitizeName(name);
    const ext = clean.includes('.') ? clean.split('.').pop().toLowerCase() : '';
    if (!ALLOWED_EXT.has(ext)) return { ok:false, status:415, error:`That file type (.${ext||'none'}) is not accepted yet.` };
    if (!size || size > MAX_UPLOAD_BYTES) return { ok:false, status:413, error:'Files must be between 1 byte and 10 MB.' };
    return { ok:true, name:clean, ext };
}
const fail=(status,error)=>({status,json:{ok:false,error}});
function meta(obj){
    const m=obj.customMetadata||{};
    return { key:obj.key, name:m.name||obj.key.split('/').pop(), kind:m.kind||'file',
        size:obj.size, etag:obj.etag||null, uploaded:obj.uploaded||m.createdAt||null,
        version:m.version||null, contentType:obj.httpMetadata?.contentType||m.contentType||null };
}

export async function putUpload(bucket,email,{name,body,size,contentType},now=Date.now()){
    const v=validateUpload(name,size); if(!v.ok) return fail(v.status,v.error);
    const prefix=await userPrefix(email);
    const id=(await sha256Hex(`${email}:${v.name}:${now}:${size}`)).slice(0,16);
    const key=`${prefix}files/${id}/${v.name}`;
    await bucket.put(key,body,{httpMetadata:{contentType:contentType||'application/octet-stream'},
        customMetadata:{name:v.name,kind:'upload',createdAt:new Date(now).toISOString()}});
    return {status:201,json:{ok:true,file:{key,name:v.name,kind:'upload',size}}};
}

// Versioned export: every save is a new immutable object; slug groups versions.
export async function putVersionedExport(bucket,email,{name,content,contentType='text/markdown'},now=Date.now()){
    const text=String(content??'');
    if(!text) return fail(400,'Nothing to export yet.');
    if(text.length>MAX_EXPORT_CHARS) return fail(413,'Export is too large (2 MB text limit).');
    const clean=sanitizeName(name||'thoth-export.md');
    const slug=clean.replace(/\.[^.]+$/,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'export';
    const ext=clean.includes('.')?clean.split('.').pop().toLowerCase():'md';
    const stamp=new Date(now).toISOString().replace(/[:.]/g,'-');
    const hash=(await sha256Hex(text)).slice(0,12);
    const key=`${await userPrefix(email)}exports/${slug}/${stamp}-${hash}.${ext}`;
    await bucket.put(key,text,{httpMetadata:{contentType},
        customMetadata:{name:clean,kind:'export',version:stamp,createdAt:new Date(now).toISOString()}});
    return {status:201,json:{ok:true,file:{key,name:clean,kind:'export',version:stamp,size:enc.encode(text).length}}};
}

export async function listFiles(bucket,email,{cursor,limit=100}={}){
    const prefix=await userPrefix(email);
    const res=await bucket.list({prefix,cursor,limit:Math.min(limit,1000)});
    return {status:200,json:{ok:true,files:(res.objects||[]).map(meta),
        truncated:Boolean(res.truncated),cursor:res.cursor||null}};
}

async function ownedKey(email,key){
    if(typeof key!=='string'||key.includes('..')) return false;
    return key.startsWith(await userPrefix(email));
}
export async function getFile(bucket,email,key){
    if(!await ownedKey(email,key)) return fail(404,'File not found.');
    const obj=await bucket.get(key);
    if(!obj) return fail(404,'File not found.');
    return {status:200,object:obj,file:meta({key,...obj})};
}
export async function deleteFile(bucket,email,key){
    if(!await ownedKey(email,key)) return fail(404,'File not found.');
    if(typeof bucket.head==='function' && !await bucket.head(key)) return fail(404,'File not found.');
    await bucket.delete(key);
    return {status:200,json:{ok:true,deleted:key}};
}

// Voice cache hooks: call from /api/voice once vault is on — check cache
// before TTS, store after. Keyed by text+model+speaker so replays are
// instant and never re-billed. Not wired into the voice route yet
// (streaming deploy in flight); wiring is a 6-line change post-approval.
export async function voiceCacheKey(email,{text,model,speaker}){
    return `${await userPrefix(email)}voice/${await sha256Hex(`${model}|${speaker}|${text}`)}.mp3`;
}
export async function getCachedVoice(bucket,email,parts){
    if(!bucket) return null;
    return bucket.get(await voiceCacheKey(email,parts));
}
export async function putCachedVoice(bucket,email,parts,mp3){
    if(!bucket) return null;
    const key=await voiceCacheKey(email,parts);
    await bucket.put(key,mp3,{httpMetadata:{contentType:'audio/mpeg'},
        customMetadata:{name:'voice.mp3',kind:'voice',createdAt:new Date().toISOString()}});
    return key;
}
