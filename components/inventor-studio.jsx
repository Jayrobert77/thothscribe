'use client';
import { useEffect, useRef, useState } from 'react';

// The Inventor renders for real (Jay, 2026-12-20).
// Photo: one FLUX frame from /api/render, shown + downloadable.
// Video: 3 rendered frames assembled HERE in the browser (canvas +
// MediaRecorder) into a real downloadable video with camera motion
// and captions. Workers AI has no text-to-video model — the label
// says so plainly; nothing is faked as a model render.

const STYLES = [
    ['cinematic', '🎬 Cinematic'],
    ['photo', '📷 Photoreal'],
    ['poster', '👑 Black & gold poster'],
    ['sacred', '𓂀 Sacred / temple'],
    ['anime', '✨ Anime']
];
const ASPECTS = [
    ['portrait', '📱 Portrait 9:16'],
    ['square', '⬛ Square 1:1'],
    ['landscape', '🖥 Landscape 16:9']
];
const SIZES = { portrait: [720, 1280], square: [1024, 1024], landscape: [1280, 720] };

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
    });
}

function drawCover(ctx, img, w, h, zoom, panX) {
    const scale = Math.max(w / img.width, h / img.height) * zoom;
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, (w - dw) / 2 + panX * w, (h - dh) / 2, dw, dh);
}

function wrapCaption(ctx, text, w) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width > w * 0.86 && line) { lines.push(line); line = word; }
        else line = next;
        if (lines.length >= 2) break;
    }
    if (line && lines.length < 3) lines.push(line);
    return lines.slice(0, 3);
}

