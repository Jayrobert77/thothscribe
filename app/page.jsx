'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

const STORAGE_KEY = 'thoth-projects-v1';
const TYPES = ['Novel', 'Memoir', 'Spiritual book', 'Course', 'App idea'];
const CATEGORIES = ['Character', 'Place', 'Lore', 'Timeline', 'Theme', 'Note'];

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function sampleProject() {
    return {
        id: uid(),
        title: 'The Thirteenth Wisdom',
        type: 'Spiritual book',
        premise: 'A seeker pieces together a hidden teaching from fragments left across a lifetime of small awakenings.',
        style: 'Warm, luminous, plain-spoken; short chapters that end with a practice.',
        arc: 'Fragmentation → remembrance → embodiment → offering',
        outline: '',
        chapters: [
            {
                id: uid(),
                title: 'Chapter 1: The First Fragment',
                summary: 'The seeker finds the first fragment and realises the teaching is personal.',
                content: ''
            }
        ],
        codex: [
            { id: uid(), name: 'The Seeker', category: 'Character', details: 'Ordinary life, extraordinary attention. Asks the questions the reader is asking.' },
            { id: uid(), name: 'The Fragments', category: 'Lore', details: 'Thirteen pieces of one teaching, each found in a different season of life.' }
        ],
        alchemist: { idea: '', style: '', context: '', output: '' },
        updatedAt: Date.now()
    };
}

function blankProject(fields = {}) {
    return {
        id: uid(),
        title: fields.title || 'Untitled project',
        type: fields.type || 'Novel',
        premise: fields.premise || '',
        style: fields.style || '',
        arc: fields.arc || '',
        outline: '',
        chapters: [],
        codex: [],
        alchemist: { idea: '', style: '', context: '', output: '' },
        updatedAt: Date.now()
    };
}

function wordCount(text) {
    return (text || '').trim() ? (text || '').trim().split(/\s+/).length : 0;
}

