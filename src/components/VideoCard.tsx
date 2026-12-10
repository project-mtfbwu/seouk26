import { useState } from 'react';
import type { Attachment } from '../lib/types';
import { mediaUrl } from '../lib/store';
import { fmtTime, readyForSeeking } from '../lib/recorder';
import { Icon } from './Icon';

/** Encrypted poster until tapped; then decrypts and plays inline. */
export function VideoCard({ a }: { a: Attachment }) {
  const [url, setUrl] = useState<string>();
  const [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    try { setUrl(await mediaUrl(a)); } finally { setLoading(false); }
  }
  if (url) return (
    <div className="video-card">
      <video src={url} controls autoPlay playsInline poster={a.thumb}
        onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.duration === Infinity) void readyForSeeking(v).then(() => v.play()); }} />
    </div>
  );
  return (
    <button className="video-card poster" onClick={load} aria-label="Play video journal">
      {a.thumb ? <img src={a.thumb} alt="" /> : <div className="poster-blank" />}
      <span className="poster-play"><Icon name={loading ? 'loading' : 'play'} spin={loading} /></span>
      <span className="poster-dur mono"><Icon name="device-camera-video" /> {fmtTime(a.duration)}</span>
    </button>
  );
}
