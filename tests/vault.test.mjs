import test from 'node:test'; import assert from 'node:assert/strict';
import { vaultStatus, putUpload, putVersionedExport, listFiles, getFile, deleteFile, getCachedVoice, putCachedVoice, validateUpload } from '../lib/vault.js';

function mockR2(){ const m=new Map(); return { m,
  async put(k,body,o={}){ const bytes=typeof body==='string'?new TextEncoder().encode(body):new Uint8Array(body);
    m.set(k,{key:k,body:bytes,size:bytes.length,etag:'e1',uploaded:new Date().toISOString(),httpMetadata:o.httpMetadata,customMetadata:o.customMetadata}); },
  async get(k){ const o=m.get(k); return o?{...o,async text(){return new TextDecoder().decode(o.body)}}:null; },
  async list({prefix}){ return {objects:[...m.values()].filter(o=>o.key.startsWith(prefix)),truncated:false}; },
  async delete(k){ m.delete(k); } }; }

test('gated off by default, ready only flag+binding',()=>{
  assert.equal(vaultStatus({}).ready,false);
  assert.match(vaultStatus({}).nextStep,/card/);
  assert.equal(vaultStatus({THOTH_R2_ENABLED:'1'}).ready,false);
  assert.equal(vaultStatus({THOTH_R2_ENABLED:'1',THOTH_VAULT:{}}).ready,true);
});
test('upload/list/read/delete per user, isolation',async()=>{
  const b=mockR2();
  const r=await putUpload(b,'Jay@Example.com',{name:'notes.pdf',body:new Uint8Array([1,2,3]).buffer,size:3,contentType:'application/pdf'},1000);
  assert.equal(r.status,201); assert.ok(!r.json.file.key.includes('jay'));
  assert.equal((await listFiles(b,'jay@example.com')).json.files.length,1);
  assert.equal((await listFiles(b,'other@example.com')).json.files.length,0);
  assert.equal((await getFile(b,'other@example.com',r.json.file.key)).status,404);
  assert.equal((await getFile(b,'jay@example.com',r.json.file.key)).status,200);
  assert.equal((await deleteFile(b,'jay@example.com',r.json.file.key)).status,200);
  assert.equal((await listFiles(b,'jay@example.com')).json.files.length,0);
});
test('rejects bad type and oversize',()=>{
  assert.equal(validateUpload('x.exe',10).ok,false);
  assert.equal(validateUpload('x.pdf',11*1024*1024).ok,false);
  assert.equal(validateUpload('../../x.md',10).name,'x.md');
});
test('versioned exports keep both versions',async()=>{
  const b=mockR2();
  const a=await putVersionedExport(b,'a@b.co',{name:'My Book.md',content:'# v1'},1000);
  const c=await putVersionedExport(b,'a@b.co',{name:'My Book.md',content:'# v2 longer'},2000);
  assert.notEqual(a.json.file.key,c.json.file.key);
  const files=(await listFiles(b,'a@b.co')).json.files;
  assert.equal(files.filter(f=>f.kind==='export').length,2);
});
test('voice cache roundtrip',async()=>{
  const b=mockR2(); const parts={text:'Welcome home',model:'aura-1',speaker:'zeus'};
  assert.equal(await getCachedVoice(b,'a@b.co',parts),null);
  await putCachedVoice(b,'a@b.co',parts,new Uint8Array([9]).buffer);
  assert.ok(await getCachedVoice(b,'a@b.co',parts));
  assert.equal(await getCachedVoice(b,'a@b.co',{...parts,text:'other'}),null);
});
