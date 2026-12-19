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
    const generic = cleanKey(env.THOTH_SEARCH_API_KEY || env.SEARCH_API_KEY);
    const wanted = String(env.THOTH_SEARCH_PROVIDER || env.SEARCH_PROVIDER || (generic ? 'brave' : '')).trim().toLowerCase();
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
    const cleaned = String(message || '')
        .replace(/^\s*(please\s+)?(search( the web)?( for)?|look (it |this )?up|google)\s*[:\-]?\s*/i, '')
        .replace(/^\s*(please\s+)?(can you\s+|could you\s+)?(tell me|give me|show me|find me)(\s+about)?\s+/i, '')
        .replace(/^\s*(what|who|when|where|which)\s+(is|are|was|were)\s+(the\s+|a\s+|an\s+)?/i, '')
        // "latest news about X" makes Bing serve generic news portals;
        // search the subject and let recency ranking do the rest.
        .replace(/^\s*(the\s+)?(latest|recent|current)\s+news\s+(about|on|for)\s+/i, '')
        .replace(/^\s*news\s+(about|on|for)\s+/i, '')
        .replace(/\s+please\s*[?.!]*\s*$/i, '')
        .replace(/[?.!]+\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned || message;
}

// Does this message need current/external facts? Conservative: explicit
// search words, recency words, prices/scores/weather, and volatile
// office-holder questions ("who is the CEO of…") whose answer changes
// after model training. Timeless questions stay offline (faster, free).
const SEARCH_HINTS = /\b(search|look ?up|google|latest|news|today|tonight|yesterday|this week|current(ly)?|recent(ly)?|price|cost of|how much (is|does|do|did)|weather|forecast|score|who won|what happened|when (is|does|did)|release date|stock|exchange rate|trending|happening|election results?)\b/i;
const VOLATILE_WHO = /\bwho is (the )?(current )?(president|prime minister|ceo|chief executive|governor|mayor|chancellor|pope|king|queen|head coach|manager) of\b/i;
export function needsWebSearch(message, force = false) {
    if (force) return true;
    const text = String(message || '');
    return SEARCH_HINTS.test(text) || VOLATILE_WHO.test(text);
}

