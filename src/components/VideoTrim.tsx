/**
 * WhatsApp-Status-style trimmer: a filmstrip of the video with a window of at most `max` seconds.
 * Drag the window to choose which part to use, or drag either edge to make it shorter.
 * Every part is also a keyboard slider (arrow keys move by half a second).
 */
import { useEffect, useRef, useState } from 'react';

const FRAMES = 8;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Frames along the video, drawn small, for the strip. Reads the file on this device only. */
function useFilmstrip(url: string, duration: number) {
  const [frames, setFrames] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    setFrames([]);
    if (!(duration > 0)) return;
    const v = document.createElement('video');
    v.src = url; v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.setAttribute('aria-hidden', 'true');
    // iPhone only decodes frames for a video that is in the page, so keep it there, invisible.
    Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' });
    document.body.appendChild(v);
    const cv = document.createElement('canvas'), out: string[] = [];
    const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<void>((res) => setTimeout(res, ms))]);
    const event = (name: string) => new Promise<void>((res) => v.addEventListener(name, () => res(), { once: true }));
    // Wait until the frame at the new time is actually painted, not just "seeked" (Safari can lag a frame).
    const painted = () => new Promise<void>((res) => {
      const rv = v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
      if (rv.requestVideoFrameCallback) rv.requestVideoFrameCallback(() => res()); else requestAnimationFrame(() => res());
    });
    const seek = async (t: number) => { const done = event('seeked'); v.currentTime = t; await within(done, 4000); await within(painted(), 400); };
    void (async () => {
      try {
        if (v.readyState < 1) await within(event('loadedmetadata'), 8000);
        // Safari may not fetch any frame data until playback starts: start muted, then stop at once.
        if (v.readyState < 2) { await v.play().catch(() => undefined); v.pause(); await within(event('loadeddata'), 4000); }
        const h = 96, w = Math.max(1, Math.round((v.videoWidth / (v.videoHeight || 1)) * h));
        if (!v.videoWidth) return;
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d')!;
        for (let i = 0; i < FRAMES && live; i++) {
          await seek(Math.min(duration - 0.05, ((i + 0.5) / FRAMES) * duration));
          if (!live) break;
          ctx.drawImage(v, 0, 0, w, h);
          out.push(cv.toDataURL('image/jpeg', 0.6));
          setFrames([...out]);
        }
      } catch { /* the strip is decoration; the trimmer still works without it */ }
      finally { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); }
    })();
    return () => { live = false; };
  }, [url, duration]);
  return frames;
}

export function VideoTrim({ url, duration, start, end, max, playhead, onChange }: {
  url: string; duration: number; start: number; end: number; max: number; playhead?: number;
  onChange: (start: number, end: number) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const frames = useFilmstrip(url, duration);
  const min = Math.min(1, duration);
  const pct = (t: number) => `${(t / duration) * 100}%`;
  const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
  const round = (x: number) => Math.round(x * 10) / 10;

  function set(part: 'start' | 'end' | 'move', t: number) {
    if (part === 'start') onChange(round(clamp(t, Math.max(0, end - max), end - min)), end);
    else if (part === 'end') onChange(start, round(clamp(t, start + min, Math.min(duration, start + max))));
    else { const len = end - start, s = round(clamp(t, 0, duration - len)); onChange(s, round(s + len)); }
  }
  function drag(part: 'start' | 'end' | 'move') {
    return (e: React.PointerEvent<HTMLElement>) => {
      e.preventDefault(); e.stopPropagation();
      const el = strip.current!; const box = el.getBoundingClientRect();
      const at = (x: number) => ((x - box.left) / box.width) * duration;
      const grab = part === 'move' ? at(e.clientX) - start : 0;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const moveTo = (x: number) => set(part, at(x) - grab);
      const onMove = (ev: PointerEvent) => moveTo(ev.clientX);
      const onUp = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp); };
      window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
    };
  }
  const keys = (part: 'start' | 'end' | 'move', value: number) => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 2 : 0.5;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); set(part, value - step); }
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); set(part, value + step); }
    if (e.key === 'Home') { e.preventDefault(); set(part, 0); }
    if (e.key === 'End') { e.preventDefault(); set(part, duration); }
  };

  return (
    <div className="vtrim">
      <div className="vtrim-strip" ref={strip}>
        <div className="vtrim-frames" aria-hidden>
          {Array.from({ length: FRAMES }, (_, i) => frames[i] ? <img key={i} src={frames[i]} alt="" /> : <span key={i} />)}
        </div>
        <div className="vtrim-shade" style={{ left: 0, width: pct(start) }} aria-hidden />
        <div className="vtrim-shade" style={{ left: pct(end), right: 0 }} aria-hidden />
        <div className="vtrim-sel" style={{ left: pct(start), width: pct(end - start) }}
          role="slider" tabIndex={0} aria-label="Clip position" aria-valuemin={0} aria-valuemax={round(duration - (end - start))} aria-valuenow={start}
          aria-valuetext={`${fmt(start)} to ${fmt(end)}`} onPointerDown={drag('move')} onKeyDown={keys('move', start)}>
          {playhead !== undefined && playhead >= start && playhead <= end && <i className="vtrim-head" style={{ left: `${((playhead - start) / (end - start || 1)) * 100}%` }} aria-hidden />}
        </div>
        <div className="vtrim-h l" style={{ left: pct(start) }} role="slider" tabIndex={0} aria-label="Clip start"
          aria-valuemin={0} aria-valuemax={round(end - min)} aria-valuenow={start} aria-valuetext={fmt(start)}
          onPointerDown={drag('start')} onKeyDown={keys('start', start)}><b /></div>
        <div className="vtrim-h r" style={{ left: pct(end) }} role="slider" tabIndex={0} aria-label="Clip end"
          aria-valuemin={round(start + min)} aria-valuemax={round(Math.min(duration, start + max))} aria-valuenow={end} aria-valuetext={fmt(end)}
          onPointerDown={drag('end')} onKeyDown={keys('end', end)}><b /></div>
      </div>
      <p className="vtrim-t"><span>{fmt(start)} – {fmt(end)}</span><b>{Math.round((end - start) * 10) / 10} s</b>{duration > max && <span className="muted">of {fmt(duration)} · max {max} s</span>}</p>
    </div>
  );
}

/** A video's real length. Recorded WebM files often report Infinity until you seek far past the end. */
export async function videoDuration(url: string): Promise<number> {
  const v = document.createElement('video');
  v.src = url; v.muted = true; v.preload = 'metadata';
  try {
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
    if (Number.isFinite(v.duration) && v.duration > 0) return v.duration;
    await new Promise<void>((res) => { v.ondurationchange = () => { if (Number.isFinite(v.duration)) res(); }; v.currentTime = 1e9; setTimeout(res, 3000); });
    return Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
  } finally { v.removeAttribute('src'); v.load(); }
}
