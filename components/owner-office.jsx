'use client';

import { useEffect, useState } from 'react';
import { AGENT_COUNCIL } from '../lib/agent-council.js';
import { MIDDLE_OFFICE_IDS } from '../lib/working-avatar.js';
import { WorkingAvatar } from './working-avatar.jsx';

// Back office (Jay, 2026-12-19): where the owner receives the data —
// signups/leads, accounts, cloud usage, vault files, brain health,
// revenue readiness. Owner-only: the server (/api/owner) requires a
// signed-in session + the THOTH_OWNER_KEY secret; this panel only
// collects the key (kept in sessionStorage for this tab, never sent
// anywhere except that one header) and renders what the gate returns.
const KEY_STORAGE = 'thoth-owner-key-v1';

const fmtDate = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};
const fmtBytes = (n) => {
    if (!n) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
};

function Stat({ label, value, sub }) {
    return (
        <div className="card !p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-200/80">{label}</p>
            <p className="mt-1 font-display text-4xl leading-none text-amber-50">{value}</p>
            {sub && <p className="mt-1.5 text-xs leading-snug text-stone-400">{sub}</p>}
        </div>
    );
}

export function OwnerOffice({ account, getToken, onNeedSignIn, ownerAccess, onOwnerKeyVerified }) {
    const [ownerKey, setOwnerKey] = useState('');
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        try { setOwnerKey(sessionStorage.getItem(KEY_STORAGE) || ''); } catch { /* private mode */ }
    }, []);

    async function load(key = ownerKey) {
        setBusy(true); setError('');
        try {
            const res = await fetch('/api/owner', {
                headers: {
                    'x-thoth-request': '1', // session cookie + CSRF header
                    'X-Thoth-Owner-Key': key
                }
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.ok) throw new Error(json.error || 'Back office could not be opened.');
            setData(json);
            // Same proof activates owner-unlimited rights (scoped token).
            if (onOwnerKeyVerified) onOwnerKeyVerified(key);
            try { sessionStorage.setItem(KEY_STORAGE, key); } catch { /* ignore */ }
        } catch (e) {
            setData(null);
            setError(e.message || 'Back office could not be opened.');
        } finally { setBusy(false); }
    }

    function lock() {
        setData(null); setOwnerKey(''); setError('');
        try { sessionStorage.removeItem(KEY_STORAGE); } catch { /* ignore */ }
    }

    function exportSignupsCsv() {
        const rows = [['name','email','phone','plan','goal','department','createdAt','updatedAt'],
            ...(data?.signups?.recent || []).map((s) => [s.name,s.email,s.phone,s.plan,s.goal||'',s.department||'',s.createdAt||'',s.updatedAt||''])];
        const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        const a = document.createElement('a');
        a.href = url; a.download = 'thoth-signups.csv'; a.click();
        URL.revokeObjectURL(url);
    }

    return (
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
            <div className="mx-auto flex w-full max-w-5xl flex-col">
                <h1 className="text-center !text-4xl text-amber-50">🔐 Back office</h1>
                <p className="mt-3 text-center text-stone-300">
                    Owner only, Jay. Front office is Thoth&apos;s plain black face greeting seekers;
                    here is where you receive the data — <strong className="text-amber-100">signups, accounts, usage, vault files, health, and revenue readiness</strong>. Opening it also activates your <strong className="text-amber-100">👑 owner-unlimited rights</strong> — no subscription, no daily counter.{ownerAccess ? ' Owner rights are active on this device.' : ''}
                </p>

                {!data && (
                    <form className="card mx-auto mt-8 flex w-full max-w-xl flex-col gap-4"
                        onSubmit={(e) => { e.preventDefault(); load(); }}>
                        {account ? (
                            <p className="text-sm text-stone-300">Signed in as <strong className="text-stone-50">{account.email}</strong>. Enter your owner key to open the back office.</p>
                        ) : (
                            <>
                                <p className="text-sm text-stone-300">Sign in to your Thoth account first (menu → Your account), then enter your owner key.</p>
                                <button type="button" className="btn btn-ghost" onClick={onNeedSignIn}>Open menu to sign in</button>
                            </>
                        )}
                        <label className="label" htmlFor="owner-key">Owner key</label>
                        <input id="owner-key" className="field w-full" type="password" autoComplete="off"
                            placeholder="Your THOTH_OWNER_KEY phrase" value={ownerKey}
                            onChange={(e) => setOwnerKey(e.target.value)} />
                        <button type="submit" className="btn btn-gold w-full" disabled={busy || !ownerKey.trim()}>
                            {busy ? 'Opening…' : 'Open back office'}
                        </button>
                        <p className="text-xs leading-snug text-stone-500">
                            The key lives only as a Cloudflare secret you set yourself and in this tab&apos;s session.
                            Never paste it in chat. If it is not set yet, Thoth will tell you exactly how.
                        </p>
                        {error && <p className="rounded-xl border border-red-300/40 bg-red-300/10 px-4 py-3 text-sm text-red-100" role="alert">{error}</p>}
                    </form>
                )}

                {data && (
                    <>
                        <div className="mt-6 flex flex-wrap items-center gap-2">
                            <p className="text-xs text-stone-400">Updated {fmtDate(data.generatedAt)}</p>
                            <button type="button" className="btn btn-ghost ml-auto !px-4 !py-2 text-sm" disabled={busy} onClick={() => load()}>{busy ? 'Refreshing…' : '↻ Refresh'}</button>
                            <button type="button" className="btn btn-ghost !px-4 !py-2 text-sm" onClick={exportSignupsCsv}>⬇ Signups CSV</button>
                            <button type="button" className="btn btn-ghost !px-4 !py-2 text-sm" onClick={lock}>🔒 Lock</button>
                        </div>
                        {error && <p className="mt-3 rounded-xl border border-red-300/40 bg-red-300/10 px-4 py-3 text-sm text-red-100" role="alert">{error}</p>}

                        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                            <Stat label="Signups / leads" value={data.signups.total}
                                sub={`Seeker ${data.signups.byPlan.seeker} · Scribe ${data.signups.byPlan.scribe} · Polymath ${data.signups.byPlan.polymath}`} />
                            <Stat label="Accounts" value={data.accounts.total}
                                sub={`${data.accounts.activeSessions} active session${data.accounts.activeSessions === 1 ? '' : 's'}`} />
                            <Stat label="Conversations (cloud)" value={data.usage.conversations}
                                sub={`${data.usage.messages} messages · ${data.usage.projects} projects · ${data.usage.cloudLibraries} libraries`} />
                            <Stat label="Vault files" value={data.vault.objects}
                                sub={data.vault.ready ? `${fmtBytes(data.vault.bytes)} · ${data.vault.users} seeker${data.vault.users === 1 ? '' : 's'}` : 'Vault not switched on'} />
                            <Stat label="Paid interest" value={data.revenue.paidInterest}
                                sub={`$${data.revenue.potentialAnnualIfAllConvert}/yr if all convert (annual plans)`} />
                            <Stat label="Collected" value={`$${data.revenue.collected}`}
                                sub={data.revenue.checkout.ready ? 'Checkout ready — verify test purchase' : 'Checkout not live yet — $0 taken, honest'} />
                            <Stat label="Brain" value={data.health.gemini.configured ? 'Gemini' : 'Free'}
                                sub={data.health.status} />
                            <Stat label="Last cloud sync" value={data.usage.lastSyncAt ? fmtDate(data.usage.lastSyncAt) : '—'}
                                sub={data.usage.note} />
                        </div>

                        <section className="card mt-6" aria-label="Departments"><h2 className="!text-2xl text-amber-50">Front · Middle · Back Office</h2><div className="mt-3 grid gap-3 md:grid-cols-3">{(data.departments||[]).map(d=><div key={d.id} className="rounded-2xl border border-white/10 p-4"><strong className="text-amber-100">{d.name}</strong><p className="mt-1 text-sm text-stone-300">{d.agents.join(' · ')}</p><p className="mt-1 text-xs text-stone-400">Receives: {d.receives.join(', ')} · Count {d.count}</p></div>)}</div><p className="mt-3 text-sm text-teal-100">🎯 Goals received: {data.goals?.total||0}</p><div className="middle-office-avatars" aria-label="Middle office working avatars">{AGENT_COUNCIL.filter(a=>MIDDLE_OFFICE_IDS.includes(a.id)).map(a=><div key={a.id} className="middle-office-agent"><WorkingAvatar agent={a} message={`${a.name} · ${a.specialty}`} /><span>{a.name}</span></div>)}</div></section>
                        <section className="card mt-6" aria-label="Recent signups">
                            <h2 className="!text-2xl text-amber-50">Recent signups — your leads</h2>
                            {data.signups.recent.length === 0 ? (
                                <p className="mt-2 text-sm text-stone-400">No signups yet. When seekers Join Thoth, their name, email, phone, and plan land here.</p>
                            ) : (
                                <ul className="mt-3 flex flex-col divide-y divide-white/5">
                                    {data.signups.recent.map((s, i) => (
                                        <li key={`${s.email}-${i}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2.5 text-sm">
                                            <strong className="text-stone-50">{s.name || '—'}</strong>
                                            <span className="break-all text-stone-300">{s.email}</span>
                                            <span className="text-stone-400">{s.phone}</span>
                                            <span className="rounded-full border border-amber-300/40 bg-amber-300/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-100">{s.plan}</span>
                                            <span className="ml-auto text-xs text-stone-500">{fmtDate(s.updatedAt || s.createdAt)}</span>{s.goal && <span className="w-full text-teal-100">🎯 Goal: {s.goal}</span>}
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {data.signups.truncated && <p className="mt-2 text-xs text-stone-500">Showing the most recent slice — totals above count everything stored.</p>}
                        </section>

                        <div className="mt-6 grid gap-6 lg:grid-cols-2">
                            <section className="card" aria-label="Recent accounts">
                                <h2 className="!text-2xl text-amber-50">Recent accounts</h2>
                                {data.accounts.recent.length === 0 ? (
                                    <p className="mt-2 text-sm text-stone-400">No accounts yet.</p>
                                ) : (
                                    <ul className="mt-3 flex flex-col divide-y divide-white/5">
                                        {data.accounts.recent.map((a, i) => (
                                            <li key={`${a.email}-${i}`} className="flex flex-wrap items-baseline gap-x-3 py-2.5 text-sm">
                                                <strong className="text-stone-50">{a.name || '—'}</strong>
                                                <span className="break-all text-stone-300">{a.email}</span>
                                                <span className="capitalize text-amber-100">{a.plan}</span>
                                                <span className="ml-auto text-xs text-stone-500">{fmtDate(a.createdAt)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </section>

                            <section className="card" aria-label="Vault and health">
                                <h2 className="!text-2xl text-amber-50">Vault &amp; health</h2>
                                <ul className="mt-3 space-y-1.5 text-sm text-stone-300">
                                    <li>Vault: {data.vault.ready ? `ready · ${data.vault.objects} files · ${fmtBytes(data.vault.bytes)}` : 'not switched on'}</li>
                                    {Object.entries(data.vault.byKind).map(([kind, n]) => (
                                        <li key={kind} className="capitalize">{kind}: {n}</li>
                                    ))}
                                    <li>Brain: {data.health.status} · Gemini {data.health.gemini.configured ? `on (${data.health.gemini.model})` : 'not configured'}</li>
                                    <li>Search: {data.health.readiness.search.keyedConfigured ? 'keyed provider on' : 'keyless (add Brave key for current-events strength)'}</li>
                                    <li>Tool loop: {data.health.readiness.toolLoop.tools.join(', ')}</li>
                                    <li>Version: <span className="break-all text-xs text-stone-400">{data.health.version}</span></li>
                                </ul>
                                {data.vault.recent.length > 0 && (
                                    <>
                                        <h3 className="mt-4 text-amber-100">Latest vault files</h3>
                                        <ul className="mt-2 flex flex-col divide-y divide-white/5">
                                            {data.vault.recent.slice(0, 8).map((f, i) => (
                                                <li key={`${f.name}-${i}`} className="flex flex-wrap gap-x-3 py-2 text-sm">
                                                    <span className="min-w-0 truncate text-stone-100">{f.name}</span>
                                                    <span className="capitalize text-stone-400">{f.kind}</span>
                                                    <span className="text-stone-400">{fmtBytes(f.size)}</span>
                                                    <span className="ml-auto text-xs text-stone-500">{fmtDate(f.uploaded)}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </>
                                )}
                            </section>
                        </div>

                        <section className="card mt-6" aria-label="Revenue readiness">
                            <h2 className="!text-2xl text-amber-50">Revenue readiness</h2>
                            <p className="mt-2 text-sm leading-relaxed text-stone-300">{data.revenue.note}</p>
                            <p className="mt-2 text-sm leading-relaxed text-stone-300">
                                Checkout: {data.revenue.checkout.ready ? `ready (${data.revenue.checkout.mode} mode)` : 'off'}.
                                {' '}{data.revenue.checkout.nextStep}
                            </p>
                        </section>
                    </>
                )}
            </div>
        </div>
    );
}
