// Voice-output helpers: complete spoken replies, no mid-word truncation.
export const VOICE_CHUNK_CHARS = 360;
export const BROWSER_CHUNK_CHARS = 220;
export const MAX_SPOKEN_CHARS = 2400;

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
    model: env.THOTH_VOICE_MODEL || '@cf/deepgram/aura-1',
    speaker: env.THOTH_VOICE_SPEAKER || 'zeus',
    chunkChars: VOICE_CHUNK_CHARS,
    maxSpokenChars: MAX_SPOKEN_CHARS,
    browserFallback: 'chunked speechSynthesis at full volume',
    normalization: 'peak/RMS gain with compressor limiter',
    note: 'Aura shares the 10,000 free Neurons/day pool; when exhausted, browser voice carries the full chunked reply instead of silence/truncation.'
  };
}
