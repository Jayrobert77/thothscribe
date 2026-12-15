// Shared artwork for Thoth's generated PNG app icons (Apple touch icon and
// PWA manifest icons). Drawn with plain boxes so next/og can render it to PNG
// at request time — no binary icon files need to be committed.
export function ThothAppIcon({ size }) {
    const s = (fraction) => Math.round(size * fraction);
    return (
        <div
            style={{
                width: size,
                height: size,
                display: 'flex',
                position: 'relative',
                backgroundColor: '#0b1026',
                borderRadius: s(0.19)
            }}
        >
            {/* Outer seal ring (stamp logo) */}
            <div style={{ position: 'absolute', left: s(0.04), top: s(0.04), width: s(0.92), height: s(0.92), borderRadius: '50%', border: `${Math.max(2, s(0.028))}px solid #d4af37`, display: 'flex' }} />
            <div style={{ position: 'absolute', left: s(0.09), top: s(0.09), width: s(0.82), height: s(0.82), borderRadius: '50%', border: `${Math.max(1, s(0.012))}px solid #d4af37`, display: 'flex' }} />
            {/* Gold sun disc ring */}
            <div
                style={{
                    position: 'absolute',
                    left: s(0.5) - s(0.168),
                    top: s(0.371) - s(0.168),
                    width: s(0.336),
                    height: s(0.336),
                    borderRadius: '50%',
                    border: `${Math.max(2, s(0.035))}px solid #d4af37`,
                    display: 'flex'
                }}
            />
            {/* Sun centre */}
            <div
                style={{
                    position: 'absolute',
                    left: s(0.5) - s(0.066),
                    top: s(0.371) - s(0.066),
                    width: s(0.133),
                    height: s(0.133),
                    borderRadius: '50%',
                    backgroundColor: '#d4af37',
                    display: 'flex'
                }}
            />
            {/* Pyramid outline: solid gold triangle with a background triangle cut over it */}
            <div
                style={{
                    position: 'absolute',
                    left: s(0.5) - s(0.313),
                    top: s(0.5),
                    width: 0,
                    height: 0,
                    borderLeft: `${s(0.313)}px solid transparent`,
                    borderRight: `${s(0.313)}px solid transparent`,
                    borderBottom: `${s(0.313)}px solid #d4af37`,
                    display: 'flex'
                }}
            />
            <div
                style={{
                    position: 'absolute',
                    left: s(0.5) - s(0.25),
                    top: s(0.563),
                    width: 0,
                    height: 0,
                    borderLeft: `${s(0.25)}px solid transparent`,
                    borderRight: `${s(0.25)}px solid transparent`,
                    borderBottom: `${s(0.25)}px solid #0b1026`,
                    display: 'flex'
                }}
            />
            {/* Inner pyramid line */}
            <div
                style={{
                    position: 'absolute',
                    left: s(0.5) - s(0.156),
                    top: s(0.656),
                    width: 0,
                    height: 0,
                    borderLeft: `${s(0.156)}px solid transparent`,
                    borderRight: `${s(0.156)}px solid transparent`,
                    borderBottom: `${s(0.156)}px solid #f3d27a`,
                    display: 'flex'
                }}
            />
            <div
                style={{
                    position: 'absolute',
                    left: s(0.5) - s(0.117),
                    top: s(0.695),
                    width: 0,
                    height: 0,
                    borderLeft: `${s(0.117)}px solid transparent`,
                    borderRight: `${s(0.117)}px solid transparent`,
                    borderBottom: `${s(0.117)}px solid #0b1026`,
                    display: 'flex'
                }}
            />
        </div>
    );
}
