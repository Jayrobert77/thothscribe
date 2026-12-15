export default function manifest() {
    return {
        name: 'Thoth — AI Codex Builder & Manuscript Engine',
        short_name: 'Thoth',
        description:
            'A creative studio for writers and builders: keep a living codex, draft a manuscript with AI assistance, speak with Thoth, and turn ideas into project plans.',
        start_url: '/',
        display: 'standalone',
        background_color: '#0b1026',
        theme_color: '#0b1026',
        icons: [
            {
                src: '/logo-stamp.svg',
                sizes: 'any',
                type: 'image/svg+xml',
                purpose: 'any'
            },
            {
                src: '/pwa-icon/192',
                sizes: '192x192',
                type: 'image/png',
                purpose: 'any'
            },
            {
                src: '/pwa-icon/512',
                sizes: '512x512',
                type: 'image/png',
                purpose: 'any'
            },
            {
                src: '/icon.svg',
                sizes: 'any',
                type: 'image/svg+xml',
                purpose: 'any'
            },
            {
                src: '/images/thoth-meditating.svg',
                sizes: 'any',
                type: 'image/svg+xml',
                purpose: 'any'
            }
        ]
    };
}
