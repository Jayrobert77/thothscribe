// Thoth keyed web search readiness (road-to-nine 8.3/9.0, 2026-12-18).
//
// Keyless search (Bing/DDG/Wikipedia/HN in the generate route) is
// mediocre from Cloudflare IPs. This module adds the keyed upgrade:
// Brave, Tavily, or Serper behind a Cloudflare secret. No key is
// configured yet and none is required — with no key, keyedSearch()
// returns null and the caller falls back to keyless exactly as before.
// Jay enables it later by pasting ONE secret in Cloudflare (never in
// chat): BRAVE_SEARCH_API_KEY, TAVILY_API_KEY, or SERPER_API_KEY
// (or generic THOTH_SEARCH_API_KEY + THOTH_SEARCH_PROVIDER=brave|
// tavily|serper). Only the seeker's query leaves the server.

export const SEARCH_PROVIDERS = ['brave', 'tavily', 'serper'];
const SPECIFIC_KEYS = {
    brave: 'BRAVE_SEARCH_API_KEY',
    tavily: 'TAVILY_API_KEY',
    serper: 'SERPER_API_KEY'
};

function cleanKey(value) {
    return typeof value === 'string' && value.trim().length >= 8 ? value.trim() : '';
}

// Which keyed providers are configured, in preference order. Explicit
// THOTH_SEARCH_PROVIDER wins; otherwise Brave > Tavily > Serper.
export function configuredSearchProviders(env = {}) {
    const found = [];
    for (const provider of SEARCH_PROVIDERS) {
        const key = cleanKey(env[SPECIFIC_KEYS[provider]]);
        if (key) found.push({ provider, key });
    }
    const generic = cleanKey(env.THOTH_SEARCH_API_KEY);
    const wanted = String(env.THOTH_SEARCH_PROVIDER || '').trim().toLowerCase();
    if (generic && SEARCH_PROVIDERS.includes(wanted) && !found.some((f) => f.provider === wanted)) {
        found.unshift({ provider: wanted, key: generic });
    }
    if (SEARCH_PROVIDERS.includes(wanted)) {
        found.sort((a, b) => (a.provider === wanted ? -1 : b.provider === wanted ? 1 : 0));
    }
    return found;
}

// Booleans/names only for /api/health — never key values.
export function searchHealth(env = {}) {
    const providers = configuredSearchProviders(env).map((f) => f.provider);
    return {
        keyedConfigured: providers.length > 0,
        providers,
        fallback: 'keyless (hacker-news+bing-html+duckduckgo-lite+wikipedia)',
        nextStep: providers.length
            ? 'Keyed search is configured; it runs first and keyless search remains the fallback.'
            : 'Optional: paste one of BRAVE_SEARCH_API_KEY, TAVILY_API_KEY, or SERPER_API_KEY as a Cloudflare secret (never in chat) to upgrade search quality.'
    };
}

export function cleanSearchQuery(message) {
    return (message || '')
        .replace(/^\s*(please\s+)?(search( the web)?( for)?|look (it |this )?up|google)\s*[:\-]?\s*/i, '')
        .trim() || message;
}

export function relevantResults(query, results) {
    const stop = ['the', 'and', 'for', 'what', 'latest', 'news', 'about', 'with', 'from', 'version', 'search', 'web', 'please', 'tell', 'give'];
    const terms = [...new Set(String(query || '').toLowerCase().replace(/[^a-z0-9. ]/g, ' ').split(/\s+/)
        .map((t) => t.replace(/^\.|\.$/g, ''))
        .filter((t) => t.length > 2 && !stop.includes(t)))];
    if (!terms.length) return results;
    const need = terms.length >= 3 ? 2 : 1;
    return results.filter((r) => {
        const hay = `${r.title} ${r.snippet}`.toLowerCase();
        return terms.filter((t) => hay.includes(t)).length >= need;
    });
}

function normalize(raw) {
    const seen = new Set();
    const out = [];
    for (const r of raw || []) {
        const title = String(r?.title || '').replace(/\s+/g, ' ').trim().slice(0, 160);
        const url = String(r?.url || '').trim();
        const snippet = String(r?.snippet || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 320);
        if (!title || !/^https?:\/\//.test(url)) continue;
        const dedupe = url.replace(/\/$/, '');
        if (seen.has(dedupe)) continue;
        seen.add(dedupe);
        out.push({ title, url, snippet });
        if (out.length >= 6) break;
    }
    return out;
}

export function parseBrave(data) {
    return normalize((data?.web?.results || []).map((r) => ({ title: r.title, url: r.url, snippet: r.description })));
}
export function parseTavily(data) {
    return normalize((data?.results || []).map((r) => ({ title: r.title, url: r.url, snippet: r.content })));
}
export function parseSerper(data) {
    return normalize((data?.organic || []).map((r) => ({ title: r.title, url: r.link, snippet: r.snippet })));
}

async function fetchJson(fetchImpl, url, options, timeoutMs) {
    const res = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`search ${res.status}`);
    return res.json();
}

const CALLS = {
    brave: (key, query, fetchImpl, timeoutMs) => fetchJson(fetchImpl,
        `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=6`,
        { headers: { Accept: 'application/json', 'X-Subscription-Token': key } }, timeoutMs).then(parseBrave),
    tavily: (key, query, fetchImpl, timeoutMs) => fetchJson(fetchImpl,
        'https://api.tavily.com/search',
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
            body: JSON.stringify({ query, max_results: 6, search_depth: 'basic', include_answer: false })
        }, timeoutMs).then(parseTavily),
    serper: (key, query, fetchImpl, timeoutMs) => fetchJson(fetchImpl,
        'https://google.serper.dev/search',
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-API-KEY': key },
            body: JSON.stringify({ q: query, num: 6 })
        }, timeoutMs).then(parseSerper)
};

// Try configured keyed providers in order. Returns {results, backend}
// with relevance-gated results, or null when no key is configured or
// every keyed call fails/irrelevant — caller then uses keyless search.
// Never throws; never includes the key in errors or results.
export async function keyedSearch(env, rawQuery, { fetchImpl = fetch, timeoutMs = 5000 } = {}) {
    const providers = configuredSearchProviders(env);
    if (!providers.length) return null;
    const query = cleanSearchQuery(rawQuery);
    for (const { provider, key } of providers) {
        try {
            const results = relevantResults(query, await CALLS[provider](key, query, fetchImpl, timeoutMs));
            if (results.length) return { results, backend: provider };
        } catch { /* fall through to next provider / keyless */ }
    }
    return null;
}
