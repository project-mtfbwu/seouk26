import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, /api is proxied to `wrangler dev` (Worker + local D1 + R2 in workerd).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
  // Fonts are always separate files: the CSP allows font-src 'self' only, so an inlined data: font would be blocked.
  build: { target: 'es2022', assetsInlineLimit: (file: string) => (/\.woff2?$/.test(file) ? false : undefined) },
});