const STOP = new Set(['the', 'and', 'for', 'what', 'who', 'when', 'where', 'which', 'latest', 'news', 'about', 'with', 'from', 'version', 'search', 'web', 'please', 'tell', 'give', 'show', 'find', 'current', 'currently', 'recent', 'today', 'much', 'does', 'how', 'is', 'are', 'was', 'were', 'this', 'that', 'into', 'over', 'after', 'before']);
function stem(token) {
    return token.length > 4 && token.endsWith('ies') ? `${token.slice(0, -3)}y`
        : token.length > 3 && token.endsWith('s') && !token.endsWith('ss') ? token.slice(0, -1)
        : token;
}
export function queryTerms(query) {
    return [...new Set(String(query || '').toLowerCase().replace(/[^a-z0-9. ]/g, ' ').split(/\s+/)
        .map((t) => t.replace(/^\.|\.$/g, ''))
        .filter((t) => t.length >= 2 && !STOP.has(t))
        .map(stem))];
}
function tokenSet(text) {
    return new Set(String(text || '').toLowerCase().replace(/[^a-z0-9. ]/g, ' ').split(/\s+/)
        .map((t) => stem(t.replace(/^\.|\.$/g, ''))).filter(Boolean));
}
function resultDate(r) {
    const raw = r?.date || r?.publishedAt || '';
    const fromField = raw ? Date.parse(raw) : NaN;
    if (!Number.isNaN(fromField)) return fromField;
    const m = String(r?.snippet || '').match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)
        || String(r?.snippet || '').match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+20\d{2}\b/i);
    if (!m) return null;
    const parsed = Date.parse(m[0]);
    return Number.isNaN(parsed) ? null : parsed;
}
function normalizeUrl(url) {
    try {
        const u = new URL(url);
        for (const k of [...u.searchParams.keys()]) if (/^utm_|^(ref|fbclid|gclid)$/i.test(k)) u.searchParams.delete(k);
        return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}${u.search}`;
    } catch { return String(url || '').replace(/\/$/, ''); }
}

// Rank + gate results from any backend: whole-token term matches
// (title weighted over snippet, exact phrase bonus), recency when the
// query asks for current facts, near-duplicate titles and tracking-
// parameter URL dupes collapsed, at most 2 results per domain so one
// site cannot fill the source list. Zero/weak matches are dropped —
// an honest "search unavailable" beats junk sources. Deterministic,
// no brain spend. Original order breaks ties.
export function rankResults(query, results, { limit = 6, now = Date.now() } = {}) {
    const terms = queryTerms(query);
    const phrase = terms.join(' ');
    const wantsRecent = /\b(latest|news|today|current|recent|price|score|weather|forecast|happening|trending)\b/i.test(String(query || ''));
    const need = terms.length >= 3 ? 2 : 1;
    const scored = [];
    (results || []).forEach((r, index) => {
        if (!r?.title || !/^https?:\/\//.test(r.url || '')) return;
        const titleTokens = tokenSet(r.title);
        const snippetTokens = tokenSet(r.snippet);
        const titleHits = terms.filter((t) => titleTokens.has(t));
        const snippetHits = terms.filter((t) => snippetTokens.has(t) && !titleTokens.has(t));
        const distinct = titleHits.length + snippetHits.length;
        if (terms.length && distinct < need) return;
        // Snippet-only partial matches are usually portal/junk pages
        // mentioning words in passing; require a title hit unless the
        // snippet covers every term.
        if (terms.length >= 3 && !titleHits.length && distinct < terms.length) return;
        let score = titleHits.length * 3 + snippetHits.length;
        if (terms.length > 1 && distinct === terms.length) score += 2;
        if (phrase && terms.length > 1 && String(r.title).toLowerCase().includes(phrase)) score += 4;
        else if (phrase && terms.length > 1 && String(r.snippet || '').toLowerCase().includes(phrase)) score += 2;
        const date = resultDate(r);
        if (date !== null) {
            const ageDays = (now - date) / 86400000;
            if (ageDays >= -1 && ageDays <= 7) score += wantsRecent ? 3 : 1;
            else if (ageDays <= 30) score += wantsRecent ? 2 : 0.5;
            else if (ageDays <= 365) score += wantsRecent ? 1 : 0;
            else if (wantsRecent && ageDays > 1095) score -= 2;
        }
        scored.push({ r, score, index, titleTokens });
    });
    scored.sort((a, b) => b.score - a.score || a.index - b.index);
    const seenUrls = new Set(); const keptTitles = []; const perDomain = new Map(); const out = [];
    for (const { r, titleTokens } of scored) {
        const key = normalizeUrl(r.url);
        if (seenUrls.has(key)) continue;
        const domain = key.split('/')[0];
        if ((perDomain.get(domain) || 0) >= 2) continue;
        const nearDupe = keptTitles.some((kept) => {
            const inter = [...titleTokens].filter((t) => kept.has(t)).length;
            const union = new Set([...titleTokens, ...kept]).size;
            return union > 0 && inter / union >= 0.85;
        });
        if (nearDupe) continue;
        seenUrls.add(key); keptTitles.push(titleTokens);
        perDomain.set(domain, (perDomain.get(domain) || 0) + 1);
        out.push(r);
        if (out.length >= limit) break;
    }
    return out;
}

export function relevantResults(query, results) {
    return rankResults(query, results, { limit: (results || []).length || 6 });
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
            const results = relevantResults(rawQuery, await CALLS[provider](key, query, fetchImpl, timeoutMs));
            if (results.length) return { results, backend: provider };
        } catch { /* fall through to next provider / keyless */ }
    }
    return null;
}

// Bing HTML parser. The old single-regex version had an optional
// snippet group the regex engine simply skipped, so every Bing result
// reached the brain with an empty snippet — titles only. Split into
// result blocks first, then extract title/link/snippet per block.
export function stripHtmlTags(html) {
    return String(html || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/\s+/g, ' ')
        .trim();
}
export function parseBingHtml(html) {
    const blocks = String(html || '').split(/<li class="b_algo"/).slice(1, 7);
    const out = [];
    for (const block of blocks) {
        const link = block.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
        if (!link) continue;
        let url = link[1].replace(/&amp;/g, '&');
        const u = url.match(/[?&]u=a1([^&]+)/);
        if (u) {
            try {
                const b64 = decodeURIComponent(u[1]).replace(/-/g, '+').replace(/_/g, '/');
                url = Buffer.from(b64, 'base64').toString('utf8');
            } catch { /* keep redirect */ }
        }
        const snippetMatch = block.match(/<p[^>]*class="[^"]*b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/p>/)
            || block.match(/<div class="b_caption">[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/)
            || block.match(/<p[^>]*>([\s\S]*?)<\/p>/);
        const title = stripHtmlTags(link[2]).slice(0, 160);
        if (!title || !/^https?:\/\//.test(url)) continue;
        out.push({ title, url, snippet: stripHtmlTags(snippetMatch?.[1] || '').slice(0, 320) });
        if (out.length >= 5) break;
    }
    return out;
}
