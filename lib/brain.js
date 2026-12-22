import { agentById } from './agent-council.js';
import { classifyEveryday } from './everyday.js';
// Thoth brain routing (free Workers AI tier).
//
// Model choices, from Cloudflare Workers AI pricing (checked 2026-12-15):
// - Deep: @cf/openai/gpt-oss-120b — strongest free brain we have; also
//   Neuron-cheap for its class (31,818 in / 68,182 out Neurons per 1M
//   tokens) vs Llama 3.3 70B fp8-fast (26,668 / 204,805 — output costs
//   ~3x more Neurons), so gpt-oss-120b stays the deep brain.
// - Fast: @cf/openai/gpt-oss-20b — same family as deep (same response
//   shape/streaming), much quicker to first token; plenty for simple
//   questions, greetings, short advice. (Qwen3-30B was tried first and
//   returned reasoning-only/empty content live, falling back to demo.)
// Routing simple questions to the fast model saves the shared 10,000
// free Neurons/day for work that needs depth (agent plans, day plans,
// chapters, complex counsel) and cuts perceived hesitation.
// Overrides: THOTH_WORKERS_AI_MODEL (deep), THOTH_FAST_MODEL (fast).
// Jay's pasted wrangler component (2026-12-19) used plain MODEL=
// @cf/meta/llama-3.3-70b-instruct-fp8-fast + SEARCH_PROVIDER + KV
// OUTLINE. Integrated as aliases only: MODEL is honoured if set in
// Cloudflare vars, but default stays gpt-oss-120b (Llama output is
// ~3x the Neurons, see above) and Gemini remains primary.
// A paid model could slot in later as an optional tier above deep;
// the goal is Thoth's own stack reaching that level without it.

