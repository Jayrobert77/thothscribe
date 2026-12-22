// Voice-output helpers: complete spoken replies, no mid-word truncation.
export const VOICE_CHUNK_CHARS = 360;
export const BROWSER_CHUNK_CHARS = 220;
export const MAX_SPOKEN_CHARS = 2400;

// ONE voice for Thoth (Jay, 2026-12-21): the opening greeting and every
// reply — chat, council agent, Inventor, Talk — speak through this exact
// profile. Council agents keep distinct pictures/motion, but their old
// per-agent playback rates (0.89-1.04) changed pitch/speed away from the
// opening, so speech no longer accepts a rate at all.
export const THOTH_VOICE_PROFILE = Object.freeze({
  id: 'opening-zeus',
  model: '@cf/deepgram/aura-1',
  speaker: 'zeus',
  rate: 0.95,
  pitch: 0.85,
  volume: 1,
  appliesTo: 'opening greeting and every reply'
});

export function cleanForSpeech(text, maxChars = MAX_SPOKEN_CHARS) {
  let out = String(text || '')
    .replace(/\n\nSources:[\s\S]*$/i, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[#*_`>𓂀]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (out.length <= maxChars) return out;
  const cut = out.slice(0, maxChars);
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (sentence > maxChars * 0.55) return cut.slice(0, sentence + 1).trim();
  const word = cut.lastIndexOf(' ');
  return `${cut.slice(0, word > 0 ? word : maxChars).trim()}…`;
}

export function chunkForSpeech(text, maxChars = VOICE_CHUNK_CHARS) {
  const clean = cleanForSpeech(text);
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [clean];
  const chunks = [];
  let current = '';
  const push = () => { if (current.trim()) chunks.push(current.trim()); current = ''; };
  for (const raw of sentences) {
    let sentence = raw.trim();
    while (sentence.length > maxChars) {
      if (current) push();
      const cut = sentence.slice(0, maxChars);
      const at = Math.max(cut.lastIndexOf(', '), cut.lastIndexOf('; '), cut.lastIndexOf(' '));
      const end = at > maxChars * 0.5 ? at + 1 : maxChars;
      chunks.push(sentence.slice(0, end).trim());
      sentence = sentence.slice(end).trim();
    }
    if (!sentence) continue;
    if (current && current.length + 1 + sentence.length > maxChars) push();
    current = current ? `${current} ${sentence}` : sentence;
  }
  push();
  return chunks;
}

// Loudness normalization for decoded Aura audio. Target a strong but
// non-clipping peak; quiet TTS gets lifted, loud TTS is not boosted.
export function normalizationGain(peak, rms) {
  const p = Number(peak) || 0;
  const r = Number(rms) || 0;
  if (p <= 0.001 || r <= 0.0005) return 1;
  const byPeak = 0.92 / p;
  const byRms = 0.20 / r;
  return Math.max(0.65, Math.min(2.4, byPeak, byRms));
}

export function classifyVoiceError(error) {
  const msg = String(error?.message || error || '');
  if (/4006|neurons|daily free allocation|quota|rate.?limit|429/i.test(msg)) return 'quota_or_capacity';
  if (/workers paid|paid plan|5035/i.test(msg)) return 'paid_plan_required';
  if (/401|403|unauthori|permission/i.test(msg)) return 'auth';
  if (/timeout|aborted/i.test(msg)) return 'timeout';
  return 'provider_error';
}

export function voiceHealth(env = {}) {
  return {
    enabled: Boolean(env.AI),
    profile: THOTH_VOICE_PROFILE.id,
    appliesTo: THOTH_VOICE_PROFILE.appliesTo,
    rate: THOTH_VOICE_PROFILE.rate,
    pitch: THOTH_VOICE_PROFILE.pitch,
    model: env.THOTH_VOICE_MODEL || THOTH_VOICE_PROFILE.model,
    speaker: env.THOTH_VOICE_SPEAKER || THOTH_VOICE_PROFILE.speaker,
    chunkChars: VOICE_CHUNK_CHARS,
    maxSpokenChars: MAX_SPOKEN_CHARS,
    browserFallback: 'same opening profile: chunked speechSynthesis, one cached browser voice per session, rate 0.95, pitch 0.85, full volume; cached greeting also falls back while Aura quota is exhausted so opening and replies match',
    normalization: 'peak/RMS gain with compressor limiter',
    note: 'Aura shares the 10,000 free Neurons/day pool; when exhausted, browser voice carries the full chunked reply instead of silence/truncation.'
  };
}

// Same-voice quota consistency (Jay, 2026-12-21): the repeated greeting
// is served Aura zeus from voice cache even when Neurons are exhausted,
// while a novel reply 429s into browser voice — opening and response in
// two different voices. When a synthesis fails on quota, the voice route
// records exhaustion until the daily Neuron reset (00:00 UTC); while
// that state is active, cache hits fall back to browser too, so opening
// and replies match. After reset (or Workers Paid), Aura zeus carries
// both again automatically.
export function auraResetAt(now = Date.now()) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}
export function isAuraExhausted(state, now = Date.now()) {
  return Boolean(state && Number(state.exhaustedUntil) > now);
}
