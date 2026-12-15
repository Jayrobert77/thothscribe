import { ImageResponse } from 'next/og';
import { ThothAppIcon } from '../components/thoth-app-icon';

// iOS ignores SVG apple-touch-icons, so generate a real PNG at request time.
export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
    return new ImageResponse(<ThothAppIcon size={180} />, { ...size });
}
