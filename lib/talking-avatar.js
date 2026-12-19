// Talking-avatar mouth math (Jay, 2026-12-18): Thoth's beak/jaw must move
// with his actual voice. Pure helpers so the sync logic is unit-testable;
// the component (components/talking-avatar.jsx) drives CSS variables from
// a WebAudio AnalyserNode fed by the TTS playback chain, and falls back to
// a syllable-like animation when no analyser signal exists (browser
// speechSynthesis exposes no audio stream to analyse).

export const clamp01 = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

// RMS level 0..1 from an AnalyserNode time-domain byte buffer (128 = silence).
export function rmsLevel(bytes) {
    if (!bytes || !bytes.length) return 0;
    let sum = 0;
    for (let i = 0; i < bytes.length; i++) {
        const d = (bytes[i] - 128) / 128;
        sum += d * d;
    }
    return clamp01(Math.sqrt(sum / bytes.length));
}

// Map raw voice level to mouth opening: noise gate below speech, then a
// perceptual curve so quiet syllables still visibly move the beak and loud
// peaks open it fully without pinning it open.
export function mouthFromLevel(level) {
    const gated = clamp01((clamp01(level) - 0.015) / 0.22);
    return clamp01(Math.pow(gated, 0.65));
}

// Attack fast, release slower — like a real jaw. dtMs keeps it frame-rate
// independent.
export function smoothMouth(prev, target, dtMs = 16) {
    const rate = target > prev ? 0.55 : 0.18;
    const k = 1 - Math.pow(1 - rate, Math.max(0.25, dtMs / 16.7));
    return clamp01(prev + (target - prev) * k);
}

// Fallback when there is no analyser (browser TTS, or audio element that
// could not be routed): layered sines at syllable-ish rates with pauses,
// deterministic in t so it never looks like random jitter. Returns 0..1.
export function fallbackMouthLevel(tMs) {
    const t = Math.max(0, tMs) / 1000;
    const syllable = Math.abs(Math.sin(t * 11.3)) * 0.55 + Math.abs(Math.sin(t * 5.7 + 1.3)) * 0.45;
    const phrase = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.9 + 0.4)); // breaths/pauses
    const gate = Math.sin(t * 1.7) > -0.92 ? 1 : 0.08; // occasional closed beat
    return clamp01(syllable * phrase * gate);
}

// Is the analyser feed fresh enough to trust over the fallback?
export function analyserFresh(lastAtMs, nowMs, maxAgeMs = 180) {
    return Number.isFinite(lastAtMs) && lastAtMs > 0 && nowMs - lastAtMs <= maxAgeMs;
}
