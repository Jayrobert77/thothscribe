# Where Thoth gets better with what he already has (no new spend)
2026-12-21. Brain ~6.8/10, product ~7.2/10. Ranked by impact ÷ effort.

## Built in this bundle (+sharper-free, local, not deployed)
1. **Truncation guard that actually retries** — `truncated` was detected
   but not retryable, so "start with a brisk" shipped live. Now dangling
   words, unclosed code fences, and long prose with no terminal
   punctuation earn one corrective retry. (lib/selfcheck.js)
2. **Relevance-gated memory + prompt diet** — digest lines must match the
   current question or be an explicit remember/decision; everyday/short
   asks use lean memory (4 recent turns, 700-char digest cap). Less
   steering, fewer tokens, faster, less quota per answer. (lib/memory.js)
3. **Cache canonicalization** — "What is the capital of France?" and
   "capital of France" now share one entry; TTL 30m→2h, 300 entries.
   Personal/current/creative still never cached. (lib/answer-cache.js)
4. **Eval regressions** — the brisk truncation, cache sharing, and memory
   gating are permanent eval cases (28/28). (lib/eval.js)

## Next, still no spend (ranked)
5. **Feedback loop** — thumbs up/down per answer stored in R2, counts in
   back office; bad answers become eval cases. Needs UI + endpoint.
6. **First-run starter chips by goal** — registration goal → 3 tappable
   first tasks, so new users succeed in 30 seconds.
7. **Voice-to-action** — transcript → Mission/task draft in one tap
   (transcribe route exists; wire the handoff).
8. **Document intelligence v2** — PDF/CSV paste → table extraction +
   actions in Mission Control (deterministic, zero quota).
9. **Follow-up due board** — Mission queue due dates surfaced on open;
   no push infra needed.
10. **Search answer shaping** — Herald/Judge: claim-by-claim citations,
    disagreement flag when sources conflict.
11. **Password reset** — needs a sending route; honest gate, do not fake.
12. **Owner trust dashboard** — brain named per answer, cache hit rate,
    self-check retry rate from existing meta. Companies buy measured.

## Not no-spend (Jay's calls, already known)
Workers Paid active (freeze ceiling), Groq free key paste, Stripe test
purchase, Google OAuth app, repo-private decision. Code cannot do these.