export const DEEP_MODEL = '@cf/openai/gpt-oss-120b';
export const FAST_MODEL = '@cf/openai/gpt-oss-20b';
// Optional paid deep-brain switch (e.g. Kimi on Workers Paid):
// code-ready, OFF by default, and NOT required — the plan is to grow
// Thoth's own stack (routing, memory, tools, evals, persona) to that
// level. Flip THOTH_KIMI_ENABLED=1 only if Jay ever chooses a paid
// model; free behavior is unchanged until then.
// Verified 2026-12-17 (Cloudflare changelog 2026-07-28): Kimi K2.6 and
// K2.7-Code require Workers Paid ($5/mo, still incl. 10k free
// Neurons/day; $0.95/$4.00 per 1M in/out tokens) — there is no free
// Kimi route, so Gemini Flash (Jay's key) + free Workers AI stays the
// chosen brain until Jay decides otherwise.
export const KIMI_MODEL = '@cf/moonshotai/kimi-k2.7-code';
// Beast tier (tested live 2026-12-16): Qwen3.8-27B solved hard reasoning
// correctly in 4.6s vs Llama 4 Scout 10s; Gemma 4 returned empty content
// shape; DeepSeek R1 distill is retired (410). Qwen output Neurons are
// ~4x gpt-oss-120b, so beast is reserved for hard code/math/reasoning.
export const BEAST_MODEL = '@cf/qwen/qwen3.8-27b';
// More free Workers AI brains (Jay 2026-12-20, Kimi is paid-gated):
// same 10k Neurons/day pool, better routing per job. GLM-4.7-Flash is
// the cheap everyday fallback; Gemma/Mistral/Scout/Coder join ensemble
// and specialist routes. Full roster: lib/free-brains.js.
export const EVERYDAY_MODEL = '@cf/zai-org/glm-4.7-flash';
export const GEMMA_MODEL = '@cf/google/gemma-4-26b-a4b-it';
export const MISTRAL_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct';
export const SCOUT_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
export const CODER_MODEL = '@cf/qwen/qwen2.5-coder-32b-instruct';
// Gemini Flash (Jay's Google key as Cloudflare secret GEMINI_API_KEY,
// never in code/chat): primary deep brain when configured, free
// Workers AI fallback always. Model overridable via GEMINI_MODEL.
export const GEMINI_MODEL = 'gemini-3.8-flash';
// Quota guardrail (2026-12-20): free Gemini 3.8 Flash is ~20 req/day
// per project — that was the 429 wall. Flash-Lite free is ~500/day,
// so ordinary work runs Lite and premium Flash is reserved for
// creative/beast work. GEMINI_MODEL env override still wins for all;
// THOTH_GEMINI_LITE_MODEL overrides the Lite id.
export const GEMINI_LITE_MODEL = 'gemini-3.5-flash-lite';
export function geminiModelFor(env = {}, { premium = false } = {}) {
    if (env.GEMINI_MODEL) return env.GEMINI_MODEL;
    return premium ? GEMINI_MODEL : (env.THOTH_GEMINI_LITE_MODEL || GEMINI_LITE_MODEL);
}
// Jay saved his Gemini key in Cloudflare under the secret name "Thoth"
// (2026-12-18 screenshot: Production Secret, correct worker). Accept that
// alias so he never has to re-paste or rename in the dashboard; the
// canonical GEMINI_API_KEY name still wins if both exist.
export function geminiKey(env = {}) {
    return env.GEMINI_API_KEY || env.Thoth || '';
}
// Speed tune (2026-12-18): gemini-3.8-flash defaults to MEDIUM thinking
// (supported: LOW/MEDIUM/HIGH; MINIMAL errors) and the first live deep
// reply took ~105s. Map Thoth's reasoning effort onto thinking levels so
// ordinary deep chat/agent/day work thinks LOW (fast) and only hard
// beast-tier reasoning keeps MEDIUM. THOTH_GEMINI_THINKING overrides.
export function geminiThinkingLevel(reasoningEffort = 'low', env = {}) {
    const override = String(env.THOTH_GEMINI_THINKING || '').toUpperCase();
    if (['LOW', 'MEDIUM', 'HIGH'].includes(override)) return override;
    return reasoningEffort === 'medium' || reasoningEffort === 'high' ? 'MEDIUM' : 'LOW';
}
export function geminiGenerationConfig(maxTokens = 1000, reasoningEffort = 'low', env = {}) {
    return {
        maxOutputTokens: maxTokens,
        thinkingConfig: { thinkingLevel: geminiThinkingLevel(reasoningEffort, env) }
    };
}
// Launch-night snappy fix (2026-12-18): even at LOW thinking, live deep
// and agent probes hit the 60s Gemini timeout and seekers waited ~63s
// for the fallback. Gemini stays primary for conversation and creative
// work, but on a short deadline so a slow Gemini hands off fast instead
// of hanging the seeker. Agent actions are structured plumbing the free
// deep brain already does reliably in seconds, so they skip Gemini and
// act immediately; fast-tier questions already skip it too.
export const GEMINI_DEADLINE_MS = 12000;
export const GEMINI_STREAM_FIRST_DELTA_MS = 8000;
export const GEMINI_STREAM_DEADLINE_MS = 30000;
// Route-aware deadline: conversation hands off fast, long-form
// creation gets longer, structured work skips Gemini entirely.
export function geminiDeadlineMs(input, route) {
    const mode = input?.mode || 'speak';
    if (mode === 'outline' || mode === 'chapter' || mode === 'alchemist') return 25000;
    if (route?.tier === 'beast') return 20000;
    return GEMINI_DEADLINE_MS;
}
// 429 circuit breaker (critique 2026-12-18): Gemini was quota-failing
// on every deep call and each seeker paid the deadline before the
// free fallback answered. After a quota/capacity failure, skip
// Gemini for a cooldown (per isolate) and go straight to Workers AI;
// health/fallbackReasons still report honestly why.
export const GEMINI_COOLDOWN_MS = 10 * 60 * 1000;
let geminiCooldownUntil = 0;
export function noteGeminiFailure(reason, now = Date.now()) {
    const kind = typeof reason === 'string' ? reason : reason?.kind || '';
    if (/quota|capacity|429|rate/i.test(kind)) geminiCooldownUntil = now + GEMINI_COOLDOWN_MS;
    return geminiCooldownUntil;
}
export function geminiInCooldown(now = Date.now()) { return now < geminiCooldownUntil; }
export function resetGeminiCooldown() { geminiCooldownUntil = 0; }
// Workers AI circuit breaker (audit 2026-12-19): live probes returned
// paid_plan_required/quota on every Workers call, yet each request still
// paid ensemble + stream + retry attempts before demo. After a paid/quota
// failure skip Workers for a cooldown and go straight to Gemini rescue.
export const WORKERS_COOLDOWN_MS = 10 * 60 * 1000;
let workersCooldownUntil = 0;
export function noteWorkersFailure(reason, now = Date.now()) {
    const kind = typeof reason === 'string' ? reason : reason?.code || reason?.kind || '';
    if (/paid|quota|capacity|429|rate|allowance/i.test(kind)) workersCooldownUntil = now + WORKERS_COOLDOWN_MS;
    return workersCooldownUntil;
}
export function workersInCooldown(now = Date.now()) { return now < workersCooldownUntil; }
export function resetWorkersCooldown() { workersCooldownUntil = 0; }
export function geminiFirst(input, route, now = Date.now()) {
    if (!route || route.tier === 'fast') return false;
    if (input?.mode === 'agent' || input?.mode === 'organize_day') return false;
    if (geminiInCooldown(now)) return false;
    return true;
}
const HARD_HINTS = /\b(code|debug|function|algorithm|proof|theorem|equation|calculate|logic|reason|step[- ]by[- ]step|optimi[sz]e|refactor|sql|regex|probability|integral|derivative)\b/i;

