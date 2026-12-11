/**
 * Prepares recordings for Whisper on the device.
 *
 * Measured on 11 Dec 2026 (docs/plan/ai.md): one 4 min 41 s request took 44 s;
 * the same audio as 15 s pieces sent in parallel took 8.2 s. So long recordings
 * are decoded here, cut at the quietest moment near each 15 s mark (so words are
 * not split), and sent as 8-bit µ-law WAV at 16 kHz (16 KB/s, which Whisper accepts).
 */
export const SAMPLE_RATE = 16000;
export const CHUNK_SEC = 15;
/** Recordings up to this long are sent as the original compressed file in one request. */
export const DIRECT_MAX_SEC = 20;

export interface Piece { wav: Uint8Array; offset: number; sec: number }

/** ITU-T G.711 µ-law, one 16-bit sample to one byte. */
export function muLaw(sample: number): number {
  const BIAS = 0x84, CLIP = 32635;
  let s = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
  const sign = s < 0 ? 0x80 : 0;
  if (sign) s = -s;
  if (s > CLIP) s = CLIP;
  s += BIAS;
  let exp = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exp > 0; mask >>= 1) exp--;
  const mant = (s >> (exp + 3)) & 0x0f;
  return ~(sign | (exp << 4) | mant) & 0xff;
}

/** WAV file, format 7 (µ-law), mono, 8-bit. */
export function wavMuLaw(pcm: Float32Array, rate = SAMPLE_RATE): Uint8Array {
  const out = new Uint8Array(44 + pcm.length);
  const v = new DataView(out.buffer);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 7, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  str(36, 'data'); v.setUint32(40, pcm.length, true);
  for (let i = 0; i < pcm.length; i++) out[44 + i] = muLaw(pcm[i]);
  return out;
}

/**
 * Where to cut each piece: near every `chunk` seconds, at the quietest 50 ms frame
 * in the last 4 s before the mark. Returns sample offsets, first 0, last pcm.length.
 */
export function cutPoints(pcm: Float32Array, rate = SAMPLE_RATE, chunk = CHUNK_SEC): number[] {
  const frame = Math.round(rate * 0.05);
  const cuts = [0];
  let start = 0;
  while (pcm.length - start > chunk * rate * 1.15) {
    const lo = start + (chunk - 4) * rate, hi = start + chunk * rate;
    let best = hi, bestE = Infinity;
    for (let f = lo; f + frame <= hi; f += frame) {
      let e = 0;
      for (let i = f; i < f + frame; i++) e += pcm[i] * pcm[i];
      if (e < bestE) { bestE = e; best = f + (frame >> 1); }
    }
    cuts.push(best);
    start = best;
  }
  cuts.push(pcm.length);
  return cuts;
}

export function split(pcm: Float32Array, rate = SAMPLE_RATE): Piece[] {
  const cuts = cutPoints(pcm, rate);
  const out: Piece[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const part = pcm.subarray(cuts[i], cuts[i + 1]);
    out.push({ wav: wavMuLaw(part, rate), offset: cuts[i] / rate, sec: part.length / rate });
  }
  return out;
}

/** Decode any recording (voice or the sound of a video) to mono 16 kHz samples. */
export async function decodeMono16k(bytes: Uint8Array): Promise<Float32Array> {
  const buf = bytes.slice().buffer;
  let decoded: AudioBuffer;
  try {
    decoded = await new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE).decodeAudioData(buf);
  } catch {
    // Older Safari refuses a 16 kHz context: decode at 44.1 kHz and average down.
    decoded = await new OfflineAudioContext(1, 44100, 44100).decodeAudioData(bytes.slice().buffer);
  }
  const n = decoded.length, ch = decoded.numberOfChannels;
  let mono = decoded.getChannelData(0);
  if (ch > 1) {
    mono = new Float32Array(n);
    for (let c = 0; c < ch; c++) { const d = decoded.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / ch; }
  }
  if (decoded.sampleRate === SAMPLE_RATE) return mono;
  const ratio = decoded.sampleRate / SAMPLE_RATE;
  const out = new Float32Array(Math.floor(n / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio), b = Math.min(n, Math.floor((i + 1) * ratio));
    let s = 0; for (let j = a; j < b; j++) s += mono[j];
    out[i] = s / Math.max(1, b - a);
  }
  return out;
}
