'use client';

// 📁 My Vault — the seeker's own files in the R2 vault (lib/vault.js,
// app/api/files/route.js). Backend went live 2026-12-18; this panel is
// the user-facing half: list, upload, download, delete. Every action
// reports only what the server actually confirmed — no fake success.
// Auth: the signed-in seeker session token (Bearer), same as cloud
// memory. Files are scoped server-side to that account.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
    VAULT_ACCEPT, VAULT_TYPES_LABEL, checkVaultUpload, formatBytes,
    formatVaultDate, vaultFileIcon, vaultKindLabel, visibleVaultFiles,
    vaultTotals, vaultErrorMessage
} from '../lib/vault-ui.js';

export function VaultPanel({ account, getToken, onNeedSignIn }) {
    const [files, setFiles] = useState(null); // null = not loaded yet
    const [cursor, setCursor] = useState(null);
    const [loading, setLoading] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [busyKey, setBusyKey] = useState(''); // key being downloaded/deleted
    const [confirmDelete, setConfirmDelete] = useState(null); // file awaiting confirmation
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [blocked, setBlocked] = useState(''); // '' | 'signin' | 'unavailable'
    const fileInputRef = useRef(null);
    const signedIn = Boolean(account && getToken?.());

    const authHeaders = useCallback(() => {
        const token = getToken?.();
        return token ? { authorization: `Bearer ${token}` } : {};
    }, [getToken]);

    const load = useCallback(async (moreCursor = null) => {
        if (!getToken?.()) { setBlocked('signin'); setFiles(null); return; }
        setLoading(true);
        try {
            const url = moreCursor ? `/api/files?cursor=${encodeURIComponent(moreCursor)}` : '/api/files';
            const res = await fetch(url, { headers: authHeaders() });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || data.ok === false) {
                if (res.status === 401) setBlocked('signin');
                else if (res.status === 503) setBlocked('unavailable');
                else setError(vaultErrorMessage(res.status, data.error));
                if (!moreCursor) setFiles(null);
                return;
            }
            setBlocked('');
            setError('');
            setCursor(data.truncated ? data.cursor : null);
            setFiles((prev) => visibleVaultFiles(moreCursor && prev ? [...prev, ...(data.files || [])] : data.files));
        } catch {
            setError(vaultErrorMessage(0));
            if (!moreCursor) setFiles(null);
        } finally {
            setLoading(false);
        }
    }, [authHeaders, getToken]);

    useEffect(() => {
        setNotice(''); setError(''); setConfirmDelete(null);
        if (signedIn) load();
        else { setBlocked('signin'); setFiles(null); }
        // Reload when the signed-in account changes (sign in/out).
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [account?.email]);

    async function uploadChosen(e) {
        const chosen = [...(e.target.files || [])];
        e.target.value = '';
        if (!chosen.length || uploading) return;
        setNotice(''); setError('');
        const ready = [];
        const rejected = [];
        for (const file of chosen) {
            const check = checkVaultUpload(file);
            if (check.ok) ready.push(file);
            else rejected.push(check.error);
        }
        if (rejected.length) setError(rejected.join(' '));
        if (!ready.length) return;
        setUploading(true);
        const saved = [];
        const failed = [];
        for (const file of ready) {
            try {
                const form = new FormData();
                form.append('file', file);
                const res = await fetch('/api/files', { method: 'POST', headers: authHeaders(), body: form });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || data.ok === false) {
                    if (res.status === 401) setBlocked('signin');
                    if (res.status === 503) setBlocked('unavailable');
                    failed.push(`“${file.name}”: ${vaultErrorMessage(res.status, data.error)}`);
                } else {
                    saved.push(data.file?.name || file.name);
                }
            } catch {
                failed.push(`“${file.name}”: ${vaultErrorMessage(0)}`);
            }
        }
        setUploading(false);
        if (saved.length) setNotice(`✅ Saved to your vault: ${saved.join(', ')}.`);
        if (failed.length) setError((prev) => [prev, ...failed].filter(Boolean).join(' '));
        if (saved.length) load();
    }

    async function download(file) {
        if (busyKey) return;
        setBusyKey(file.key); setNotice(''); setError('');
        try {
            const res = await fetch(`/api/files?key=${encodeURIComponent(file.key)}`, { headers: authHeaders() });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                if (res.status === 401) setBlocked('signin');
                if (res.status === 503) setBlocked('unavailable');
                setError(vaultErrorMessage(res.status, data.error));
                return;
            }
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = file.name || 'thoth-file';
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 4000);
            setNotice(`⬇️ Downloading “${file.name}”.`);
        } catch {
            setError(vaultErrorMessage(0));
        } finally {
            setBusyKey('');
        }
    }

    async function deleteConfirmed() {
        const file = confirmDelete;
        if (!file || busyKey) return;
        setBusyKey(file.key); setNotice(''); setError('');
        try {
            const res = await fetch(`/api/files?key=${encodeURIComponent(file.key)}`, {
                method: 'DELETE', headers: authHeaders()
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || data.ok === false) {
                if (res.status === 401) setBlocked('signin');
                if (res.status === 503) setBlocked('unavailable');
                setError(vaultErrorMessage(res.status, data.error));
                return;
            }
            // Only now — after the server confirmed — remove it on screen.
            setFiles((prev) => (prev || []).filter((f) => f.key !== file.key));
            setConfirmDelete(null);
            setNotice(`🗑 Deleted “${file.name}” from your vault.`);
        } catch {
            setError(vaultErrorMessage(0));
        } finally {
            setBusyKey('');
        }
    }

    const totals = vaultTotals(files || []);

    return (
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
            <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col">
                <h1 className="text-center !text-4xl text-amber-50">📁 My Vault</h1>
                <p className="mt-3 text-center text-stone-300">
                    Your own files, kept safe with Thoth — manuscripts, documents, audio, and images
                    you upload, plus exports Thoth saves for you. Only your signed-in account can see them.
                </p>

                {blocked === 'signin' && (
                    <section className="card mt-8 text-center" aria-live="polite">
                        <p className="font-display text-2xl text-amber-50">🔒 Sign in to open your vault</p>
                        <p className="mt-3 text-stone-200">
                            Your files are private to your account, so Thoth needs you signed in first.
                            Creating an account is free — no card.
                        </p>
                        <button type="button" className="btn btn-gold mt-6 min-h-[52px] w-full sm:w-auto" onClick={onNeedSignIn}>
                            Sign in or create my free account
                        </button>
                    </section>
                )}

                {blocked === 'unavailable' && (
                    <section className="card mt-8 text-center" aria-live="polite">
                        <p className="font-display text-2xl text-amber-50">📁 Your vault is resting</p>
                        <p className="mt-3 text-stone-200">
                            The vault is not switched on right now, so no files can be listed, uploaded,
                            or changed. Nothing of yours was touched — please try again later.
                        </p>
                        <button type="button" className="btn btn-ghost mt-6 min-h-[52px] w-full sm:w-auto" disabled={loading} onClick={() => load()}>
                            {loading ? 'Checking…' : '↻ Try again'}
                        </button>
                    </section>
                )}

                {!blocked && (
                    <>
                        <section className="card mt-8" aria-label="Upload a file to your vault">
                            <h2 className="!text-2xl text-amber-50">⬆️ Add a file</h2>
                            <p className="mt-2 text-sm leading-relaxed text-stone-300">
                                Accepted: {VAULT_TYPES_LABEL}. Each file up to <strong className="text-amber-100">10 MB</strong>.
                                You can choose more than one at a time.
                            </p>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept={VAULT_ACCEPT}
                                multiple
                                className="sr-only"
                                aria-label="Choose files to upload to your vault"
                                onChange={uploadChosen}
                            />
                            <button
                                type="button"
                                className="btn btn-gold mt-4 min-h-[56px] w-full text-lg"
                                disabled={uploading}
                                onClick={() => fileInputRef.current?.click()}
                            >
                                {uploading ? 'Saving to your vault…' : '📁 Choose file to upload'}
                            </button>
                        </section>

                        {error && <p className="mt-4 rounded-xl border border-red-300/40 bg-red-300/10 px-4 py-3 text-sm leading-relaxed text-red-100" role="alert">{error}</p>}
                        {notice && <p className="mt-4 rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm leading-relaxed text-amber-100" role="status">{notice}</p>}

                        <div className="mt-8 flex flex-wrap items-center gap-3">
                            <h2 className="!text-2xl text-amber-50">Your files</h2>
                            {files && (
                                <p className="text-sm text-stone-400">
                                    {totals.count} {totals.count === 1 ? 'file' : 'files'} · {formatBytes(totals.bytes)}
                                </p>
                            )}
                            <button type="button" className="btn btn-ghost ml-auto min-h-[48px] !px-4" disabled={loading} onClick={() => load()}>
                                {loading ? 'Loading…' : '↻ Refresh'}
                            </button>
                        </div>

                        {loading && !files && (
                            <p className="mt-6 text-center text-stone-300" role="status">Opening your vault…</p>
                        )}

                        {files && files.length === 0 && !loading && (
                            <section className="card mt-4 text-center" aria-live="polite">
                                <p className="text-4xl" aria-hidden="true">📁</p>
                                <p className="mt-3 font-display text-2xl text-amber-50">Your vault is empty — for now</p>
                                <p className="mt-2 text-stone-300">
                                    Upload your first manuscript, document, or recording above and Thoth
                                    will keep it here, ready on any device you sign in on.
                                </p>
                            </section>
                        )}

                        {files && files.length > 0 && (
                            <ul className="mt-4 flex flex-col gap-3" aria-label="Files in your vault">
                                {files.map((file) => (
                                    <li key={file.key} className="card min-w-0 !p-4 sm:!p-5">
                                        <div className="flex min-w-0 items-start gap-3">
                                            <span className="shrink-0 text-3xl" aria-hidden="true">{vaultFileIcon(file)}</span>
                                            <div className="min-w-0 flex-1">
                                                <p className="break-words font-semibold leading-snug text-stone-50">{file.name}</p>
                                                <p className="mt-1 text-sm leading-relaxed text-stone-400">
                                                    {vaultKindLabel(file)} · {formatBytes(file.size)} · {formatVaultDate(file.uploaded)}
                                                </p>
                                            </div>
                                        </div>
                                        {confirmDelete?.key === file.key ? (
                                            <div className="mt-4 rounded-xl border border-red-300/40 bg-red-300/10 px-4 py-3" role="alertdialog" aria-label={`Delete ${file.name}?`}>
                                                <p className="text-sm leading-relaxed text-red-100">
                                                    Delete <strong>“{file.name}”</strong> from your vault for good?
                                                    This cannot be undone.
                                                </p>
                                                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                                                    <button
                                                        type="button"
                                                        className="btn btn-danger min-h-[52px] flex-1"
                                                        disabled={busyKey === file.key}
                                                        onClick={deleteConfirmed}
                                                    >
                                                        {busyKey === file.key ? 'Deleting…' : `Yes, delete “${file.name}”`}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn btn-ghost min-h-[52px] flex-1"
                                                        disabled={busyKey === file.key}
                                                        onClick={() => setConfirmDelete(null)}
                                                    >
                                                        Keep my file
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                                                <button
                                                    type="button"
                                                    className="btn btn-gold min-h-[52px] flex-1"
                                                    disabled={Boolean(busyKey)}
                                                    aria-label={`Download ${file.name}`}
                                                    onClick={() => download(file)}
                                                >
                                                    {busyKey === file.key ? 'Preparing…' : '⬇️ Download'}
                                                </button>
                                                <button
                                                    type="button"
                                                    className="btn btn-danger min-h-[52px] flex-1"
                                                    disabled={Boolean(busyKey)}
                                                    aria-label={`Delete ${file.name}`}
                                                    onClick={() => { setConfirmDelete(file); setNotice(''); setError(''); }}
                                                >
                                                    🗑 Delete
                                                </button>
                                            </div>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        )}

                        {cursor && (
                            <button type="button" className="btn btn-ghost mt-4 min-h-[52px] w-full" disabled={loading} onClick={() => load(cursor)}>
                                {loading ? 'Loading…' : 'Show more files'}
                            </button>
                        )}

                        <p className="mt-8 text-center text-xs leading-relaxed text-stone-500">
                            🔒 Private to your account. Deleting a file here removes it from your vault permanently.
                        </p>
                    </>
                )}
            </div>
        </div>
    );
}
