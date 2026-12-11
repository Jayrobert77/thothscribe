import '../styles/globals.css';
import { Footer } from '../components/footer';
import { Header } from '../components/header';

export const metadata = {
    title: {
        template: '%s | Thoth',
        default: 'Thoth — AI Codex Builder & Manuscript Engine'
    },
    description:
        'Thoth is a creative studio for writers and builders: keep a living codex, draft a manuscript with AI assistance, and turn ideas into project plans.'
};

export default function RootLayout({ children }) {
    return (
        <html lang="en">
            <head>
                <link rel="icon" href="/favicon.svg" sizes="any" />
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
