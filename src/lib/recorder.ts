/** MediaRecorder helpers for voice notes and video journals (W3C MediaStream Recording). */

const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/ogg;codecs=opus'];
const VIDEO_TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
const pick = (list: string[]) => list.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';

export const VIDEO_MAX_SECONDS = 5 * 60;
export const AUDIO_MAX_SECONDS = 15 * 60;

/** Downsample loudness samples to `bars` values in 0..1 (WhatsApp-style waveform). */
export function toPeaks(samples: number[], bars = 48): number[] {
  if (!samples.length) return Array(bars).fill(0.05);
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    const s = samples.slice(Math.floor((i * samples.length) / bars), Math.max(Math.floor(((i + 1) * samples.length) / bars), Math.floor((i * samples.length) / bars) + 1));
    out.push(Math.max(...s));
  }
  const max = Math.max(...out, 0.01);
  return out.map((v) => Math.max(0.14, Math.min(1, v / max)));
}

export interface AudioTake { blob: Blob; mime: string; duration: number; peaks: number[] }

export interface AudioSession {
  stop(): Promise<AudioTake>;
  cancel(): void;
  pause(): void;
  resume(): void;
  paused(): boolean;
  /** most recent loudness 0..1, for the live meter */
  level(): number;
  elapsed(): number;
}

/**
 * Mic settings for a natural voice. Echo cancellation and automatic gain are off:
 * nothing plays while you record, and both thin and brighten speech (on iPhone they
 * switch on the phone-call voice mode). Light noise suppression stays on for outdoors.
 */
const VOICE: MediaTrackConstraints = { channelCount: 1, echoCancellation: false, autoGainControl: false, noiseSuppression: true };

export async function startAudio(): Promise<AudioSession> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: VOICE });
  const mime = pick(AUDIO_TYPES);
  const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const samples: number[] = [];
  let last = 0;
  let pausedAt = 0, pausedTotal = 0;
  const tick = setInterval(() => {
    if (pausedAt) { last = 0; return; }
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    last = Math.min(1, Math.sqrt(sum / buf.length) * 4);
    samples.push(last);
  }, 50);

  const started = performance.now();
  rec.start(250);
  let closed = false; // stop() then an unmount cancel() must not close twice
  const cleanup = () => { if (closed) return; closed = true; clearInterval(tick); stream.getTracks().forEach((t) => t.stop()); void ctx.close().catch(() => undefined); };

  const elapsed = () => ((pausedAt || performance.now()) - started - pausedTotal) / 1000;
  return {
    level: () => last,
    elapsed,
    paused: () => !!pausedAt,
    pause() { if (rec.state === 'recording') { rec.pause(); pausedAt = performance.now(); } },
    resume() { if (rec.state === 'paused') { rec.resume(); pausedTotal += performance.now() - pausedAt; pausedAt = 0; } },
    cancel() { rec.onstop = null; if (rec.state !== 'inactive') rec.stop(); cleanup(); },
    stop() {
      return new Promise((resolve) => {
        const duration = elapsed();
        rec.onstop = () => {
          cleanup();
          const type = rec.mimeType || mime || 'audio/webm';
          resolve({ blob: new Blob(chunks, { type }), mime: type, duration, peaks: toPeaks(samples) });
        };
        rec.stop();
      });
    },
  };
}

export async function openCamera(facingMode: 'user' | 'environment') {
  return navigator.mediaDevices.getUserMedia({
    video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    audio: VOICE,
  });
}

export function recordVideo(stream: MediaStream) {
  const mime = pick(VIDEO_TYPES);
  // ~1.6 Mbit/s keeps a 5-minute entry near 62 MB, under the Worker's 100 MB request cap.
  const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 1_600_000, audioBitsPerSecond: 64_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const started = performance.now();
  rec.start(1000);
  return {
    elapsed: () => (performance.now() - started) / 1000,
    stop: () => new Promise<{ blob: Blob; mime: string; duration: number }>((resolve) => {
      const duration = (performance.now() - started) / 1000;
      rec.onstop = () => {
        const type = (rec.mimeType || mime || 'video/webm').split(';')[0];
        resolve({ blob: new Blob(chunks, { type }), mime: type, duration });
      };
      rec.stop();
    }),
  };
}

/** A small JPEG poster frame, stored inside the encrypted note. */
export async function posterFrame(video: HTMLVideoElement, width = 320): Promise<string> {
  const c = document.createElement('canvas');
  const ratio = video.videoHeight / video.videoWidth || 9 / 16;
  c.width = width; c.height = Math.round(width * ratio);
  c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}

export const fmtTime = (s: number) => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
};

/**
 * Chrome's MediaRecorder writes WebM without a duration or cues, so the
 * element reports Infinity and cannot seek. Seeking far past the end makes the
 * browser scan the file and learn the real duration; then we go back to 0.
 */
export function readyForSeeking(el: HTMLMediaElement): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { el.currentTime = 0; resolve(); };
    const check = () => {
      if (el.duration !== Infinity && !Number.isNaN(el.duration)) return resolve();
      el.addEventListener('durationchange', function h() {
        if (el.duration === Infinity) return;
        el.removeEventListener('durationchange', h); done();
      });
      el.currentTime = 1e101;
    };
    if (el.readyState >= 1) check(); else el.addEventListener('loadedmetadata', check, { once: true });
    setTimeout(resolve, 3000); // never block playback on this
  });
}
