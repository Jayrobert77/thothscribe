# Deploy 57 — same voice opening and replies

Jay: "change the voice of the response to the same voice that is at the opening."

Audit:
- Opening greeting and replies already shared speakAloud -> /api/voice
  (Aura zeus) with browser fallback, BUT replies passed per-agent rates
  (0.89-1.04; Inventor 0.98) vs opening 0.95. Server playbackRate and
  browser rate both shifted pitch/speed away from the opening.
- Browser fallback re-picked its voice every call; a voiceschanged /
  list-order change could swap voices mid-session.
- If the opening used browser fallback, a later reply could jump to
  Aura mid-session (and vice versa the cached greeting can be Aura
  while a novel reply hits exhausted Neurons and falls back).

Fix:
- lib/voice-output.js THOTH_VOICE_PROFILE (opening-zeus): Aura-1,
  speaker zeus, rate 0.95, pitch 0.85, volume 1 — opening + every reply.
- Page speech accepts no rate at all; council/Inventor/chat/Talk all
  use the profile for server playbackRate and browser utterance.
- Exact browser voice object cached per session; session source lock:
  opening browser fallback => replies stay on that same browser voice.
- Voice route defaults from the profile, X-Thoth-Voice-Profile header.
- Health +same-voice, readiness.voice profile/rate/pitch/appliesTo.

Honest limit: if the greeting is served Aura from voice cache while
Neurons are exhausted, a novel reply still falls back to browser voice
that session (then locks there). Same zeus for arbitrary replies during
exhaustion needs Neuron reset (4pm Pacific) or Workers Paid active.

Verification: tests 253/253, next build clean. Deploy forecast 4-6
approval cards, up to ~8 with one fix cycle. Preserve every secret_text
binding incl. Thoth, Thoth_scribe_, THOTH_OWNER_KEY, Brave keys;
AI/KV/R2/ASSETS/WORKER_SELF_REFERENCE; SEARCH_PROVIDER=brave,
THOTH_R2_ENABLED=1. After deploy: health ends +same-voice, voice profile
opening-zeus/zeus/0.95, owner alias/Gemini/Brave/R2 intact, one budgeted
voice probe (greeting vs reply phrase: same speaker/profile headers or
classified quota), Jay phone verdict opening vs reply same voice.

## DEPLOYED 2026-12-21 ~18:41 PST (deploy57)
GitHub push cb0dc9e, fetch worker, 11 parts staged, main deploy
(2 assets uploaded). Health ends +same-voice; readiness.voice profile
opening-zeus, zeus, rate 0.95, pitch 0.85; owner alias/Gemini/Brave/R2
intact. Voice probe (service binding): greeting 200 Aura zeus cache hit
45,610 bytes profile opening-zeus; novel reply 429 quota_or_capacity
browser fallback. Root mismatch confirmed live: cached greeting zeus vs
novel reply browser while Neurons exhausted. Deploy58 adds quota-state
consistency so both match (browser tonight, zeus after reset/Paid).