export function deepModel(env = {}) {
    if (env.THOTH_KIMI_ENABLED === '1' || env.THOTH_KIMI_ENABLED === 'true') {
        return env.THOTH_DEEP_MODEL || KIMI_MODEL;
    }
    return env.THOTH_WORKERS_AI_MODEL || (String(env.MODEL||'').startsWith('@cf/') ? env.MODEL : DEEP_MODEL);
}

const COMPLEX_HINTS = /\b(who are you|what can you do|codex|character|plan|strategy|strategise|strategize|compare|analy[sz]e|why|how should|business|marketing|pricing|budget|invest|legal|medical|diagnos|outline|chapter|write|draft|code|debug|geometry|mathematics|golden ratio|sacred|tesla|invent|proof|calculate|design|launch|organize|organise|decision|relationship|negotiat|step[- ]by[- ]step|in depth|deep|explain.*(detail|fully))\b/i;

export function complexityScore(input) {
    const message = input?.message || '';
    let score = 0;
    if (message.length > 280) score += 2;
    else if (message.length > 140) score += 1;
    if (COMPLEX_HINTS.test(message)) score += 2;
    if ((message.match(/\?/g) || []).length >= 2) score += 1;
    if (input?.webResults?.length) score += 2; // synthesising sources needs depth
    if (input?.chamber && input.chamber !== 'speak') score += 1;
    return score;
}

