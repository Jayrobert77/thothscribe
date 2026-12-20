// Owner email allowlist parsing (Jay, 2026-12-20).
//
// Canonical secret: THOTH_OWNER_EMAILS. Jay landed the value under the
// name Thoth_scribe_ instead — same situation as his Gemini key living
// in the secret named "Thoth" (see geminiKey in lib/brain.js), so the
// code adapts rather than sending him back to rename/re-paste.
//
// Rules, mirroring the Gemini alias:
//   1. Canonical THOTH_OWNER_EMAILS wins when it holds valid email(s).
//   2. Thoth_scribe_ is a fallback ONLY when the canonical name is
//      missing/empty/invalid AND the alias value actually parses as
//      email address(es). A non-email alias value (a phrase, a masked
//      "********", a key) grants nothing and reports unconfigured —
//      the alias name alone never unlocks the owner door.
// Values are never returned by health; only which source supplied
// valid emails, so a deploy can be verified without reading secrets.

export const OWNER_EMAILS_ALIAS = 'Thoth_scribe_';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseEmails(raw) {
    return [...new Set(
        String(raw || '')
            .split(/[,\s;]+/)
            .map((e) => e.trim().toLowerCase())
            .filter((e) => EMAIL_RE.test(e))
    )];
}

// 'canonical' | 'alias' | null — which name supplied valid emails.
export function ownerEmailsSource(env = {}) {
    if (parseEmails(env.THOTH_OWNER_EMAILS).length) return 'canonical';
    if (parseEmails(env[OWNER_EMAILS_ALIAS]).length) return 'alias';
    return null;
}

export function ownerEmails(env = {}) {
    const canonical = parseEmails(env.THOTH_OWNER_EMAILS);
    if (canonical.length) return canonical;
    return parseEmails(env[OWNER_EMAILS_ALIAS]);
}
