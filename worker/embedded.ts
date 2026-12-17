// Worker entry for `npm run deploy:embedded`: same API, static files served from the bundle.
import { app, scheduled } from './index';
import { SHARE_FRAME_CSP, SHARE_PAGE, shareHtml } from './share';
import { ASSETS } from './assets.gen';
import { edgeRedirect } from './requests';

const SECURITY: Record<string, string> = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'permissions-policy': 'camera=(self), microphone=(self), geolocation=(), payment=()',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'cross-origin-opener-policy': 'same-origin',
};
const cache = new Map<string, Uint8Array>();
const bytes = (path: string) => {
  let b = cache.get(path);
  if (!b) { b = Uint8Array.from(atob(ASSETS[path].b64), (c) => c.charCodeAt(0)); cache.set(path, b); }
  return b;
};

export default {
  scheduled: scheduled as never,
  fetch(req: Request, env: unknown, ctx: ExecutionContext) {
    const early = edgeRedirect(req); if (early) return early;
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) return app.fetch(req, env as never, ctx);
    const share = url.pathname.match(SHARE_PAGE);
    if (share && req.method === 'GET') {
      return shareHtml(env as never, url.origin, share[1], new TextDecoder().decode(bytes('/index.html'))).then((html) => new Response(html, {
        headers: { ...SECURITY, 'content-security-policy': SHARE_FRAME_CSP, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
      }));
    }
    let path = url.pathname === '/' ? '/index.html' : url.pathname;
    if (!ASSETS[path]) {
      if (/\.[a-z0-9]+$/i.test(path)) return new Response('Not found', { status: 404, headers: SECURITY });
      path = '/index.html'; // single-page app fallback
    }
    const cacheControl = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : path === '/sw.js' || path === '/index.html' ? 'no-cache' : 'public, max-age=3600';
    return new Response(req.method === 'HEAD' ? null : bytes(path), {
      headers: { ...SECURITY, 'content-type': ASSETS[path].type, 'cache-control': cacheControl },
    });
  },
} satisfies ExportedHandler;
