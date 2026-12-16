// Primary brand mark: Jay's gold ibis app icon (cropped from his logo sheet).
export function ThothMark({ size = 52, className = '' }) {
    return (
        <img
            src="/thoth-icon.png"
            alt="Thoth gold ibis mark"
            width={size}
            height={size}
            className={`rounded-[22%] ${className}`}
            style={{ width: size, height: size }}
        />
    );
}
