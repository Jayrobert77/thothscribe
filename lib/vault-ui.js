// Pure helpers for the My Vault panel (components/vault-panel.jsx).
// Kept separate from the component so formatting, filtering, and the
// client-side upload guardrails are unit-testable without a browser.
// Guardrails mirror the server exactly by reusing lib/vault.js
// validation — the server re-checks everything regardless.
import { validateUpload, MAX_UPLOAD_BYTES } from './vault.js';

export const VAULT_ACCEPT = '.pdf,.txt,.md,.ics,.mp3,.wav,.m4a,.png,.jpg,.jpeg,.webp,.json,.csv,.docx';
export const VAULT_TYPES_LABEL = 'PDF, text, Markdown, calendar (.ics), audio, images, JSON, CSV, or Word (.docx)';
export { MAX_UPLOAD_BYTES };

// Client pre-check so a seeker hears about a bad file before uploading.
// Returns { ok:true, name } or { ok:false, error } with plain words.
export function checkVaultUpload(file) {
    if (!file || !file.name) return { ok: false, error: 'Choose a file first.' };
    const v = validateUpload(file.name, file.size);
    if (!v.ok) {
        return {
            ok: false,
            error: v.status === 413
                ? `“${file.name}” is ${formatBytes(file.size)} — vault files must be 10 MB or smaller. Nothing was uploaded.`
                : `“${file.name}” is not a type the vault accepts yet. Accepted: ${VAULT_TYPES_LABEL}. Nothing was uploaded.`
        };
    }
    return { ok: true, name: v.name };
}

export function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return 'size unknown';
    if (n < 1024) return `${Math.round(n)} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatVaultDate(value) {
    if (!value) return 'date unknown';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return 'date unknown';
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
        + ', ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

const KIND_ICONS = [
    [/\.(png|jpe?g|webp)$/i, '🖼️'],
    [/\.(mp3|wav|m4a)$/i, '🎵'],
    [/\.pdf$/i, '📕'],
    [/\.ics$/i, '📅'],
    [/\.docx$/i, '📘'],
    [/\.(md|txt)$/i, '📝'],
    [/\.(json|csv)$/i, '🗂️']
];
export function vaultFileIcon(file) {
    const name = String(file?.name || '');
    for (const [re, icon] of KIND_ICONS) if (re.test(name)) return icon;
    return '📄';
}

export function vaultKindLabel(file) {
    if (file?.kind === 'export') return 'Thoth export';
    if (file?.kind === 'upload') return 'Uploaded by you';
    return 'Saved file';
}

// What the panel shows: the seeker's own uploads and exports, newest
// first. Cached voice clips (kind 'voice') are Thoth's internal replay
// cache, not the seeker's files, so they never appear here.
export function visibleVaultFiles(files) {
    if (!Array.isArray(files)) return [];
    return files
        .filter((f) => f && typeof f.key === 'string' && f.kind !== 'voice' && !f.key.includes('/voice/'))
        .slice()
        .sort((a, b) => (Date.parse(b.uploaded) || 0) - (Date.parse(a.uploaded) || 0));
}

export function vaultTotals(files) {
    const visible = visibleVaultFiles(files);
    return {
        count: visible.length,
        bytes: visible.reduce((sum, f) => sum + (Number(f.size) || 0), 0)
    };
}

// Plain-language error for a failed vault request. Never claims success,
// never blames the seeker for a server problem.
export function vaultErrorMessage(status, serverError) {
    if (status === 401) return 'Sign in to use your vault — your files are private to your account.';
    if (status === 503) return 'Your vault is not switched on right now, so nothing was saved or changed. Please try again later.';
    if (status === 413) return serverError || 'That file is too large — vault files must be 10 MB or smaller. Nothing was uploaded.';
    if (status === 415) return serverError || `That file type is not accepted yet. Accepted: ${VAULT_TYPES_LABEL}. Nothing was uploaded.`;
    if (status === 404) return 'That file could not be found in your vault. It may already have been deleted — tap Refresh to see the current list.';
    return serverError || 'Your vault could not be reached just now. Nothing was changed — check your connection and try again.';
}
