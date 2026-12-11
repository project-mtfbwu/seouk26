// Reusable UX checks for one screen state. Each phase runs these on every screen it touches.
// 1. nothing wider than the screen (sideways scrolling)
// 2. every visible control is at least 44×44 CSS px (WCAG 2.5.5 target size; 2.5.8 AA asks 24)
// 3. named primary actions are on screen and not covered (by the tab bar, FAB, keyboard sheet…)
// 4. every control has an accessible name
// 5. axe-core: no serious or critical violations
const fs = require('fs');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

async function uxCheck(page, label, { primary = [], scope = 'body', minTarget = 44 } = {}) {
  const issues = await page.evaluate(({ primary, scope, minTarget }) => {
    const out = [];
    const W = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > W + 1) out.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${W})`);
    const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < innerHeight; };
    const root = document.querySelector(scope) || document.body;
    const controls = [...root.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=checkbox], [role=tab]')].filter(visible);
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.id || el.className).trim().slice(0, 40);
      // inline text links inside sentences are exempt (WCAG 2.5.8 exception)
      const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline';
      if (!inline && !['INPUT', 'TEXTAREA'].includes(el.tagName) && (r.width < minTarget - 0.5 || r.height < minTarget - 0.5)) out.push(`small target ${Math.round(r.width)}×${Math.round(r.height)}: ${name}`);
      const labelled = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.textContent.trim() || (el.id && document.querySelector(`label[for="${el.id}"]`)) || el.closest('label') || el.getAttribute('title');
      if (!labelled) out.push(`no accessible name: ${el.outerHTML.slice(0, 80)}`);
    }
    for (const sel of primary) {
      const el = document.querySelector(sel);
      if (!el) { out.push(`primary action missing: ${sel}`); continue; }
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > W) { out.push(`primary action off screen: ${sel} (${Math.round(r.top)}–${Math.round(r.bottom)} of ${innerHeight})`); continue; }
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !(el === hit || el.contains(hit))) out.push(`primary action covered: ${sel} by ${hit ? hit.className || hit.tagName : 'nothing'}`);
    }
    return out;
  }, { primary, scope, minTarget });
  await page.evaluate(AXE);
  const axe = await page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] });
    return r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `axe ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  });
  const all = [...new Set([...issues, ...axe])];
  console.log(all.length ? `✗ UX ${label}:\n    ${all.join('\n    ')}` : `✓ UX ${label}`);
  return all;
}
module.exports = { uxCheck };
