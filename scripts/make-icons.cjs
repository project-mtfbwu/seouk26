// One-off: renders the SVG icons to the PNG sizes PWAs and iOS need. Run: node scripts/make-icons.cjs
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const jobs = [['icon.svg', 192, 'icon-192.png'], ['icon.svg', 512, 'icon-512.png'], ['icon-maskable.svg', 512, 'maskable-512.png'], ['icon-maskable.svg', 180, 'apple-touch-icon.png']];
  for (const [src, size, out] of jobs) {
    const svg = fs.readFileSync(path.join(__dirname, '../public', src), 'utf8');
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
    await p.screenshot({ path: path.join(__dirname, '../public/icons', out), omitBackground: true });
  }
  await b.close();
})();
