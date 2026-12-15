import { ImageResponse } from 'next/og';
import { ThothAppIcon } from '../../../components/thoth-app-icon';

// PNG icons for the PWA manifest (Chrome installability expects 192 + 512 PNGs),
// generated at request time so no binary files need to be committed.
export function GET(request, { params }) {
    const size = Number(params.size);
    if (size !== 192 && size !== 512) {
        return new Response('Not found', { status: 404 });
    }
    return new ImageResponse(<ThothAppIcon size={size} />, { width: size, height: size });
}
