# Deploy 56 — voice outcomes

Jay: "Fix voice outcomes sound."

Audit findings:
- Replies were truncated: client sent 500 chars, server cut at 400 mid-word,
  browser fallback cut at 1,200. Long answers never finished speaking.
- `playAudioElement` was called but never defined, so the HTML-audio
  fallback threw into browser voice.
- No loudness normalization; dry gain 0.92 + heavy reverb made Aura quiet/muddy.
- Aura shares exhausted Neurons; provider failure must fall back to full
  chunked browser speech, not silence.
- Overlapping speak calls could race; speechSynthesis was not primed in-gesture.

Fix:
- `lib/voice-output.js`: sentence chunking (360 server / 220 browser),
  clean speech text, peak/RMS normalization gain, error classification.
- Page: sequential chunk playback, defined full-volume audio-element player,
  normalized WebAudio chain with limiter + light reverb, silent-audio
  detection, generation cancellation, speech priming, voiceschanged wait,
  utterance retention, Chrome resume keepalive.
- Voice route: sentence-safe chunk contract, empty-audio rejection,
  model/speaker headers, classified quota code (429) for honest fallback.
- Health: `+voice-outcomes`, readiness.voice.

Verification before deploy: tests 251/251, next build clean, OpenNext build
clean, wrangler dry-run bundle contains voice-outcomes, secret scan 0 hits.
Deploy forecast 4–6 approval cards (GitHub staging, fetch worker, main,
cleanup), up to ~8 with one fix cycle. Preserve every secret_text binding
including Thoth, Thoth_scribe_, THOTH_OWNER_KEY, Brave keys; AI/KV/R2/
ASSETS/WORKER_SELF_REFERENCE; SEARCH_PROVIDER=brave, THOTH_R2_ENABLED=1.
After deploy: health ends +voice-outcomes, owner alias/Gemini/Brave/R2
intact, one budgeted /api/voice probe naming provider result (Aura audio
bytes/non-silent if Neurons allow, else classified quota + browser fallback
is the honest outcome), Jay phone verdict on loudness/completeness.
