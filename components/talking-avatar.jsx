'use client';

import { useEffect, useRef } from 'react';
import { analyserFresh, fallbackMouthLevel, mouthFromLevel, smoothMouth } from '../lib/talking-avatar.js';

// Thoth talking avatar (Jay, 2026-12-18): "make sure that the avatar of it
// can look move his mouth talk back to the client".
//
// Idle: Jay's living-Codex video loops (gesturing, cinematic).
// Speaking: crossfade to the locked poster framing (the video zooms and
// drifts, so a beak overlay on it would slide off his face) and animate
// the lower beak / jaw from the REAL voice level — mouthRef is fed by a
// WebAudio AnalyserNode on the TTS chain in app/page.jsx. When no
// analyser signal exists (browser speechSynthesis), a syllable-like
// fallback keeps the beak moving in time with the speech. Head bob, gold
// seam glow, and voice bars all ride the same level. This is amplitude
// lip-sync, not phoneme/viseme video generation — honest limit, stated
// in the deploy manifest.
export function TalkingAvatar({ speaking = false, listening = false, mouthRef, variant = 'hero' }) {
    const rootRef = useRef(null);
    const stateRef = useRef({ speaking, listening });
    stateRef.current = { speaking, listening };

    useEffect(() => {
        let raf = 0;
        let mouth = 0;
        let last = performance.now();
        const started = performance.now();
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const tick = (now) => {
            const dt = now - last;
            last = now;
            const { speaking: isSpeaking } = stateRef.current;
            let target = 0;
            if (isSpeaking) {
                const feed = mouthRef?.current;
                target = feed && analyserFresh(feed.at, now)
                    ? mouthFromLevel(feed.level)
                    : fallbackMouthLevel(now - started);
                if (reduced) target *= 0.45;
            }
            mouth = smoothMouth(mouth, target, dt);
            const el = rootRef.current;
            if (el) {
                el.style.setProperty('--mouth', mouth.toFixed(3));
                el.dataset.speaking = isSpeaking ? 'true' : 'false';
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [mouthRef]);

    const hero = variant === 'hero';
    const stage = variant === 'stage';
    return (
        <div
            ref={rootRef}
            data-speaking="false"
            data-testid="talking-avatar"
            className={`talking-avatar ${stage ? 'talking-avatar-stage' : hero ? 'talking-avatar-hero' : 'talking-avatar-bar'}`}
            role="img"
            aria-label={speaking ? 'Thoth speaking to you — his beak moves with his voice' : listening ? 'Thoth listening to you' : 'Thoth, your living Codex'}
        >
            <video src={stage ? "/videos/thoth-stage.mp4" : "/videos/thoth-living.mp4"} poster={stage ? "/images/poster-thoth-stage.jpg" : "/images/poster-thoth-living.jpg"} autoPlay muted loop playsInline preload="metadata"
                className="talking-avatar-video" aria-hidden="true" />
            {/* Locked framing for lip-sync while speaking */}
            <img src={stage ? "/images/poster-thoth-stage.jpg" : "/images/poster-thoth-living.jpg"} alt="" aria-hidden="true" className="talking-avatar-still" />
            {/* Lower beak / jaw: rotates open around its base with --mouth.
                Poster framing: beak base ~ (50%, 27%), tip ~ (50%, 43%). */}
            <svg className="talking-avatar-beak" viewBox={stage ? "0 0 100 177.8" : "0 0 100 66.7"} preserveAspectRatio="none" aria-hidden="true">
                <defs>
                    <linearGradient id="thoth-beak-gold" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#3a2c14" />
                        <stop offset="55%" stopColor="#14100a" />
                        <stop offset="100%" stopColor="#000000" />
                    </linearGradient>
                </defs>
                <g className="talking-avatar-jaw">
                    {stage ? (<>
                    <path d="M47.5 74 L53.5 74 L51.4 108 L50.5 114 L49.6 108 Z" fill="url(#thoth-beak-gold)" opacity="0.5" />
                    <path d="M49.6 76 L50.5 112 L51.4 76" fill="none" stroke="#e7c476" strokeWidth="0.25" opacity="0.45" />
                    </>) : (<>
                    <path d="M49.1 18.5 L52.3 18.5 L51.2 29.5 L50.7 30.6 L50.2 29.5 Z" fill="url(#thoth-beak-gold)" opacity="0.55" />
                    <path d="M50.2 19 L50.7 30.2 L51.2 19" fill="none" stroke="#e7c476" strokeWidth="0.12" opacity="0.4" />
                    </>)}
                </g>
                {stage ? <ellipse className="talking-avatar-seam" cx="50.5" cy="94" rx="1.6" ry="13" fill="#f6d98a" /> : <ellipse className="talking-avatar-seam" cx="50.7" cy="24.5" rx="1.15" ry="3.4" fill="#f6d98a" />}
            </svg>
            <div className="talking-avatar-ring" aria-hidden="true" />
            {(speaking || listening) && (
                <div className="talking-avatar-status" aria-hidden="true">
                    <span className="talking-avatar-bars"><i /><i /><i /><i /><i /></span>
                    <span>{listening && !speaking ? '🎙 Listening…' : '🗣 Thoth is speaking…'}</span>
                </div>
            )}
        </div>
    );
}
