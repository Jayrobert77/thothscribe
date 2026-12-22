'use client';
import { useEffect, useMemo, useRef } from 'react';
import { analyserFresh, fallbackMouthLevel, mouthFromLevel, smoothMouth } from '../lib/talking-avatar.js';
import { messageBars, motionProfile } from '../lib/working-avatar.js';

// WorkingAvatar (Jay, 2026-12-21): same council picture, alive at work —
// each agent moves at his own tempo/sway/tilt, beak glow + message bars
// ride the real voice level while he talks, status message underneath.
export function WorkingAvatar({ agent, speaking = false, mouthRef, large = false, message = '', showBars = true }) {
    const ref = useRef(null);
    const barsRef = useRef(null);
    const profile = useMemo(() => motionProfile(agent), [agent]);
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
            const el = ref.current;
            if (el) {
                el.style.setProperty('--mouth', mouth.toFixed(3));
                el.style.setProperty('--sway-x', `${(Math.sin(now / 380 + profile.phase) * profile.sway * mouth).toFixed(2)}px`);
            }
            if (barsRef.current) {
                const bars = messageBars(profile, speaking ? mouth : 0, now);
                [...barsRef.current.children].forEach((bar, i) => bar.style.setProperty('--bar', bars[i]));
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [speaking, mouthRef, profile]);
    return (
        <figure className="working-avatar-wrap">
            <div ref={ref} className={`agent-figure working-avatar ${large ? 'agent-figure-large' : ''}`}
                data-speaking={speaking ? 'true' : 'false'} data-agent={agent.id}
                style={{ '--tempo': `${profile.tempo}s`, '--tilt': `${profile.tilt}deg`, '--bob': `${profile.bob}px` }}>
                <img src={agent.image} alt={`${agent.name} — ${agent.role}`} loading={large ? 'eager' : 'lazy'} />
                <span className="agent-beak-glow" style={{ left: `${agent.beak[0]}%`, top: `${agent.beak[1]}%` }} aria-hidden="true" />
                <span className="agent-status" aria-hidden="true"><i />24/7</span>
                {showBars && (
                    <span ref={barsRef} className="message-bars" aria-hidden="true">
                        {Array.from({ length: 7 }, (_, i) => <i key={i} />)}
                    </span>
                )}
            </div>
            {message && <figcaption className="working-avatar-message" role="status">{message}</figcaption>}
        </figure>
    );
}