async function assembleVideo(images, aspect, caption) {
    const [w, h] = SIZES[aspect] || SIZES.portrait;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    const frames = await Promise.all(images.map((i) => loadImage(i.dataUri)));
    const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
        .find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m));
    if (!mime || typeof canvas.captureStream !== 'function') return null;
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise((resolve) => { recorder.onstop = resolve; });
    const perFrameMs = 2500;
    const totalMs = perFrameMs * frames.length;
    recorder.start(200);
    const start = performance.now();
    await new Promise((resolve) => {
        const tick = (now) => {
            const t = Math.min(now - start, totalMs);
            const idx = Math.min(Math.floor(t / perFrameMs), frames.length - 1);
            const local = (t - idx * perFrameMs) / perFrameMs;
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, w, h);
            const zoom = idx === 0 ? 1.02 + local * 0.10 : idx === 1 ? 1.10 - local * 0.04 : 1.12 - local * 0.10;
            const panX = idx === 1 ? (local - 0.5) * 0.05 : 0;
            drawCover(ctx, frames[idx], w, h, zoom, panX);
            const fade = Math.min(1, Math.min(local, 1 - local) * 6);
            ctx.fillStyle = `rgba(0,0,0,${(1 - fade) * 0.85})`;
            ctx.fillRect(0, 0, w, h);
            const text = idx === 0 ? caption : idx === frames.length - 1 ? 'Created with Thoth — The Inventor' : '';
            if (text) {
                ctx.font = `600 ${Math.round(w * 0.045)}px Georgia, serif`;
                ctx.textAlign = 'center';
                const lines = wrapCaption(ctx, text, w);
                const grad = ctx.createLinearGradient(0, h * 0.78, 0, h);
                grad.addColorStop(0, 'rgba(0,0,0,0)');
                grad.addColorStop(1, 'rgba(0,0,0,0.82)');
                ctx.fillStyle = grad;
                ctx.fillRect(0, h * 0.74, w, h * 0.26);
                ctx.fillStyle = '#f5e3b3';
                lines.forEach((line, li) => ctx.fillText(line, w / 2, h * 0.90 + li * w * 0.055));
            }
            if (t < totalMs) requestAnimationFrame(tick);
            else resolve();
        };
        requestAnimationFrame(tick);
    });
    recorder.stop();
    await done;
    const type = mime.split(';')[0];
    return { blob: new Blob(chunks, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm' };
}

export function InventorStudio({ prompt, setPrompt, ownerHeaders, onRendered }) {
    const [style, setStyle] = useState('cinematic');
    const [aspect, setAspect] = useState('portrait');
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [result, setResult] = useState(null);
    const videoUrlRef = useRef('');

    async function render(count, sceneOverride) {
        const scene = String(sceneOverride || prompt || '').trim();
        if (scene.length < 3 || busy) {
            setError('Describe the scene first — a few words is enough.');
            return;
        }
        setBusy(count === 3 ? 'video' : 'photo');
        setError('');
        setResult(null);
        try {
            const res = await fetch('/api/render', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(ownerHeaders ? ownerHeaders() : {}) },
                body: JSON.stringify({ prompt: scene, style, aspect, count })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) throw new Error([data.error || `Render failed (${res.status}).`, data.detail].filter(Boolean).join(' '));
            let video = null;
            if (count === 3) {
                setBusy('assemble');
                const assembled = await assembleVideo(data.images, aspect, scene);
                if (assembled) {
                    if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
                    videoUrlRef.current = URL.createObjectURL(assembled.blob);
                    video = { url: videoUrlRef.current, ext: assembled.ext };
                }
            }
            setResult({ ...data, video, scene });
            onRendered?.(count === 3
                ? `🎬 Inventor rendered your video: 3 real frames (${data.model}) assembled into a downloadable ${video ? video.ext.toUpperCase() : 'frame set'} with motion and captions.${data.savedToVault?.length ? ' Frames saved to your vault.' : ''}`
                : `🖼 Inventor rendered your photo (${data.model}).${data.savedToVault?.length ? ' Saved to your vault.' : ''} Download it below, or ask for changes and render again.`);
        } catch (err) {
            setError(err.message || 'The Inventor could not render just now.');
        } finally {
            setBusy('');
        }
    }

    // Chat can fire a render: "render a photo of..." typed to the
    // Inventor lands here and renders without a button hunt.
    useEffect(() => {
        const onRender = (e) => {
            const scene = String(e.detail?.scene || '').trim();
            if (scene) setPrompt(scene);
            render(e.detail?.count === 3 ? 3 : 1, scene);
        };
        window.addEventListener('thoth-inventor-render', onRender);
        return () => window.removeEventListener('thoth-inventor-render', onRender);
    });

    return (
        <section className="inventor-studio" aria-label="The Inventor — render photo and video">
            <p className="inventor-studio-title">🎬 The Inventor renders for real</p>
            <p className="inventor-studio-note">
                Photo = a real FLUX image rendered in Thoth; if today&apos;s free Workers AI allowance is used up,
                the free AI Horde community GPU network renders it instead and the result names that model.
                Video = 3 rendered frames assembled into a downloadable video with motion + captions
                (Workers AI has no text-to-video model yet — no fake claims).
            </p>
            <label className="label" htmlFor="inventor-scene">Your scene</label>
            <textarea id="inventor-scene" className="field w-full" rows={2}
                placeholder="Describe the photo or video: who, where, light, mood…"
                value={prompt} onChange={(e) => setPrompt(e.target.value.slice(0, 900))} />
            <div className="inventor-studio-row" role="group" aria-label="Style">
                {STYLES.map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={style === key}
                        className={`inventor-chip ${style === key ? 'inventor-chip-on' : ''}`}
                        onClick={() => setStyle(key)}>{label}</button>
                ))}
            </div>
            <div className="inventor-studio-row" role="group" aria-label="Shape">
                {ASPECTS.map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={aspect === key}
                        className={`inventor-chip ${aspect === key ? 'inventor-chip-on' : ''}`}
                        onClick={() => setAspect(key)}>{label}</button>
                ))}
            </div>
            <div className="inventor-studio-actions">
                <button type="button" className="btn btn-gold min-h-[52px] grow" disabled={!!busy} onClick={() => render(1)}>
                    {busy === 'photo' ? '🖼 Rendering photo…' : '🖼 Render photo'}
                </button>
                <button type="button" className="btn btn-gold min-h-[52px] grow" disabled={!!busy} onClick={() => render(3)}>
                    {busy === 'video' ? '🎬 Rendering 3 frames…' : busy === 'assemble' ? '🎬 Assembling video…' : '🎬 Render video'}
                </button>
            </div>
            {error && <p className="inventor-studio-error" role="alert">{error}</p>}
            {result && (
                <div className="inventor-studio-result" aria-live="polite">
                    {result.video ? (
                        <>
                            <video src={result.video.url} controls playsInline loop
                                className="inventor-studio-media" aria-label="Your rendered video" />
                            <a className="btn btn-gold mt-3 w-full" href={result.video.url}
                                download={`thoth-inventor-video.${result.video.ext}`}>⬇ Download video ({result.video.ext.toUpperCase()})</a>
                        </>
                    ) : result.images?.length === 1 ? (
                        <>
                            <img src={result.images[0].dataUri} alt={`Rendered: ${result.scene}`} className="inventor-studio-media" />
                            <a className="btn btn-gold mt-3 w-full" href={result.images[0].dataUri}
                                download={`thoth-inventor-${result.seed}.jpg`}>⬇ Download photo</a>
                        </>
                    ) : (
                        <>
                            <p className="inventor-studio-note">This browser could not assemble the video file — your 3 rendered frames are here to download:</p>
                            <div className="inventor-studio-frames">
                                {result.images.map((img) => (
                                    <figure key={img.beat}>
                                        <img src={img.dataUri} alt={`${img.beat} frame`} />
                                        <figcaption>{img.beat}</figcaption>
                                        <a href={img.dataUri} download={`thoth-inventor-${img.beat}.jpg`}>⬇ {img.beat}</a>
                                    </figure>
                                ))}
                            </div>
                        </>
                    )}
                    <p className="inventor-studio-note mt-3">
                        Rendered by {result.model} · seed {result.seed}
                        {result.savedToVault?.length ? ` · ${result.savedToVault.length} frame(s) saved to your vault` : ' · sign in to auto-save renders to your vault'}
                    </p>
                </div>
            )}
        </section>
    );
}
