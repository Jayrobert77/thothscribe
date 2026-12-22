# Deploy 53 — Inventor render fix + AI Horde fallback
Root cause live 2026-12-21: FLUX rejected seed (5006); prompt-only retry hit
4006 daily free Neuron allocation exhausted, masked behind seed error.
Fix: prompt-only FLUX, classify 5006/4006, UI shows provider detail,
AI Horde free community fallback (anonymous, NSFW off/censored) labelled
with real model. Tests 241/241, OpenNext build clean.
Package: 9 b64 parts, 31 trimmed assets, secret scan 0 credential hits.
Preserve secret_text incl Thoth, Thoth_scribe_, THOTH_OWNER_KEY, Brave keys
+ AI/KV/R2/ASSETS/WORKER_SELF_REFERENCE + SEARCH_PROVIDER=brave.
Verify health +render-fix-horde-fallback and actual about-bugs image.
