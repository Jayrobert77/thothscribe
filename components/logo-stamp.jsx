// Thoth's modern stamp/seal logo (black-and-gold ibis + Eye of Horus).
// Artwork lives in public/logo-stamp.svg so it can also serve as favicon /
// manifest icon; this component just renders it at a given size.
export function LogoStamp({ size = 48, className = '' }) {
    return (
        <img
            src="/logo-stamp.svg"
            alt="Thoth stamp logo"
            width={size}
            height={size}
            className={`rounded-full ${className}`}
            style={{ width: size, height: size }}
        />
    );
}
