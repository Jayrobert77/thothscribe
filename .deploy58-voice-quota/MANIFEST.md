# Deploy 58 — voice quota consistency

Probe after deploy57 proved: greeting Aura zeus cache hit, novel reply
429 quota -> browser. Fix: voice route records Aura exhaustion in R2
voice-state/aura-quota.json until next 00:00 UTC reset; while active,
cache hits also return 429 browser fallback, so opening and replies use
the same browser voice (profile rate 0.95/pitch 0.85, session-locked).
Successful synthesis clears state; after Neuron reset both return to
Aura zeus automatically. Workers Paid makes zeus permanent.
Tests 254/254, build clean, health +voice-quota-consistency.
Forecast ~6 cards (push, fetch, main, probe reuse, cleanup incl.
deploy57 staging/probe). Preserve all secret_text + bindings/vars.
Verify: health marker, probe greeting+reply both 429 browser after flag
sets (first reply sets it), owner/Gemini/Brave/R2 intact, Jay phone
opening vs reply same voice.
