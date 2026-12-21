'use client';
import { useEffect, useRef, useState } from 'react';
import { AGENT_COUNCIL } from '../lib/agent-council.js';
import { analyserFresh, fallbackMouthLevel, mouthFromLevel, smoothMouth } from '../lib/talking-avatar.js';

// One agent on pure black. The image breathes; while he speaks the whole
// head moves and a gold glow pulses at the beak anchor, driven by the
// real voice level in mouthRef (syllable fallback when no analyser).
export function AgentFigure({ agent, speaking = false, mouthRef, large = false }) {
    const ref = useRef(null);
    useEffect(() => {
        let raf = 0; let mouth = 0; let last = performance.now();
        const tick = (now) => {
            const dt = Math.min(64, now - last); last = now;
            let target = 0;
            if (speaking) {
                const feed = mouthRef?.current;
                target = feed && analyserFresh(feed.at, now) ? mouthFromLevel(feed.level) : fallbackMouthLevel(now);
            }
            mouth = smoothMouth(mouth, target, dt);
            ref.current?.style.setProperty('--mouth', mouth.toFixed(3));
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [speaking, mouthRef]);
    return (
        <div ref={ref} className={`agent-figure ${large ? 'agent-figure-large' : ''}`} data-speaking={speaking ? 'true' : 'false'}>
            <img src={agent.image} alt={`${agent.name} — ${agent.role}`} loading={large ? 'eager' : 'lazy'} />
            <span className="agent-beak-glow" style={{ left: `${agent.beak[0]}%`, top: `${agent.beak[1]}%` }} aria-hidden="true" />
            <span className="agent-status" aria-hidden="true"><i />24/7</span>
        </div>
    );
}

export function AgentCouncil({ speaking, mouthRef, activeId, onTalk, onWork }) {
    const [selectedId, setSelectedId] = useState(activeId || AGENT_COUNCIL[0].id);
    const selected = AGENT_COUNCIL.find((a) => a.id === selectedId) || AGENT_COUNCIL[0];
    const isSpeaking = speaking && activeId === selected.id;
    return (
        <section className="agent-council" aria-labelledby="agent-council-title">
            <p className="text-xs uppercase tracking-[0.3em] text-teal-200/90">𓂀 Ten agents · working day and night</p>
            <h2 id="agent-council-title" className="mt-2 text-amber-50">The Agent Council</h2>
            <p className="mt-2 max-w-2xl text-stone-300">Each form of Thoth is a specialist with ONE task: creation (photos &amp; video), writing, fast web search, coding, math, memory, fact-check, planning. Tap one, hear him speak, then put him to work — his prompt, brain, search and tools switch with him.</p>
            <div className="agent-stage">
                <AgentFigure agent={selected} speaking={isSpeaking} mouthRef={mouthRef} large />
                <div className="agent-stage-copy">
                    <h3 className="font-display text-3xl text-amber-50">{selected.name}</h3>
                    <p className="mt-1 text-sm uppercase tracking-wider text-teal-200/90">{selected.role}</p>
                    <p className="mt-3 text-stone-200"><strong className="text-amber-100">His task:</strong> {selected.task}</p>
                    <p className="mt-2 text-stone-300"><strong className="text-amber-100">You get:</strong> {selected.deliverable}</p>
                    <p className="mt-2 text-xs text-stone-400">Tools: {selected.toolLabels.join(' · ')} · Brain: {selected.route.brain} · Search: {selected.route.search}</p>
                    <p className="mt-3 text-stone-300" role="status" aria-live="polite">{isSpeaking ? '🗣 Speaking…' : `“${selected.greeting}”`}</p>
                    <div className="mt-5 flex flex-wrap gap-3">
                        <button type="button" data-no-auto-greet className="btn btn-gold min-h-[52px] px-6" onClick={() => onTalk(selected)}>🗣 Hear {selected.name} talk</button>
                        <button type="button" className="btn btn-ghost min-h-[52px] px-6" onClick={() => onWork(selected)}>⚡ Work with him</button>
                    </div>
                    <div className="agent-starters" aria-label={`${selected.name} starter tasks`}>
                        {selected.starters.map((starter) => (
                            <button key={starter} type="button" className="agent-starter" onClick={() => onWork(selected, starter)}>{starter}</button>
                        ))}
                    </div>
                </div>
            </div>
            <div className="agent-grid" role="listbox" aria-label="Choose an agent">
                {AGENT_COUNCIL.map((a) => (
                    <button key={a.id} type="button" role="option" aria-selected={a.id === selected.id}
                        className={`agent-card ${a.id === selected.id ? 'agent-card-active' : ''}`}
                        onClick={() => setSelectedId(a.id)}>
                        <AgentFigure agent={a} speaking={speaking && activeId === a.id} mouthRef={mouthRef} />
                        <span className="agent-card-name">{a.name}</span>
                        <span className="agent-card-role">{a.role}</span>
                    </button>
                ))}
            </div>
        </section>
    );
}
