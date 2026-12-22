'use client';
import { useEffect, useState } from 'react';

const SAMPLE = 'Draft a follow-up message to a church that loved the free sermon clip, offering 5 captioned clips + invite reel for $349 with $175 deposit, delivered in 72 hours.';
const STATUS = {
    needs_review: ['⏳ Waiting for your review', 'text-amber-200 border-amber-300/40 bg-amber-300/10'],
    changes_requested: ['✏️ Changes requested', 'text-orange-200 border-orange-300/40 bg-orange-300/10'],
    approved: ['✅ Approved — saved', 'text-teal-200 border-teal-300/40 bg-teal-300/10'],
    rejected: ['🚫 Rejected', 'text-red-200 border-red-300/40 bg-red-300/10']
};

async function api(path, options = {}) {
    const res = await fetch(path, {
        ...options,
        headers: { 'content-type': 'application/json', 'x-thoth-request': '1', ...(options.headers || {}) }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
    return data;
}

export function AgentTasks() {
    const [task, setTask] = useState('');
    const [queue, setQueue] = useState([]);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [notes, setNotes] = useState({});

    async function load() {
        try {
            const data = await api('/api/agent/tasks');
            setQueue(data.tasks || []); setError('');
        } catch (e) { setError(e.message); }
    }
    useEffect(() => { load(); }, []);

    async function create() {
        setBusy('create'); setError(''); setNotice('');
        try {
            const data = await api('/api/agent/tasks', { method: 'POST', body: JSON.stringify({ task }) });
            setQueue([data.task, ...queue.filter((x) => x.id !== data.task.id)]);
            setTask(''); setNotice('Draft ready below — it waits for your approval. Nothing was sent.');
        } catch (e) { setError(e.message); }
        setBusy('');
    }

    async function act(record, action) {
        setBusy(record.id + action); setError(''); setNotice('');
        try {
            const data = await api('/api/agent/tasks', {
                method: 'POST',
                body: JSON.stringify({ action, id: record.id, note: notes[record.id] || '' })
            });
            if (!data.task || data.task.id !== record.id) throw new Error('Server did not confirm the update — refresh the board.');
            if (action === 'approve' && data.task.status !== 'approved') throw new Error('Server did not confirm approval — task stays in review.');
            setQueue((q) => q.map((x) => (x.id === record.id ? data.task : x)).filter((x) => x.status !== 'archived'));
            setNotice(data.note || (action === 'approve' ? 'Approved.' : action === 'revise' ? 'New draft version waiting for review.' : 'Updated.'));
        } catch (e) { setError(e.message); }
        setBusy('');
    }

    const waiting = queue.filter((x) => x.status === 'needs_review').length;
    return <section className="rounded-3xl border border-amber-300/30 bg-black p-5 text-stone-100 shadow-2xl">
        <p className="text-xs uppercase tracking-[0.3em] text-amber-200">🗂️ Middle Office · Agent Task Board</p>
        <h1 className="mt-2 text-3xl text-amber-50">Give Thoth a task. Approve the draft.</h1>
        <p className="mt-2 text-stone-300">Thoth drafts it, the task <strong className="text-amber-100">waits in your approval queue</strong> across devices, and approval saves it to your vault. <strong className="text-teal-200">Nothing is sent, posted, booked, or paid</strong> without you.</p>
        <textarea className="field mt-4 min-h-32 w-full" value={task} onChange={(e) => setTask(e.target.value.slice(0, 4000))} placeholder="Example: Draft a follow-up to…" aria-label="Agent task" />
        <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn btn-gold" onClick={create} disabled={busy === 'create' || !task.trim()}>{busy === 'create' ? 'Thoth is drafting…' : '⚡ Create draft task'}</button>
            <button className="btn btn-ghost" onClick={() => setTask(SAMPLE)}>Try sample church follow-up</button>
            <button className="btn btn-ghost" onClick={load}>↻ Refresh queue</button>
            <span className="self-center text-sm text-stone-400">{task.length}/4000 · {waiting} waiting</span>
        </div>
        {error && <p className="mt-3 rounded-xl border border-red-300/30 bg-red-300/10 px-4 py-3 text-red-100" role="alert">{error}</p>}
        {notice && <p className="mt-3 rounded-xl border border-teal-300/30 bg-teal-300/10 px-4 py-3 text-teal-100" role="status">{notice}</p>}

        <h2 className="mt-6 text-xl text-amber-100">Middle Office task board ({queue.length})</h2>
        <div className="mt-3 grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4">{Object.entries(STATUS).map(([key,[label]])=><div key={key} className="rounded-2xl border border-white/10 bg-white/5 p-3"><strong className="block text-2xl text-amber-50">{queue.filter(x=>x.status===key).length}</strong>{label}</div>)}</div>
        {queue.length === 0 && !error && <p className="mt-2 text-stone-400">No tasks yet. Create one above — it will wait here for your review.</p>}
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
            {queue.map((record) => {
                const [label, cls] = STATUS[record.status] || [record.status, 'text-stone-200 border-white/20'];
                return <article key={record.id} className="rounded-2xl border border-white/10 bg-white/5 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                        <div><h3 className="text-lg text-amber-50">{record.title}</h3>
                        <p className="text-xs text-stone-400">{record.agent} · {record.kind} · urgency {record.urgency} · version {record.version} · draft by {record.draftSource}</p></div>
                        <span className={`rounded-full border px-3 py-1 text-xs ${cls}`}>{label}</span>
                    </div>
                    <ol className="mt-3 flex flex-wrap gap-2 text-xs text-stone-300">
                        {record.steps.map((s, i) => <li key={i} className="rounded-full border border-white/10 bg-black/40 px-2 py-1">{s.status === 'done' ? '✓' : s.status === 'waiting' ? '⏳' : '•'} {s.name}</li>)}
                    </ol>
                    <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-black/60 p-3 text-sm leading-relaxed text-stone-100">{record.draft}</pre>
                    {record.vaultFile && <p className="mt-2 text-sm text-teal-200">📁 Saved to vault: {record.vaultFile.name}</p>}
                    {record.reviewNote && <p className="mt-2 text-sm text-orange-200">Review note: {record.reviewNote}</p>}
                    {['needs_review', 'changes_requested'].includes(record.status) && <>
                        <input className="field mt-3 w-full" value={notes[record.id] || ''} onChange={(e) => setNotes({ ...notes, [record.id]: e.target.value })} placeholder="Note / what should change…" aria-label="Review note" />
                        <div className="mt-3 flex flex-wrap gap-2">
                            {record.status === 'needs_review' && <button className="btn btn-gold" disabled={Boolean(busy)} onClick={() => act(record, 'approve')}>{busy === record.id + 'approve' ? 'Confirming with server…' : '✅ Approve — server confirms & saves'}</button>}
                            <button className="btn btn-ghost" disabled={Boolean(busy)} onClick={() => act(record, 'revise')}>↻ Revise draft</button>
                            {record.status === 'needs_review' && <button className="btn btn-ghost" disabled={Boolean(busy)} onClick={() => act(record, 'request_changes')}>✏️ Request changes</button>}
                            <button className="btn btn-ghost" disabled={Boolean(busy)} onClick={() => act(record, 'reject')}>Reject</button>
                        </div>
                    </>}
                    {['approved', 'rejected'].includes(record.status) && <button className="btn btn-ghost mt-3" disabled={Boolean(busy)} onClick={() => act(record, 'archive')}>Archive</button>}
                </article>;
            })}
        </div>
    </section>;
}