// Returns { tier, model, maxTokens, temperature, reasoningEffort, reason }
// Council specialty routing (Jay 2026-12-20): the active specialist sets
// the brain — Herald/Prime fast, Scribe/Inventor creative-deep,
// Alchemist/Geometer beast, the rest deep. Structured/creative modes
// keep their proven routes above the specialty.
export function pickRoute(input, env = {}) {
    const deep = deepModel(env);
    const fast = env.THOTH_FAST_MODEL || FAST_MODEL;
    const mode = input?.mode || 'speak';
    const structured = mode === 'agent' || mode === 'organize_day';
    const creative = mode === 'outline' || mode === 'chapter' || mode === 'alchemist';

    if (structured) {
        return { tier: 'deep', model: deep, maxTokens: 1600, temperature: 0.2, reasoningEffort: 'low', reason: `${mode} needs reliable structured JSON` };
    }
    if (creative) {
        return { tier: 'deep', model: deep, maxTokens: 1600, temperature: 0.75, reasoningEffort: 'low', reason: `${mode} is long-form creation` };
    }
    // Council specialty brain (speak mode): fast specialists stay fast
    // even on complex wording — speed is their job (Herald search
    // synthesis is short + cited, Prime is small tasks).
    const specialist = agentById(input?.agentId);
    if (specialist) {
        const tight0 = /\b(one|a single|1)\s+sentence\b/i.test(input?.message || '');
        const base = { agentId: specialist.id, specialty: specialist.specialty };
        if (specialist.route.brain === 'fast') {
            return { ...base, tier: 'fast', model: fast, maxTokens: tight0 ? 512 : 650, temperature: 0.25, reasoningEffort: 'low', reason: `${specialist.name} specialty: ${specialist.specialty} (fast)` };
        }
        if (specialist.route.brain === 'creative') {
            return { ...base, tier: 'deep', model: deep, maxTokens: 1600, temperature: 0.8, reasoningEffort: 'low', reason: `${specialist.name} specialty: ${specialist.specialty} (creative)` };
        }
        if (specialist.route.brain === 'beast') {
            return { ...base, tier: 'beast', model: env.THOTH_BEAST_MODEL || BEAST_MODEL, maxTokens: 1400, temperature: 0.3, reasoningEffort: 'medium', reason: `${specialist.name} specialty: ${specialist.specialty} (beast)` };
        }
        return { ...base, tier: 'deep', model: deep, maxTokens: tight0 ? 512 : 1000, temperature: 0.45, reasoningEffort: 'low', reason: `${specialist.name} specialty: ${specialist.specialty} (deep)` };
    }
    // Everyday-first (Jay 2026-12-20): real-life jobs get a brain sized
    // to the job, not lore routing. Money/day/work/decision = deep
    // (Gemini first when configured); quick food/current/general = fast.
    const everyday = classifyEveryday(input?.message || '');
    const hardFirst = complexityScore(input) >= 3 && HARD_HINTS.test(input?.message || '');
    if (!hardFirst && everyday.everyday && everyday.kind !== 'general') {
        const tightE = /\b(one|a single|1)\s+sentence\b/i.test(input?.message || '');
        if (everyday.brain === 'fast') {
            return { tier: 'fast', model: fast, maxTokens: tightE ? 512 : 700, temperature: 0.35, reasoningEffort: 'low', everyday: everyday.kind, reason: `everyday ${everyday.label} (fast)` };
        }
        return { tier: 'deep', model: deep, maxTokens: tightE ? 512 : 1100, temperature: 0.45, reasoningEffort: 'low', everyday: everyday.kind, reason: `everyday ${everyday.label} (deep)` };
    }
    // speak
    const score = complexityScore(input);
    if (score >= 3 && HARD_HINTS.test(input?.message || '')) {
        return { tier: 'beast', model: env.THOTH_BEAST_MODEL || BEAST_MODEL, maxTokens: 1400, temperature: 0.3, reasoningEffort: 'medium', reason: `hard reasoning/code (score ${score})` };
    }
    const msg = input?.message || '';
    const tight = /\b(one|a single|1)\s+sentence\b/i.test(msg);
    const factual = /\b(why|what is|what does|how does|explain|difference between|define)\b/i.test(msg) && !/\b(story|poem|scene|character|chapter)\b/i.test(msg);
    if (score >= 2) {
        return { tier: 'deep', model: deep, maxTokens: tight ? 512 : 800, temperature: factual ? 0.3 : 0.6, reasoningEffort: score >= 4 ? 'medium' : 'low', reason: `complex question (score ${score})` };
    }
    return { tier: 'fast', model: fast, maxTokens: tight ? 512 : 700, temperature: factual ? 0.3 : 0.6, reasoningEffort: 'low', reason: `simple question (score ${score})` };
}

// One Workers AI SSE frame payload -> text delta. Native models emit
// {"response":"..."}; OpenAI-compatible ones emit choices[0].delta.content
// (gpt-oss may also send reasoning deltas — those are NOT shown to seekers).
export function sseDeltaText(payload) {
    if (!payload || payload === '[DONE]') return '';
    try {
        const data = JSON.parse(payload);
        if (typeof data.response === 'string') return data.response;
        const delta = data.choices?.[0]?.delta;
        if (typeof delta?.content === 'string') return delta.content;
        if (typeof data.output_text === 'string') return data.output_text;
        return '';
    } catch {
        return '';
    }
}

// Split finished text into word-group chunks for graceful demo/fallback
// streaming, so the seeker still sees words arrive instead of a block.
export function chunkText(text, wordsPerChunk = 6) {
    const words = (text || '').split(/(?<=\s)/);
    const chunks = [];
    for (let i = 0; i < words.length; i += wordsPerChunk) {
        chunks.push(words.slice(i, i + wordsPerChunk).join(''));
    }
    return chunks.filter(Boolean);
}
