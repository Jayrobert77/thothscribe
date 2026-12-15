import '../styles/globals.css';

export const metadata = {
    title: {
        template: '%s | Thoth',
        default: 'Thoth — AI Codex Builder & Manuscript Engine'
    },
    description:
        'Thoth is a creative studio for writers and builders: keep a living codex, draft a manuscript with AI assistance, speak with Thoth, and turn ideas into project plans.',
    manifest: '/manifest.webmanifest',
    appleWebApp: {
        capable: true,
        title: 'Thoth',
        statusBarStyle: 'black-translucent'
    },
    icons: {
        icon: '/icon.svg',
        // Generated PNG from app/apple-icon.jsx; iOS ignores SVG touch icons.
        apple: '/apple-icon'
    }
};

export const viewport = {
    themeColor: '#0b1026'
};

export default function RootLayout({ children }) {
    return (
        <html lang="en">
            <head>
                <link rel="icon" href="/icon.svg" sizes="any" type="image/svg+xml" />
                <link rel="apple-touch-icon" href="/apple-icon" sizes="180x180" />
            </head>
            <body className="antialiased text-stone-100 bg-[#0b1026]">
                <main>{children}</main>
            </body>
        </html>
    );
}
