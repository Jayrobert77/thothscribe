// /api/files — Thoth artifact vault (R2), live since 2026-12-18.
// GET list | GET ?key= download | POST multipart upload |
// POST JSON {action:'export',name,content} versioned export |
// DELETE ?key= . Session auth (Bearer) + per-user key prefix.
// Honest 503 if flag/binding ever go missing; 401 signed out.
// UI: components/vault-panel.jsx (📁 My Vault).
import { sessionEmail } from '../../../lib/account.js';
import { vaultStatus, validateUpload, putUpload, putVersionedExport, listFiles, getFile, deleteFile } from '../../../lib/vault.js';

async function ctx() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        return getCloudflareContext()?.env || {};
    } catch { return {}; }
}
async function gate(request) {
    const env = await ctx();
    const status = vaultStatus(env);
    if (!status.ready) return { error: Response.json({ ok:false, error:'Thoth vault is not switched on yet — nothing was saved.', vault:status }, { status:503 }) };
    const auth = request.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const email = env.SIGNUPS ? await sessionEmail(env.SIGNUPS, token, Date.now()) : null;
    if (!email) return { error: Response.json({ ok:false, error:'Sign in to use your vault.' }, { status:401 }) };
    return { env, email, bucket: env.THOTH_VAULT };
}

export async function GET(request) {
    const g = await gate(request); if (g.error) return g.error;
    const url = new URL(request.url); const key = url.searchParams.get('key');
    if (!key) { const r = await listFiles(g.bucket, g.email, { cursor:url.searchParams.get('cursor')||undefined }); return Response.json(r.json,{status:r.status}); }
    const r = await getFile(g.bucket, g.email, key);
    if (!r.object) return Response.json(r.json,{status:r.status});
    return new Response(r.object.body, { headers:{
        'Content-Type': r.file.contentType || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${r.file.name.replace(/"/g,'')}"`,
        'Cache-Control':'private, no-store' }});
}
export async function POST(request) {
    const g = await gate(request); if (g.error) return g.error;
    const type = request.headers.get('content-type') || '';
    if (type.includes('multipart/form-data')) {
        const form = await request.formData(); const file = form.get('file');
        if (!file || typeof file.arrayBuffer !== 'function') return Response.json({ok:false,error:'Attach a file.'},{status:400});
        const check = validateUpload(file.name, file.size);
        if (!check.ok) return Response.json({ok:false,error:check.error},{status:check.status});
        const r = await putUpload(g.bucket, g.email, { name:file.name, body:await file.arrayBuffer(), size:file.size, contentType:file.type });
        return Response.json(r.json,{status:r.status});
    }
    let body; try { body = await request.json(); } catch { return Response.json({ok:false,error:'Invalid JSON.'},{status:400}); }
    if (body?.action === 'export') {
        const r = await putVersionedExport(g.bucket, g.email, body);
        return Response.json(r.json,{status:r.status});
    }
    return Response.json({ok:false,error:'Use multipart upload or {action:"export"}.'},{status:400});
}
export async function DELETE(request) {
    const g = await gate(request); if (g.error) return g.error;
    const key = new URL(request.url).searchParams.get('key');
    const r = await deleteFile(g.bucket, g.email, key);
    return Response.json(r.json,{status:r.status});
}
