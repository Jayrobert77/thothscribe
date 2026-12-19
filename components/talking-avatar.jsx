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
    // Plain black face (Jay, 2026-12-19): front office is just Thoth's
    // face, plain black like a real-life agent — no ornate video. He
    // breathes, blinks, sways, and his beak/jaw opens with the REAL
    // voice level (--mouth from the TTS analyser, same feed as stage).
    if (variant === 'plain' || variant === 'plain-bar') {
        const bar = variant === 'plain-bar';
        return (
            <div
                ref={rootRef}
                data-speaking="false"
                data-listening={listening ? 'true' : 'false'}
                data-testid="talking-avatar"
                data-variant={variant}
                className={`talking-avatar talking-avatar-plain ${bar ? 'talking-avatar-plain-bar' : ''}`}
                role="img"
                aria-label={speaking ? 'Thoth speaking to you — his beak moves with his voice' : listening ? 'Thoth listening to you' : 'Thoth, your living Codex'}
            >
                <svg className="thoth-plain-svg" viewBox="0 0 400 520" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
                    <defs>
                        <radialGradient id="thoth-plain-halo" cx="50%" cy="38%" r="55%">
                            <stop offset="0%" stopColor="#e7c476" stopOpacity="0.16" />
                            <stop offset="60%" stopColor="#e7c476" stopOpacity="0.04" />
                            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
                        </radialGradient>
                    </defs>
                    <rect width="400" height="520" fill="url(#thoth-plain-halo)" />
                    <g className="thoth-plain-body">
                        <path d="M36 520 C58 432 128 398 200 398 C272 398 342 432 364 520 Z" fill="#030304" stroke="rgba(231,196,118,.35)" strokeWidth="1.5" />
                        <path d="M118 118 C90 212 90 332 106 414 L152 414 C140 302 142 202 152 128 Z" fill="#050506" stroke="rgba(231,196,118,.3)" strokeWidth="1.5" />
                        <path d="M282 118 C310 212 310 332 294 414 L248 414 C260 302 258 202 248 128 Z" fill="#050506" stroke="rgba(231,196,118,.3)" strokeWidth="1.5" />
                        <g className="thoth-plain-head">
                            <ellipse cx="200" cy="178" rx="84" ry="108" fill="#050506" stroke="rgba(231,196,118,.55)" strokeWidth="2" />
                            <path d="M132 128 C160 92 240 92 268 128" fill="none" stroke="rgba(231,196,118,.5)" strokeWidth="2" />
                            <circle cx="200" cy="66" r="11" fill="#0a0a0b" stroke="#e7c476" strokeWidth="2" />
                            <circle className="thoth-plain-sun" cx="200" cy="66" r="4" fill="#f6d98a" />
                            <ellipse className="thoth-plain-eye" cx="163" cy="168" rx="14" ry="7.5" fill="#f6d98a" />
                            <ellipse className="thoth-plain-eye" cx="237" cy="168" rx="14" ry="7.5" fill="#f6d98a" />
                            <circle cx="163" cy="168" r="3" fill="#050506" />
                            <circle cx="237" cy="168" r="3" fill="#050506" />
                            <ellipse className="thoth-plain-mouthglow" cx="200" cy="252" rx="11" ry="26" fill="#f6d98a" />
                            <path d="M176 188 C187 252 194 312 200 358 C206 312 213 252 224 188 C211 201 189 201 176 188 Z" fill="#0a0a0b" stroke="rgba(231,196,118,.7)" strokeWidth="2" />
                            <g className="thoth-plain-jaw">
                                <path d="M185 204 C193 262 197 312 200 342 C203 312 207 262 215 204 C206 214 194 214 185 204 Z" fill="#111113" stroke="rgba(246,217,138,.8)" strokeWidth="1.5" />
                            </g>
                        </g>
                        <path d="M128 428 C168 452 232 452 272 428" fill="none" stroke="rgba(231,196,118,.45)" strokeWidth="2" />
                        <path d="M112 458 C160 488 240 488 288 458" fill="none" stroke="rgba(231,196,118,.25)" strokeWidth="2" />
                    </g>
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
