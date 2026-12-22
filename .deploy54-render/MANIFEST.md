# Deploy 54 — Pollinations fallback
Deploy53 live verified health, but AI Horde submit 403 IP timeout from
Cloudflare egress; 4006 also misclassified paid_plan_required.
Fix: quota classification before paid; Pollinations Classic Sana free
fallback first (1/45s/IP), AI Horde second. Tests 241/241, build clean.
Preserve all secret_text + bindings. Verify actual about-bugs image.
