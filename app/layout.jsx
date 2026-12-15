import '../styles/globals.css';
import { Footer } from '../components/footer';
import { Header } from '../components/header';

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
                <div className="flex flex-col min-h-screen px-5 sm:px-10 bg-[radial-gradient(ellipse_at_top,#232a52_0%,#0b1026_55%)]">
                    <div className="flex flex-col w-full max-w-6xl mx-auto grow">
                        <Header />
                        <main className="grow">{children}</main>
                        <Footer />
                    </div>
                </div>
            </body>
        </html>
    );
}
