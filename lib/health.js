// Brain health + honest fallback reasons (8.6 companion, 2026-12-17).
//
// Why: on 2026-12-16 evening the live brain returned demo replies and
// nobody could tell whether Jay's Gemini key was missing, rejected, or
// the free Workers AI allowance was simply used up — every catch block
// swallowed the reason. This module classifies brain failures into
// safe, secret-free codes and builds the seeker-facing warning, and
// reports configuration health (booleans only, never key values) so
// /api/health can answer "is the Gemini key in Cloudflare yet?" with
// zero Neuron/KV cost.
import { DEEP_MODEL, FAST_MODEL, BEAST_MODEL, GEMINI_MODEL, KIMI_MODEL, deepModel, geminiKey } from './brain.js';
import { searchHealth } from './search.js';
import { googleOAuthStatus } from './google-oauth.js';
import { checkoutStatus } from './checkout.js';
import { vaultStatus } from './vault.js';
import { TOOL_NAMES, MAX_TOOL_STEPS } from './tool-loop.js';
import { ensembleHealth } from './ensemble.js';
import { ownerEmails, ownerEmailsSource, OWNER_EMAILS_ALIAS } from './owner-emails.js';
import { councilHealth } from './agent-council.js';
import { renderHealth } from './render.js';
import { freeBrainsHealth } from './free-brains.js';
import { keeperHealth } from './keeper.js';
import { quotaHealth } from './quota.js';
import { missionHealth } from './mission.js';
import { agentWorkflowHealth } from './agent-workflow.js';
import { thinkHealth } from './think.js';
import { evalHealth } from './eval.js';
import { cacheStats } from './answer-cache.js';
import { geminiModelFor, GEMINI_LITE_MODEL } from './brain.js';
import { voiceHealth } from './voice-output.js';

export const THOTH_VERSION = '8.6-selfcheck+kv-guard+health+ics-import+gemini-alias+speed-tune+persona+roadmap9-readiness+conversation-memory+talking-avatar+stream-fix+security-headers+js-sandbox+r2-vault+prompt-routing+vault-ui+auto-voice+css-mime+decimal-fix+talk-timeout+tool-loop+clean-stage+plain-face+owner-office+config-aliases+outline-agent+multi-brain-ensemble+audit-fix-r2-store+gemini-rescue+account-r2+gemini45+resting-fallback+agent-search-routing+owner-unlimited+owner-emails-alias+httponly-session+agent-council+agent-specialties+inventor-render+everyday-first+free-brains+keeper-everyday+quota-guardrails+mission-control+owner-httponly+warm-greeting+v2-think-eval-cache+checkout-plan-granting+agent-workflow+departments-goals+task-board+sharper-free+working-avatar+render-fix-horde-fallback+pollinations-fallback+top-bottom-audit+voice-outcomes+same-voice+voice-quota-consistency';

// Classify a brain-provider failure. Returns {provider, code, status?}.
// Codes: auth | paid_plan_required | quota_or_capacity |
// model_unavailable | timeout | network | provider_error | empty |
// unknown. Never includes error bodies or credentials.
export function classifyBrainError(err, provider) {
    const msg = String(err?.message || err || '');
    const statusMatch = msg.match(/\b(400|401|403|404|410|429|500|502|503|504)\b/);
    const status = Number(err?.status) || (statusMatch ? Number(statusMatch[1]) : undefined);
    const out = (code) => ({ provider, code, ...(status ? { status } : {}) });
    if (/5035|workers paid|paid plan/i.test(msg)) return out('paid_plan_required');
    if (status === 401 || status === 403 || /api[_ ]?key|unauthori[sz]ed|permission denied|invalid.*key/i.test(msg)) return out('auth');
    if (status === 429 || /quota|rate.?limit|neurons|allowance|out of capacity|\b3040\b|too many requests/i.test(msg)) return out('quota_or_capacity');
    if (status === 404 || status === 410 || /model.*(not found|retired|unavailable)/i.test(msg)) return out('model_unavailable');
    if (/timeout|timed out|aborted/i.test(msg)) return out('timeout');
    if (/fetch failed|network|econn|enotfound|socket/i.test(msg)) return out('network');
    if (status && status >= 500) return out('provider_error');
    return out('unknown');
}

export function emptyReason(provider) {
    return { provider, code: 'empty' };
}

const PHRASES = {
    'gemini:auth': 'the Gemini key was rejected — check the GEMINI_API_KEY secret in Cloudflare',
    'gemini:quota_or_capacity': 'Gemini hit its quota or rate limit',
    'gemini:model_unavailable': 'the configured Gemini model is unavailable',
    'gemini:empty': 'Gemini returned no text',
    'workers-ai:quota_or_capacity': "today's free brain allowance may be used up (it resets at 4pm Pacific)",
    'workers-ai:paid_plan_required': 'that model needs the Workers Paid plan',
    'workers-ai:auth': 'the free brain refused the request',
    'workers-ai:model_unavailable': 'the free brain model is unavailable',
    'workers-ai:empty': 'the free brain returned no text',
    'openai:auth': 'the OpenAI key was rejected',
    'openai:quota_or_capacity': 'OpenAI hit its quota or rate limit'
};

function phrase(reason) {
    return PHRASES[`${reason.provider}:${reason.code}`]
        || `${reason.provider} could not answer (${reason.code.replace(/_/g, ' ')})`;
}

