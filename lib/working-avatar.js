// WorkingAvatar motion profiles (Jay, 2026-12-21): same council
// pictures, but every avatar moves and talks differently — own tempo,
// sway, tilt, bob and message-bar pattern, seeded by agent id so it is
// stable per agent and distinct across the council.
export function motionProfile(agent) {
    const id = String(agent?.id || agent?.name || 'thoth');
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    const pick = (salt, min, max) => min + (((h >> salt) % 1000) / 1000) * (max - min);
    return {
        tempo: Number(pick(0, 3.4, 6.2).toFixed(2)),        // breathe seconds
        sway: Number(pick(3, 2, 7).toFixed(1)),            // px side sway while talking
        tilt: Number(pick(6, 0.6, 2.2).toFixed(2)),        // deg head tilt while talking
        bob: Number(pick(9, 3, 9).toFixed(1)),             // px bob while talking
        phase: Number(pick(12, 0, 6.28).toFixed(2)),       // idle wave phase
        barSeed: h % 997,
        voiceRate: agent?.rate || 0.95
    };
}
// Message-bar heights (0..1) for one frame: idle = gentle wave,
// talking = mouth level shaped by the agent's own bar pattern.
export function messageBars(profile, mouth = 0, now = 0, count = 7) {
    return Array.from({ length: count }, (_, i) => {
        const pattern = 0.45 + 0.55 * Math.abs(Math.sin(profile.barSeed + i * 1.7));
        const idle = 0.14 + 0.1 * (0.5 + 0.5 * Math.sin(now / 420 + profile.phase + i * 0.8));
        const talk = Math.min(1, mouth * pattern * (0.75 + 0.25 * Math.sin(now / 90 + i * 2.1)));
        return Number(Math.max(idle, talk).toFixed(3));
    });
}
export const MIDDLE_OFFICE_IDS = ['scribe', 'inventor', 'alchemist', 'geometer', 'judge', 'codex', 'council-leader'];
