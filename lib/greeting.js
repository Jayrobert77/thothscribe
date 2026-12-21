// Warm opening greeting (Jay, 2026-12-20): Thoth opens by saying hello,
// asking how the person is doing, and introducing himself. He never
// tells a visitor to register just so he can know their name — if they
// have told him (or signed in), he uses it; if not, he simply greets
// them and gets to work. Registration is only ever for saving work
// across devices, never a gate on being greeted or helped.

export function firstName(name) {
    const clean = String(name || '').trim().replace(/\s+/g, ' ');
    if (!clean) return '';
    // Guard against placeholder-ish values sneaking in as a "name".
    if (/^(seeker|guest|user|visitor|unknown)$/i.test(clean)) return '';
    return clean.split(' ')[0].slice(0, 40);
}

export function openingGreeting({ name = '' } = {}) {
    const who = firstName(name);
    const hello = who ? `Hello, ${who}.` : 'Hello.';
    return `${hello} How are you doing? I'm Thoth, your personal agent — here to help with your day, work, writing, and tasks. What can I do for you today?`;
}

export const OPENING_HEADLINE = 'Hello. How are you doing?';
export const OPENING_INTRO = "I'm Thoth, your personal agent — here to help with your day, work, writing, and tasks.";