// Seeker-facing warning for a demo/keyword fallback, naming the real
// classified reasons instead of a generic "brain is resting".
export function fallbackWarning(reasons, usedWhat) {
    const list = (reasons || []).filter(Boolean);
    if (!list.length) return `Thoth's live brain is resting; used ${usedWhat} instead.`;
    const seen = new Set();
    const parts = [];
    for (const r of list) {
        const p = phrase(r);
        if (!seen.has(p)) { seen.add(p); parts.push(p); }
    }
    return `Thoth's live brain is resting (${parts.join('; ')}); used ${usedWhat} instead.`;
}

// Configuration health for /api/health. Booleans and model names only —
// secret values are never read into the result.
export function brainHealth(env = {}) {
    const geminiConfigured = Boolean(geminiKey(env));
    const workersAiBinding = Boolean(env.AI);
    const kvBinding = Boolean(env.SIGNUPS || env.OUTLINE);
    const kimiEnabled = env.THOTH_KIMI_ENABLED === '1' || env.THOTH_KIMI_ENABLED === 'true';
    const status = geminiConfigured && workersAiBinding
        ? 'gemini-primary+free-fallback'
        : geminiConfigured
            ? 'gemini-only'
            : workersAiBinding
                ? 'free-only (Gemini key not in Cloudflare yet)'
                : 'no-live-brain';
    return {
        ok: geminiConfigured || workersAiBinding,
        version: THOTH_VERSION,
        status,
        gemini: { configured: geminiConfigured, model: geminiModelFor(env), premiumModel: env.GEMINI_MODEL || GEMINI_MODEL, liteModel: env.THOTH_GEMINI_LITE_MODEL || GEMINI_LITE_MODEL, note: 'Free 3.8 Flash ~20/day reserved for creative/beast/ensemble; Flash-Lite ~500/day carries ordinary work' },
        workersAi: {
            binding: workersAiBinding,
            models: {
                fast: env.THOTH_FAST_MODEL || FAST_MODEL,
                deep: deepModel(env),
                beast: env.THOTH_BEAST_MODEL || BEAST_MODEL
            },
            kimi: { enabled: kimiEnabled, model: KIMI_MODEL, note: 'Kimi K2.6/K2.7-Code require Workers Paid ($5/mo) since 2026-07-28; off unless Jay chooses it' }
        },
        storage: { kvBinding },
        readiness: {
            search: searchHealth(env),
            googleOAuth: (() => { const g = googleOAuthStatus(env); return { enabled: g.enabled, configured: g.configured, ready: g.ready, missing: g.missing, nextStep: g.nextStep }; })(),
            vault: vaultStatus(env),
            // emailsSource names only which secret supplied valid emails
            // ('canonical' THOTH_OWNER_EMAILS, or 'alias' Thoth_scribe_
            // when its value parses as email) — never the value itself.
            ownerAccess: { configured: String(env.THOTH_OWNER_KEY || '').trim().length >= 16 && ownerEmails(env).length > 0, emailsSource: ownerEmailsSource(env), plan: 'owner-unlimited', link: '/?owner=1', note: `Special owner link carries no secret; signed-in allowlisted email + owner key activate unlimited, no subscription. Email list read from THOTH_OWNER_EMAILS, or the ${OWNER_EMAILS_ALIAS} alias when its value is an email` },
            ownerOffice: { configured: String(env.THOTH_OWNER_KEY || '').trim().length >= 16, emailsConfigured: ownerEmails(env).length > 0, emailsSource: ownerEmailsSource(env), note: String(env.THOTH_OWNER_KEY || '').trim().length >= 16 ? 'Back office is configured; Jay unlocks it with his signed-in allowlisted account + owner key. Health never proves a live unlock.' : 'Back office is locked until Jay sets THOTH_OWNER_KEY (16+ chars) in Cloudflare, never in chat.' },
            ensemble: ensembleHealth(env, geminiConfigured),
            toolLoop: { tools: TOOL_NAMES, maxSteps: MAX_TOOL_STEPS, note: 'agent/tool_agent mode: decide -> tool -> observation -> re-plan; vault tools need sign-in; no delete/email/post/pay' },
            agentCouncil: councilHealth(),
            inventorRender: renderHealth(env),
            freeBrains: freeBrainsHealth(env),
            keeper: keeperHealth(env),
            quota: quotaHealth(env),
            missionControl: missionHealth(),
            agentWorkflow: agentWorkflowHealth(env),
            thinkV2: thinkHealth(),
            evalSuite: evalHealth(),
            answerCache: cacheStats(),
            voice: voiceHealth(env),
            everydayFirst: { enabled: true, note: 'Everyday life/tasks route first (day, money, messages, shopping, food, travel, home, work, decisions); Codex context suppressed unless the seeker is on a writing project' },
            checkout: (() => { const c = checkoutStatus(env); return { enabled: c.enabled, configured: c.configured, ready: c.ready, mode: c.mode, missing: c.missing, nextStep: c.nextStep }; })()
        },
        nextStep: geminiConfigured
            ? 'Gemini key is present; if replies still say demo, the warning now names the classified reason.'
            : 'Paste the Gemini key as the GEMINI_API_KEY secret in the Cloudflare thothscribe settings (never in chat), then re-check /api/health.'
    };
}
