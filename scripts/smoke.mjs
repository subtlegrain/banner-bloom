// Headless smoke test: boots dist/, checks the wall, determinism, fill, export sizes, contrast.
import puppeteer from 'puppeteer-core';
import { mkdir } from 'node:fs/promises';
import { serve } from './serve.mjs';

const PORT = 4172;
const server = await serve(PORT);
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--headless=new', '--no-sandbox', '--disable-gpu', '--font-render-hinting=none'],
});
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };

try {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewport({ width: 1400, height: 1000, deviceScaleFactor: 1 });
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready === true', { timeout: 30000 });
  ok(true, `__ready after ${Date.now() - t0}ms`);

  // Wall: 12 non-blank thumbnails at 320 wide.
  const wall = await page.evaluate(() => {
    const frames = [...document.querySelectorAll('.frame')];
    return frames.map((f) => {
      const c = [...f.querySelectorAll('canvas')].find((x) => !x.classList.contains('back'));
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let lit = 0, sum = 0, sum2 = 0;
      for (let i = 0; i < d.length; i += 4) { const l = d[i] + d[i + 1] + d[i + 2]; if (d[i + 3] > 0) lit++; sum += l; sum2 += l * l; }
      const n = d.length / 4, mean = sum / n;
      return { w: c.width, h: c.height, fill: lit / n, std: Math.sqrt(sum2 / n - mean * mean) };
    });
  });
  ok(wall.length === 12, `12 tiles rendered (${wall.length})`);
  ok(wall.every((t) => t.w === 320 && t.h === 160), `thumbnails are 320x160`);
  ok(wall.every((t) => t.fill > 0.99 && t.std > 8), `every thumbnail non-blank (min std ${Math.min(...wall.map((t) => t.std)).toFixed(1)})`);

  // Determinism + fill per generator (rendered on offscreen canvases in the page).
  const gen = await page.evaluate(() => {
    const A = window.__app;
    const out = [];
    for (let g = 0; g < 6; g++) {
      const spec = A.normalizeSpec({ gen: g, palette: g + 2, seed: 12345 + g, title: 'banner-bloom', subtitle: 'determinism' });
      const a = A.pixelStats(spec, 320, 160);
      const b = A.pixelStats(spec, 320, 160);
      const c = A.pixelStats({ ...spec, seed: spec.seed + 1 }, 320, 160);
      const full = A.pixelStats(spec, 1280, 640);
      out.push({ g: A.GENERATORS[g], same: a.hash === b.hash, differ: a.hash !== c.hash, fill: Math.min(a.fill, full.fill), colors: full.colors });
    }
    return out;
  });
  for (const r of gen) {
    ok(r.same, `${r.g}: same seed -> identical pixel hash`);
    ok(r.differ, `${r.g}: different seed -> different pixel hash`);
    ok(r.fill > 0.9, `${r.g}: fills ${(r.fill * 100).toFixed(1)}% of pixels (>90%), ${r.colors} colour buckets`);
    ok(r.colors > 40, `${r.g}: genuinely varied (${r.colors} colour buckets)`);
  }

  const bench = await page.evaluate(() => window.__app.benchmark());
  console.log('      render ms (thumb/full):', bench.map((b) => `${b.g} ${b.thumb}/${b.full}`).join(', '));
  ok(bench.every((b) => b.thumb < 250), 'every thumbnail renders in < 250ms');

  // Export blob dimensions per preset.
  const sizes = await page.evaluate(async () => {
    const A = window.__app;
    const res = [];
    for (let p = 0; p < A.PRESETS.length; p++) {
      const s = await A.exportSize(A.normalizeSpec({ ...A.state.specs[p * 2 + 1], preset: p }));
      res.push({ want: `${A.PRESETS[p].w}x${A.PRESETS[p].h}`, got: `${s.width}x${s.height}`, type: s.type, kb: Math.round(s.bytes / 1024) });
    }
    return res;
  });
  for (const s of sizes) ok(s.want === s.got && s.type === 'image/png', `export PNG ${s.got} matches preset ${s.want} (${s.kb} KB)`);

  // Text contrast >= 4.5 for every gallery tile, every layout, at thumb and full resolution.
  const contrast = await page.evaluate(() => {
    const A = window.__app;
    let min = Infinity;
    for (const s of A.state.specs) for (let layout = 0; layout < 3; layout++) {
      min = Math.min(min, A.renderContrast({ ...s, layout }, 320, 160));
    }
    for (const s of A.state.specs) min = Math.min(min, A.renderContrast(s));
    return min;
  });
  ok(contrast >= 4.5, `min text contrast across 48 renders = ${contrast.toFixed(2)}:1 (>= 4.5)`);

  // Typing morphs the wall; same text gives the same art.
  const hashesFor = () => page.evaluate(() => [...document.querySelectorAll('.frame')].map((f) => {
    const c = [...f.querySelectorAll('canvas')].find((x) => !x.classList.contains('back'));
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let h = 0x811c9dc5; for (let i = 0; i < d.length; i += 7) { h ^= d[i]; h = Math.imul(h, 0x01000193); } return h >>> 0;
  }));
  const before = await hashesFor();
  const renders0 = await page.evaluate(() => window.__app.state.galleryRenders);
  await page.evaluate(() => { const el = document.getElementById('title'); el.focus(); el.select(); });
  await page.type('#title', 'aurora-db', { delay: 15 });
  await page.waitForFunction((n) => window.__app.state.galleryRenders > n && window.__app.state.title === 'aurora-db', { timeout: 20000 }, renders0);
  await new Promise((r) => setTimeout(r, 300));
  const after = await hashesFor();
  ok(after.every((h, i) => h !== before[i]), 'typing a new title re-renders all 12 tiles');
  const renders1 = await page.evaluate(() => window.__app.state.galleryRenders);
  await page.evaluate(() => window.__app.setTitle('banner-bloom'));
  await page.waitForFunction((n) => window.__app.state.galleryRenders > n, { timeout: 20000 }, renders1);
  await new Promise((r) => setTimeout(r, 300));
  const back = await hashesFor();
  ok(back.every((h, i) => h === before[i]), 'returning to the same title restores identical art');

  // Hash share round trip + editor.
  const share = await page.evaluate(() => {
    const A = window.__app;
    const s = A.state.specs[4];
    const h = A.encodeSpec(s);
    return { h, ok: JSON.stringify(A.decodeSpec('#' + h)) === JSON.stringify(A.normalizeSpec(s)) };
  });
  ok(/^b-[0-9a-z]+$/.test(share.h) && share.ok, `settings hash round-trips (#${share.h.slice(0, 18)}…)`);

  await mkdir('docs', { recursive: true });
  await page.screenshot({ path: 'docs/screenshot.png', fullPage: true });

  await page.click('.tile:nth-child(3)');
  await page.waitForSelector('#editor:not([hidden])');
  await new Promise((r) => setTimeout(r, 200));
  const ed = await page.evaluate(() => {
    const c = document.getElementById('edCanvas');
    return { w: c.width, h: c.height, badge: document.getElementById('contrastBadge').textContent, contrast: window.__app.state.editorResult.contrast };
  });
  ok(ed.w === 1280 && ed.h === 640 && ed.contrast >= 4.5, `editor renders full res ${ed.w}x${ed.h}, badge "${ed.badge}"`);
  await page.evaluate(() => { const s = document.getElementById('sl-density'); s.value = '90'; s.dispatchEvent(new Event('input')); s.dispatchEvent(new Event('change')); });
  await new Promise((r) => setTimeout(r, 400));
  ok((await page.evaluate(() => window.__app.state.editing.density)) === 90, 'editor slider updates the spec');
  await page.screenshot({ path: 'docs/editor.png' });

  // Deep link opens the editor with the shared banner.
  const page2 = await browser.newPage();
  page2.on('pageerror', (e) => errors.push(String(e)));
  page2.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page2.setViewport({ width: 900, height: 900 });
  await page2.goto(`http://127.0.0.1:${PORT}/#${share.h}`, { waitUntil: 'load' });
  await page2.waitForFunction('window.__ready === true && window.__app.state.editing', { timeout: 30000 });
  ok((await page2.evaluate(() => window.__app.state.editing.gen)) === 2, 'deep link #b-… reopens the shared banner in the editor');

  // Narrow viewport: no horizontal overflow.
  await page2.evaluate(() => window.__app.closeEditor());
  await page2.setViewport({ width: 720, height: 900 });
  const overflow = await page2.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(overflow <= 0, `no horizontal overflow at 720px (${overflow})`);
  await page2.click('#presetSeg button:nth-child(3)');
  await page2.waitForFunction(() => window.__app.state.preset === 2 && document.querySelector('.frame canvas:not(.back)').height === 107, { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 1500));
  await page2.screenshot({ path: 'docs/narrow-x-header.png' });

  ok(errors.length === 0, `zero console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  console.error(e);
  failures++;
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} smoke check(s) failed` : '\nsmoke: all checks passed');
process.exit(failures ? 1 : 0);
