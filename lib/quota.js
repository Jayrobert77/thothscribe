// Quota guardrails (Jay 2026-12-20: "I don't wanna run out of the free
// subscription"). Free allowances audited 2026-12-20:
// - Workers AI: 10,000 Neurons/day shared across ALL models incl.
//   voice (Aura ~1,364 Neurons/1k chars) and FLUX renders; resets
//   00:00 UTC (4pm Pacific). Workers Paid $5/mo keeps the 10k free
//   then bills $0.011/1k Neurons — the wall becomes a meter.
// - KV free: 1,000 writes/deletes/lists per day each. Writes already
//   go to R2 (lib/kv.js); list() still merged legacy KV every call.
// - Gemini free: 3.8 Flash ~20 req/day per project (the 429 wall Jay
//   kept hitting); Flash-Lite ~500/day. Ordinary work now runs Lite,
//   premium Flash is reserved (see geminiModelFor in lib/brain.js).
// - Brave Search: no free plan; $5 credit/month ≈ 1,000 searches on
//   the Search plan, then $5/1,000 if prepaid/auto-reload allows it.
//   Soft cap below keeps Thoth inside the credit; keyless fallback
//   answers after the cap. Jay should also set Brave prepaid/auto-
//   reload to $0 so the card can never be charged (docs/QUOTA-GUARDRAILS.md).
// - Groq free (optional key): cut Dec 2026 to ~10 req/min, 100/day,
//   200k tokens/day per chat model, org-wide. Still the best free add.
//
// Counters here are per-isolate soft guards (same honesty as the
// existing per-IP buckets): they stop casual burn and runaway loops,
// they are not a billing meter. Hard stops live in each provider
// dashboard (Workers Paid spend limit, Brave $0 prepaid, Groq free).

export const QUOTA_CAPS = {
    bravePerDay: 25, // ~750/mo, inside the ~1,000/mo credit
    ensemblePerHour: 4,
    voicePublicPerHour: 15,
    voiceOwnerPerHour: 180,
    renderPublicFramesPerHour: 6,
    renderOwnerFramesPerHour: 36,
    generatePublicPerHour: 20
};

const dayCounters = new Map(); // name -> {day, count}
export function utcDay(now = Date.now()) {
    return new Date(now).toISOString().slice(0, 10);
}
// Returns true when this call is within the daily soft cap (and counts
// it), false when the cap is already reached (does not count).
export function dailyBudgetOk(name, cap, now = Date.now()) {
    const day = utcDay(now);
    const entry = dayCounters.get(name);
    if (!entry || entry.day !== day) {
        dayCounters.set(name, { day, count: 1 });
        return cap >= 1;
    }
    if (entry.count >= cap) return false;
    entry.count += 1;
    return true;
}
export function dailyBudgetUsed(name, now = Date.now()) {
    const entry = dayCounters.get(name);
    return entry && entry.day === utcDay(now) ? entry.count : 0;
}
export function resetQuotaCounters() { dayCounters.clear(); }

export function quotaHealth(env = {}) {
    return {
        enabled: true,
        caps: {
            bravePerDay: Number(env.THOTH_BRAVE_DAILY_CAP) || QUOTA_CAPS.bravePerDay,
            ensemblePerHour: Number(env.THOTH_ENSEMBLE_HOURLY_CAP) || QUOTA_CAPS.ensemblePerHour,
            voicePublicPerHour: QUOTA_CAPS.voicePublicPerHour,
            renderPublicFramesPerHour: QUOTA_CAPS.renderPublicFramesPerHour,
            generatePublicPerHour: Number(env.THOTH_RATE_LIMIT_PER_HOUR) || QUOTA_CAPS.generatePublicPerHour
        },
        braveUsedTodayThisIsolate: dailyBudgetUsed('brave'),
        allowances: {
            workersAiNeuronsPerDay: 10000,
            kvWritesPerDayFree: 1000,
            geminiFlashFreePerDay: 20,
            geminiFlashLiteFreePerDay: 500,
            braveCreditSearchesPerMonth: 1000
        },
        note: 'Soft per-isolate guards keep Thoth inside free allowances; hard stops: Workers Paid spend limit, Brave prepaid $0, Groq free plan. See docs/QUOTA-GUARDRAILS.md'
    };
}