export default function Page() {
    const [projects, setProjects] = useState([]);
    const [activeId, setActiveId] = useState(null);
    const [loaded, setLoaded] = useState(false);
    const [tab, setTab] = useState('manuscript');
    const [goal, setGoal] = useState('');
    const [discernMsg, setDiscernMsg] = useState('');
    const [draft, setDraft] = useState({ title: '', type: 'Novel', premise: '', style: '', arc: '' });
    const [codexDraft, setCodexDraft] = useState({ name: '', category: 'Character', details: '' });
    const [codexSearch, setCodexSearch] = useState('');
    const [busy, setBusy] = useState('');
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [chat, setChat] = useState([
        { role: 'thoth', text: 'I am Thoth. Speak, and I will answer — about your writing, your code, your design, or the deep questions underneath them all.' }
    ]);
    const [chatInput, setChatInput] = useState('');
    const [voiceOn, setVoiceOn] = useState(true);
    const [listening, setListening] = useState(false);
    const firstSave = useRef(true);

    useEffect(() => {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : null;
            if (Array.isArray(parsed) && parsed.length) {
                setProjects(parsed);
                setActiveId(parsed[0].id);
            } else {
                const seed = sampleProject();
                setProjects([seed]);
                setActiveId(seed.id);
            }
        } catch {
            const seed = sampleProject();
            setProjects([seed]);
            setActiveId(seed.id);
        }
        setLoaded(true);
    }, []);

    useEffect(() => {
        if (!loaded) return;
        if (firstSave.current) {
            firstSave.current = false;
        }
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
        } catch {
            /* storage full/unavailable: keep working in memory */
        }
    }, [projects, loaded]);

    const project = useMemo(() => projects.find((p) => p.id === activeId) || projects[0] || null, [projects, activeId]);

    const totalWords = useMemo(() => {
        if (!project) return 0;
        return (
            wordCount(project.outline) +
            project.chapters.reduce((sum, c) => sum + wordCount(c.content), 0) +
            wordCount(project.alchemist?.output)
        );
    }, [project]);

    function updateProject(patch) {
        if (!project) return;
        setProjects((prev) =>
            prev.map((p) => (p.id === project.id ? { ...p, ...patch, updatedAt: Date.now() } : p))
        );
    }

    function discern() {
        const text = goal.toLowerCase();
        const codeWords = ['app', 'website', 'software', 'code', 'tool', 'platform', 'saas', 'game', 'build a', 'startup'];
        const writeWords = ['book', 'novel', 'memoir', 'story', 'write', 'chapter', 'course', 'teach', 'spiritual', 'wisdom'];
        const codeScore = codeWords.filter((w) => text.includes(w)).length;
        const writeScore = writeWords.filter((w) => text.includes(w)).length;
        if (!text.trim()) {
            setDiscernMsg('Describe your goal in a sentence and Thoth will point you to the right path.');
            return;
        }
        if (codeScore > writeScore) {
            setDraft((d) => ({ ...d, type: 'App idea', premise: goal }));
            setTab('alchemist');
            setDiscernMsg('Path discerned: Code / App. Create the project below, then open the Alchemist tab to turn it into a plan and scaffold.');
        } else {
            const type = text.includes('memoir')
                ? 'Memoir'
                : text.includes('course') || text.includes('teach')
                  ? 'Course'
                  : text.includes('spiritual') || text.includes('wisdom')
                    ? 'Spiritual book'
                    : 'Novel';
            setDraft((d) => ({ ...d, type, premise: goal }));
            setTab('manuscript');
            setDiscernMsg(`Path discerned: Writing (${type}). Create the project below, then generate an outline in the Manuscript tab.`);
        }
    }

    function createProject(e) {
        e.preventDefault();
        const p = blankProject(draft);
        setProjects((prev) => [p, ...prev]);
        setActiveId(p.id);
        setDraft({ title: '', type: draft.type, premise: '', style: '', arc: '' });
        setNotice(`Created “${p.title}”. It autosaves in this browser as you work.`);
        setError('');
    }

    function deleteProject(id) {
        setProjects((prev) => {
            const next = prev.filter((p) => p.id !== id);
            if (activeId === id) setActiveId(next[0]?.id || null);
            return next;
        });
    }

    async function generate(mode, extra = {}) {
        if (!project) return null;
        setBusy(mode);
        setError('');
        setNotice('');
        try {
            const res = await fetch('/api/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    mode,
                    title: project.title,
                    type: project.type,
                    premise: project.premise,
                    style: project.style,
                    arc: project.arc,
                    codex: project.codex,
                    ...extra
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || `Generation failed (${res.status}).`);
            setNotice(
                data.warning ||
                    (data.source === 'openai'
                        ? 'Generated with live AI. Review and edit before you rely on it.'
                        : 'Demo generation (no server API key set) — built from your premise, style, and Codex.')
            );
            return data.text;
        } catch (err) {
            setError(err.message || 'Generation failed. Check your connection and try again.');
            return null;
        } finally {
            setBusy('');
        }
    }

    async function generateOutline() {
        const text = await generate('outline');
        if (text) updateProject({ outline: text });
    }

    async function generateChapter(chapter) {
        const previous = project.chapters
            .filter((c) => c.id !== chapter.id)
            .map((c) => `${c.title}: ${c.summary}`)
            .join('\n');
        const text = await generate('chapter', { summary: chapter.summary || chapter.title, previous });
        if (text) {
            updateProject({
                chapters: project.chapters.map((c) => (c.id === chapter.id ? { ...c, content: text } : c))
            });
        }
    }

    async function generateAlchemist() {
        const a = project.alchemist;
        const text = await generate('alchemist', { idea: a.idea, style: a.style || project.style, context: a.context });
        if (text) updateProject({ alchemist: { ...a, output: text } });
    }

    function speakAloud(text) {
        if (!voiceOn || typeof window === 'undefined' || !window.speechSynthesis) return;
        const cleanText = text.replace(/[#*_`>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 1200);
        if (!cleanText) return;
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(cleanText);
        utter.rate = 0.92;
        utter.pitch = 0.85;
        const voice = window.speechSynthesis.getVoices().find((v) => v.lang?.startsWith('en'));
        if (voice) utter.voice = voice;
        window.speechSynthesis.speak(utter);
    }

    async function sendChat(e) {
        e?.preventDefault();
        const message = chatInput.trim();
        if (!message || busy) return;
        const history = chat.slice(-8);
        setChat((prev) => [...prev, { role: 'seeker', text: message }]);
        setChatInput('');
        const text = await generate('speak', { message, history });
        const reply = text || 'The chamber is quiet for a moment — check your connection and speak again.';
        setChat((prev) => [...prev, { role: 'thoth', text: reply }]);
        speakAloud(reply);
    }

    function listen() {
        const Recognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
        if (!Recognition) {
            setError('Voice input is not supported in this browser — type to Thoth instead, and he can still speak back.');
            return;
        }
        const rec = new Recognition();
        rec.lang = 'en-US';
        rec.interimResults = false;
        setListening(true);
        rec.onresult = (event) => setChatInput(event.results[0][0].transcript);
        rec.onend = () => setListening(false);
        rec.onerror = () => setListening(false);
        rec.start();
    }

    function exportMarkdown() {
        if (!project) return;
        const lines = [
            `# ${project.title}`,
            '',
            `- Type: ${project.type}`,
            `- Premise: ${project.premise}`,
            `- Style: ${project.style}`,
            `- Narrative arc: ${project.arc}`,
            '',
            '## Codex',
            ...project.codex.map((e) => `- **${e.name}** (${e.category}): ${e.details}`),
            '',
            '## Outline',
            project.outline || '_(none yet)_',
            '',
            '## Chapters',
            ...project.chapters.flatMap((c) => [`### ${c.title}`, '', `_${c.summary}_`, '', c.content || '_(not drafted yet)_', '']),
            '## Project Alchemist',
            project.alchemist?.output || '_(none yet)_',
            ''
        ];
        const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'thoth-project'}.md`;
        a.click();
        URL.revokeObjectURL(url);
    }

    const visibleCodex = project
        ? project.codex.filter((e) =>
              `${e.name} ${e.category} ${e.details}`.toLowerCase().includes(codexSearch.toLowerCase())
          )
        : [];

    return (
        <div id="top" className="flex flex-col gap-14 pb-4">
            <section className="pt-2 sm:pt-6">
                <div className="mb-8 grid items-center gap-6 sm:grid-cols-[1fr_320px]">
                    <div>
                <p className="text-xs uppercase tracking-[0.3em] text-teal-200/90">𓂀 The Scribe&apos;s Studio</p>
                <h1 className="mt-4 text-amber-50">
                    Thoth — AI Codex Builder <span className="text-[#e7c476]">&amp;</span> Manuscript Engine
                </h1>
                <p className="mt-5 max-w-3xl text-lg text-stone-300">
                    One creative studio for writers and builders. Keep a living <strong className="text-teal-200">Codex</strong> of
                    characters, places, and lore; draft a <strong className="text-teal-200">manuscript</strong> that remembers it;
                    and let the <strong className="text-teal-200">Project Alchemist</strong> turn ideas into buildable plans.
                    Named for Thoth, keeper of wisdom, and Seshat, keeper of memory and writing.
                </p>
                <div className="mt-7 flex flex-wrap gap-3">
                    <a href="#studio" className="btn btn-gold no-underline">Open the Studio</a>
                    <a href="#discern" className="btn btn-ghost no-underline">Discern my path</a>
                </div>
                    </div>
                    <img src="/images/thoth-meditating.svg" alt="Thoth meditating in a black suit between golden hieroglyphs" className="w-full rounded-3xl border border-amber-300/30 object-cover shadow-2xl" />
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <img src="/images/thoth-pyramids.svg" alt="Armored Thoth between black pyramids" className="h-36 w-full rounded-2xl border border-white/10 object-cover" />
                    <img src="/images/thoth-obelisk.svg" alt="Thoth in profile beside a black pyramid and obelisk" className="h-36 w-full rounded-2xl border border-white/10 object-cover" />
                    <img src="/images/thoth-obelisk-dark.svg" alt="Thoth at dusk beside a black pyramid and obelisk" className="h-36 w-full rounded-2xl border border-white/10 object-cover" />
                    <img src="/images/thoth-python.svg" alt="Thoth coding in Python, black and gold emblem" className="h-36 w-full rounded-2xl border border-white/10 object-cover" />
                </div>
            </section>

            <section id="discern" className="card scroll-mt-8">
                <h2 className="text-amber-50">Discern Creation Path</h2>
                <p className="mt-2 text-stone-300">Tell Thoth what you want to create. It will recommend writing or building, and set up the project form for you.</p>
                <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                    <div className="grow">
                        <label htmlFor="goal" className="label">Your goal</label>
                        <input
                            id="goal"
                            className="field"
                            placeholder="e.g. I want to write a spiritual book about hidden wisdom…"
                            value={goal}
                            onChange={(e) => setGoal(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && discern()}
                        />
                    </div>
                    <button type="button" className="btn self-end" onClick={discern}>Discern path</button>
                </div>
                {discernMsg && <p className="mt-4 rounded-xl border border-teal-300/30 bg-teal-300/10 px-4 py-3 text-sm text-teal-100" role="status">{discernMsg}</p>}
            </section>

            <section id="studio" className="scroll-mt-8">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <h2 className="text-amber-50">Studio</h2>
                        <p className="mt-1 text-sm text-stone-400">Projects autosave in this browser (localStorage). Export to Markdown to keep a copy anywhere.</p>
                    </div>
                    {project && (
                        <p className="text-sm text-stone-300">
                            <span className="font-display text-xl text-[#e7c476]">{totalWords.toLocaleString()}</span> words in “{project.title}”
                        </p>
                    )}
                </div>

                {notice && <p className="mt-4 rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm text-amber-100" role="status">{notice}</p>}
                {error && <p className="mt-4 rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">{error}</p>}

                <div className="mt-6 grid gap-6 lg:grid-cols-[320px_1fr]">
                    <div className="flex flex-col gap-6">
                        <div className="card">
                            <h3 className="text-amber-50">Projects</h3>
                            {!loaded && <p className="mt-3 text-sm text-stone-400">Loading your library…</p>}
                            <ul className="mt-4 flex flex-col gap-2">
                                {projects.map((p) => (
                                    <li key={p.id} className={`rounded-xl border px-3.5 py-3 ${project?.id === p.id ? 'border-amber-300/60 bg-amber-300/10' : 'border-white/10 bg-white/[0.03]'}`}>
                                        <button type="button" className="w-full text-left cursor-pointer" onClick={() => setActiveId(p.id)} aria-pressed={project?.id === p.id}>
                                            <span className="block font-display text-lg leading-tight text-stone-50">{p.title}</span>
                                            <span className="block text-xs uppercase tracking-wider text-teal-200/80">{p.type}</span>
                                        </button>
                                        <button type="button" className="mt-2 text-xs text-red-300 underline cursor-pointer" onClick={() => deleteProject(p.id)}>
                                            Delete project
                                        </button>
                                    </li>
                                ))}
                            </ul>
                            {loaded && projects.length === 0 && <p className="mt-3 text-sm text-stone-400">No projects yet — create your first below.</p>}
                        </div>

                        <form className="card" onSubmit={createProject}>
                            <h3 className="text-amber-50">New project</h3>
                            <div className="mt-4 flex flex-col gap-4">
                                <div>
                                    <label htmlFor="new-title" className="label">Title</label>
                                    <input id="new-title" className="field" required placeholder="Working title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="new-type" className="label">Type</label>
                                    <select id="new-type" className="field" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
                                        {TYPES.map((t) => <option key={t}>{t}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="new-premise" className="label">Premise / idea</label>
                                    <textarea id="new-premise" className="field" rows={3} placeholder="What is this about, in a sentence or two?" value={draft.premise} onChange={(e) => setDraft({ ...draft, premise: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="new-style" className="label">Style</label>
                                    <input id="new-style" className="field" placeholder="Voice, tone, influences…" value={draft.style} onChange={(e) => setDraft({ ...draft, style: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="new-arc" className="label">Narrative arc</label>
                                    <input id="new-arc" className="field" placeholder="e.g. Fall → descent → return" value={draft.arc} onChange={(e) => setDraft({ ...draft, arc: e.target.value })} />
                                </div>
                                <button type="submit" className="btn btn-gold">Create project</button>
                            </div>
                        </form>
                    </div>

                    {project ? (
                        <div className="card">
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div>
                                    <label htmlFor="p-title" className="label">Project title</label>
                                    <input id="p-title" className="field font-display text-lg" value={project.title} onChange={(e) => updateProject({ title: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="p-type" className="label">Type</label>
                                    <select id="p-type" className="field" value={project.type} onChange={(e) => updateProject({ type: e.target.value })}>
                                        {TYPES.map((t) => <option key={t}>{t}</option>)}
                                    </select>
                                </div>
                                <div className="sm:col-span-2">
                                    <label htmlFor="p-premise" className="label">Premise</label>
                                    <textarea id="p-premise" className="field" rows={2} value={project.premise} onChange={(e) => updateProject({ premise: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="p-style" className="label">Style</label>
                                    <input id="p-style" className="field" value={project.style} onChange={(e) => updateProject({ style: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="p-arc" className="label">Narrative arc</label>
                                    <input id="p-arc" className="field" value={project.arc} onChange={(e) => updateProject({ arc: e.target.value })} />
                                </div>
                            </div>

                            <div className="mt-6 flex flex-wrap items-center gap-2" role="tablist" aria-label="Project workspace">
                                {[
                                    ['speak', '🗣 Speak with Thoth'],
                                    ['manuscript', 'Manuscript'],
                                    ['codex', 'Codex'],
                                    ['alchemist', 'Alchemist']
                                ].map(([key, label]) => (
                                    <button
                                        key={key}
                                        type="button"
                                        role="tab"
                                        aria-selected={tab === key}
                                        id={key === 'codex' ? 'codex' : key === 'alchemist' ? 'alchemist' : undefined}
                                        className={`btn ${tab === key ? 'btn-gold' : 'btn-ghost'}`}
                                        onClick={() => setTab(key)}
                                    >
                                        {label}
                                    </button>
                                ))}
                                <button type="button" className="btn btn-ghost ml-auto" onClick={exportMarkdown}>Export Markdown</button>
                            </div>

                            {tab === 'speak' && (
                                <div className="mt-6 flex flex-col gap-4">
                                    <div className="flex items-center gap-4">
                                        <img src="/images/thoth-obelisk.svg" alt="Thoth" className="h-16 w-16 rounded-full border border-amber-300/40 object-cover" />
                                        <div>
                                            <h3 className="text-amber-50">Speak with Thoth</h3>
                                            <p className="text-sm text-stone-400">Type or use the mic where your browser supports it. Thoth answers here and, with voice on, speaks aloud. Demo replies until a live key is set on the server.</p>
                                        </div>
                                        <button type="button" className="btn btn-ghost ml-auto" onClick={() => { setVoiceOn((v) => !v); if (voiceOn && window.speechSynthesis) window.speechSynthesis.cancel(); }} aria-pressed={voiceOn}>
                                            {voiceOn ? '🔊 Voice on' : '🔇 Voice off'}
                                        </button>
                                    </div>
                                    <div className="flex max-h-96 flex-col gap-3 overflow-y-auto rounded-2xl border border-white/10 bg-black/30 p-4" aria-live="polite">
                                        {chat.map((m, i) => (
                                            <div key={i} className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm ${m.role === 'thoth' ? 'self-start border border-amber-300/30 bg-amber-300/10 text-amber-50' : 'self-end bg-teal-300/15 text-teal-50'}`}>
                                                <span className="mb-1 block text-xs uppercase tracking-wider opacity-70">{m.role === 'thoth' ? '𓂀 Thoth' : 'You'}</span>
                                                {m.text}
                                            </div>
                                        ))}
                                        {busy === 'speak' && <p className="text-sm text-stone-400">Thoth is listening…</p>}
                                    </div>
                                    <form className="flex flex-col gap-3 sm:flex-row" onSubmit={sendChat}>
                                        <label htmlFor="chat-input" className="sr-only">Speak to Thoth</label>
                                        <input id="chat-input" className="field grow" placeholder="Ask Thoth anything — writing, code, design, sacred geometry…" value={chatInput} onChange={(e) => setChatInput(e.target.value)} />
                                        <button type="button" className="btn btn-ghost" onClick={listen} disabled={listening}>{listening ? '🎙 Listening…' : '🎙 Mic'}</button>
                                        <button type="submit" className="btn btn-gold" disabled={!!busy || !chatInput.trim()}>Speak</button>
                                    </form>
                                </div>
                            )}

                            {tab === 'manuscript' && (
                                <div className="mt-6 flex flex-col gap-6">
                                    <div>
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <h3 className="text-amber-50">Outline</h3>
                                            <button type="button" className="btn" disabled={!!busy} onClick={generateOutline}>
                                                {busy === 'outline' ? 'Summoning the Scribe…' : 'Generate outline'}
                                            </button>
                                        </div>
                                        <label htmlFor="outline" className="label mt-3">Editable outline (autosaved)</label>
                                        <textarea
                                            id="outline"
                                            className="field font-mono"
                                            rows={12}
                                            placeholder="Generate an outline, or write your own here. The Codex is sent as context so names and facts stay consistent."
                                            value={project.outline}
                                            onChange={(e) => updateProject({ outline: e.target.value })}
                                        />
                                    </div>

                                    <div>
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <h3 className="text-amber-50">Chapters</h3>
                                            <button
                                                type="button"
                                                className="btn btn-ghost"
                                                onClick={() =>
                                                    updateProject({
                                                        chapters: [
                                                            ...project.chapters,
                                                            { id: uid(), title: `Chapter ${project.chapters.length + 1}`, summary: '', content: '' }
                                                        ]
                                                    })
                                                }
                                            >
                                                Add chapter
                                            </button>
                                        </div>
                                        <div className="mt-4 flex flex-col gap-5">
                                            {project.chapters.map((chapter) => (
                                                <article key={chapter.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                                                    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                                                        <div>
                                                            <label htmlFor={`ch-title-${chapter.id}`} className="label">Chapter title</label>
                                                            <input
                                                                id={`ch-title-${chapter.id}`}
                                                                className="field"
                                                                value={chapter.title}
                                                                onChange={(e) =>
                                                                    updateProject({ chapters: project.chapters.map((c) => (c.id === chapter.id ? { ...c, title: e.target.value } : c)) })
                                                                }
                                                            />
                                                        </div>
                                                        <div className="flex items-end gap-2">
                                                            <button type="button" className="btn" disabled={!!busy} onClick={() => generateChapter(chapter)}>
                                                                {busy === 'chapter' ? 'Writing…' : 'Generate chapter'}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="btn btn-danger"
                                                                onClick={() => updateProject({ chapters: project.chapters.filter((c) => c.id !== chapter.id) })}
                                                            >
                                                                Delete
                                                            </button>
                                                        </div>
                                                    </div>
                                                    <label htmlFor={`ch-summary-${chapter.id}`} className="label mt-3">Chapter summary</label>
                                                    <textarea
                                                        id={`ch-summary-${chapter.id}`}
                                                        className="field"
                                                        rows={2}
                                                        placeholder="What happens in this chapter?"
                                                        value={chapter.summary}
                                                        onChange={(e) =>
                                                            updateProject({ chapters: project.chapters.map((c) => (c.id === chapter.id ? { ...c, summary: e.target.value } : c)) })
                                                        }
                                                    />
                                                    <label htmlFor={`ch-content-${chapter.id}`} className="label mt-3">
                                                        Draft · {wordCount(chapter.content).toLocaleString()} words
                                                    </label>
                                                    <textarea
                                                        id={`ch-content-${chapter.id}`}
                                                        className="field"
                                                        rows={10}
                                                        placeholder="Generated drafts land here. Edit freely — everything autosaves."
                                                        value={chapter.content}
                                                        onChange={(e) =>
                                                            updateProject({ chapters: project.chapters.map((c) => (c.id === chapter.id ? { ...c, content: e.target.value } : c)) })
                                                        }
                                                    />
                                                </article>
                                            ))}
                                            {project.chapters.length === 0 && <p className="text-sm text-stone-400">No chapters yet. Add one, summarise it, and let the Scribe draft it.</p>}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {tab === 'codex' && (
                                <div className="mt-6 flex flex-col gap-6">
                                    <p className="text-sm text-stone-300">
                                        Seshat&apos;s memory: characters, places, lore, and timeline facts. Every generation sends the Codex as
                                        context, so names and facts stay consistent across chapters.
                                    </p>
                                    <form
                                        className="grid gap-3 sm:grid-cols-[1fr_160px_auto]"
                                        onSubmit={(e) => {
                                            e.preventDefault();
                                            if (!codexDraft.name.trim()) return;
                                            updateProject({ codex: [{ id: uid(), ...codexDraft }, ...project.codex] });
                                            setCodexDraft({ name: '', category: 'Character', details: '' });
                                        }}
                                    >
                                        <div>
                                            <label htmlFor="codex-name" className="label">Name</label>
                                            <input id="codex-name" className="field" required placeholder="e.g. The Seeker" value={codexDraft.name} onChange={(e) => setCodexDraft({ ...codexDraft, name: e.target.value })} />
                                        </div>
                                        <div>
                                            <label htmlFor="codex-category" className="label">Category</label>
                                            <select id="codex-category" className="field" value={codexDraft.category} onChange={(e) => setCodexDraft({ ...codexDraft, category: e.target.value })}>
                                                {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                                            </select>
                                        </div>
                                        <button type="submit" className="btn btn-gold self-end">Add entry</button>
                                        <div className="sm:col-span-3">
                                            <label htmlFor="codex-details" className="label">Details</label>
                                            <textarea id="codex-details" className="field" rows={2} placeholder="Facts the AI must keep consistent…" value={codexDraft.details} onChange={(e) => setCodexDraft({ ...codexDraft, details: e.target.value })} />
                                        </div>
                                    </form>
                                    <div>
                                        <label htmlFor="codex-search" className="label">Search the Codex</label>
                                        <input id="codex-search" className="field" placeholder="Search names, categories, details…" value={codexSearch} onChange={(e) => setCodexSearch(e.target.value)} />
                                    </div>
                                    <ul className="grid gap-3 sm:grid-cols-2">
                                        {visibleCodex.map((entry) => (
                                            <li key={entry.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                                                <p className="font-display text-xl text-amber-50">{entry.name}</p>
                                                <p className="text-xs uppercase tracking-wider text-teal-200/80">{entry.category}</p>
                                                <p className="mt-2 text-sm text-stone-300">{entry.details}</p>
                                                <button
                                                    type="button"
                                                    className="mt-3 text-xs text-red-300 underline cursor-pointer"
                                                    onClick={() => updateProject({ codex: project.codex.filter((e) => e.id !== entry.id) })}
                                                >
                                                    Delete entry
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                    {visibleCodex.length === 0 && <p className="text-sm text-stone-400">No Codex entries match. Add your first character, place, or piece of lore above.</p>}
                                </div>
                            )}

                            {tab === 'alchemist' && (
                                <div className="mt-6 flex flex-col gap-5">
                                    <p className="text-sm text-stone-300">
                                        The Project Alchemist turns an idea into a plan: MVP features, a suggested stack, a file scaffold, and
                                        the first build tasks — saved on this project.
                                    </p>
                                    <div>
                                        <label htmlFor="alch-idea" className="label">Idea</label>
                                        <textarea
                                            id="alch-idea"
                                            className="field"
                                            rows={3}
                                            placeholder="What do you want to build?"
                                            value={project.alchemist.idea}
                                            onChange={(e) => updateProject({ alchemist: { ...project.alchemist, idea: e.target.value } })}
                                        />
                                    </div>
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div>
                                            <label htmlFor="alch-style" className="label">Style / stack preference</label>
                                            <input
                                                id="alch-style"
                                                className="field"
                                                placeholder="e.g. Next.js, simple and cheap to run"
                                                value={project.alchemist.style}
                                                onChange={(e) => updateProject({ alchemist: { ...project.alchemist, style: e.target.value } })}
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor="alch-context" className="label">Context</label>
                                            <input
                                                id="alch-context"
                                                className="field"
                                                placeholder="Audience, constraints, deadline…"
                                                value={project.alchemist.context}
                                                onChange={(e) => updateProject({ alchemist: { ...project.alchemist, context: e.target.value } })}
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <button type="button" className="btn btn-gold" disabled={!!busy} onClick={generateAlchemist}>
                                            {busy === 'alchemist' ? 'Transmuting…' : 'Invoke Project Alchemist'}
                                        </button>
                                    </div>
                                    <div>
                                        <label htmlFor="alch-output" className="label">Plan &amp; scaffold (editable, autosaved)</label>
                                        <textarea
                                            id="alch-output"
                                            className="field font-mono"
                                            rows={16}
                                            placeholder="Your project plan and starter scaffold will appear here."
                                            value={project.alchemist.output}
                                            onChange={(e) => updateProject({ alchemist: { ...project.alchemist, output: e.target.value } })}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="card">
                            <h3 className="text-amber-50">Begin</h3>
                            <p className="mt-2 text-stone-300">Create a project on the left, or use Discern Creation Path above and Thoth will set it up for you.</p>
                        </div>
                    )}
                </div>
            </section>
        </div>
    );
}
