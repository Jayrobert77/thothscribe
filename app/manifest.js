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
                src: '/icons/icon-192.png',
                sizes: '192x192',
                type: 'image/png',
                purpose: 'any'
            },
            {
                src: '/icons/icon-512.png',
                sizes: '512x512',
                type: 'image/png',
                purpose: 'any'
            },
            {
                src: '/icons/thoth-gold-1024.png',
                sizes: '1024x1024',
                type: 'image/png',
                purpose: 'any'
            },
            {
                src: '/logo-stamp.svg',
                sizes: 'any',
                type: 'image/svg+xml',
                purpose: 'any'
            }
        ]
    };
}
