/**
 * Makes the share-card video offline, frame by frame (WebCodecs via Mediabunny, MPL-2.0).
 * Each output frame gets an exact timestamp, so a slow phone takes longer but never drops frames;
 * recording the screen in real time (MediaRecorder) drops every frame that is late.
 */
export const FPS = 30;

/** Whether this browser can encode H.264 itself (Safari 16.4+, Chrome, Edge). */
export function canRenderOffline() {
  return typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined';
}

type Frame = HTMLCanvasElement | OffscreenCanvas;

export async function renderCardVideo(o: {
  file: Blob; start: number; end: number; sound: boolean; canvas: HTMLCanvasElement;
  draw: (frame: Frame, t: number) => void; onProgress: (t: number) => void; signal: { cancelled: boolean };
}): Promise<Blob> {
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(o.file), formats: mb.ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt || !(await vt.canDecode())) throw new Error('cannot decode this video');
    const { width, height } = o.canvas;
    const codec = await mb.getFirstEncodableVideoCodec(['avc'], { width, height });
    if (!codec) throw new Error('cannot encode H.264 here');
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const video = new mb.CanvasSource(o.canvas, { codec, bitrate: 6_000_000, keyFrameInterval: 2 });
    output.addVideoTrack(video, { frameRate: FPS });

    // sound: the chosen part of the original track, re-encoded as AAC (skipped where it can't be)
    const at = o.sound ? await input.getPrimaryAudioTrack() : null;
    let audio: InstanceType<typeof mb.AudioBufferSource> | undefined;
    if (o.sound) {
      const aCodec = at && (await at.canDecode()) ? await mb.getFirstEncodableAudioCodec(['aac', 'opus']) : null;
      if (at && !aCodec) throw new Error('cannot encode sound here'); // the caller records live instead, with sound
      if (aCodec) { audio = new mb.AudioBufferSource({ codec: aCodec, bitrate: 128_000 }); output.addAudioTrack(audio); }
    }
    await output.start();

    // one time base for picture and sound: the file's earliest timestamp (what a <video> calls 0)
    const first = await input.getFirstTimestamp();
    const n = Math.max(1, Math.round((o.end - o.start) * FPS));
    const times = Array.from({ length: n }, (_, i) => first + o.start + i / FPS);
    const sink = new mb.CanvasSink(vt, { poolSize: 2 });
    let i = 0;
    for await (const wc of sink.canvasesAtTimestamps(times)) {
      if (o.signal.cancelled) break;
      if (wc) o.draw(wc.canvas, o.start + i / FPS);
      await video.add(i / FPS, 1 / FPS);
      i++;
      if (i % 3 === 0) { o.onProgress(i / FPS); await new Promise((r) => setTimeout(r)); } // let the progress bar paint
    }
    if (o.signal.cancelled) { await output.cancel(); throw new DOMException('cancelled', 'AbortError'); }

    if (audio && at) {
      const from = first + o.start, to = first + o.end;
      const parts: { b: AudioBuffer; t: number }[] = [];
      for await (const w of new mb.AudioBufferSink(at).buffers(from, to)) parts.push({ b: w.buffer, t: w.timestamp });
      if (parts.length) {
        const rate = parts[0].b.sampleRate, ch = parts[0].b.numberOfChannels;
        const len = Math.round((o.end - o.start) * rate);
        const clip = new AudioBuffer({ length: len, sampleRate: rate, numberOfChannels: ch });
        for (const p of parts) {
          const at0 = Math.round((p.t - from) * rate); // where this piece lands in the clip
          for (let c = 0; c < ch; c++) {
            const src = p.b.getChannelData(Math.min(c, p.b.numberOfChannels - 1));
            const s = Math.max(0, -at0), e = Math.min(src.length, len - at0);
            if (e > s) clip.getChannelData(c).set(src.subarray(s, e), at0 + s);
          }
        }
        await audio.add(clip);
      }
    }
    await output.finalize();
    return new Blob([target.buffer!], { type: 'video/mp4' });
  } finally { input.dispose(); }
}
