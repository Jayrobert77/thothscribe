const navItems = [
    { linkText: 'Studio', href: '#studio' },
    { linkText: 'Codex', href: '#codex' },
    { linkText: 'Alchemist', href: '#alchemist' }
];

export function Header() {
    return (
        <header className="flex flex-wrap items-center gap-4 pt-6 pb-10 sm:pt-10">
            <a href="#top" className="flex items-center gap-3 no-underline">
                <span aria-hidden="true" className="grid place-items-center w-11 h-11 rounded-full border border-amber-300/60 text-amber-200 text-xl font-display">
                    𓂀
                </span>
                <span>
                    <span className="block font-display text-2xl tracking-wide text-amber-100">Thoth</span>
                    <span className="block text-xs uppercase tracking-[0.2em] text-teal-200/80">Codex · Manuscript · Alchemy</span>
                </span>
            </a>
            <nav aria-label="Thoth sections" className="ml-auto">
                <ul className="flex flex-wrap gap-x-2 gap-y-1">
                    {navItems.map((item) => (
                        <li key={item.href}>
                            <a href={item.href} className="inline-flex px-3 py-2 rounded-full border border-white/15 text-sm text-stone-100 no-underline hover:border-amber-300/60 hover:text-amber-100">
                                {item.linkText}
                            </a>
                        </li>
                    ))}
                </ul>
            </nav>
        </header>
    );
}
