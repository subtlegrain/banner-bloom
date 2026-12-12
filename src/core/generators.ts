/**
 * The six generators. Each paints the full canvas from a seeded rng + noise,
 * using only the 2D context it is handed (no document access).
 */
import { createNoise2, createRng, fbm, type Noise2, type Rng } from './prng';
import { mix, ramp, rgba, shade, type RGB } from './color';
import type { PaletteRgb } from './palettes';
import { isoPrism, marchingSquares, nearestEdges, traceFlow, truchetCells, type Pt } from './geometry';

export type Ctx = CanvasRenderingContext2D;

export interface ArtParams { density: number; scale: number; weight: number } // each 0..1

interface Art {
  ctx: Ctx; w: number; h: number; u: number;
  rng: Rng; noise: Noise2; pal: PaletteRgb; p: ArtParams;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const css = (c: RGB) => rgba(c, 1);

function baseGradient(a: Art, angle = 0.35) {
  const { ctx, w, h, pal } = a;
  const g = ctx.createLinearGradient(0, 0, w * Math.cos(angle) + w * 0.2, h + w * Math.sin(angle));
  g.addColorStop(0, css(pal.bg));
  g.addColorStop(1, css(pal.bg2));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function glow(a: Art, x: number, y: number, r: number, c: RGB, alpha: number) {
  const g = a.ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(c, alpha));
  g.addColorStop(1, rgba(c, 0));
  a.ctx.fillStyle = g;
  a.ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function grain(a: Art, amount: number) {
  const { ctx, w, h } = a;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let s = (a.rng.next() * 4294967296) >>> 0;
  for (let i = 0; i < d.length; i += 4) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    const n = (((s >>> 0) / 4294967296) - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

function vignette(a: Art, strength: number) {
  const { ctx, w, h, pal } = a;
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.62);
  g.addColorStop(0, rgba(pal.dark, 0));
  g.addColorStop(1, rgba(pal.dark, strength));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

// 1. Flow field --------------------------------------------------------------
function flow(a: Art) {
  const { ctx, w, h, u, rng, noise, pal, p } = a;
  baseGradient(a);
  for (let k = 0; k < 3; k++) glow(a, rng.range(0, w), rng.range(0, h), Math.max(w, h) * 0.5, pal.colors[1 + k], 0.25);
  const freq = lerp(0.0019, 0.0006, p.scale) / u;
  const twist = rng.range(1.0, 2.0);
  const bias = rng.range(0, Math.PI * 2);
  const angleAt = (x: number, y: number) => bias + fbm(noise, x * freq, y * freq, 2) * Math.PI * twist;
  // Counts are resolution independent: u already scales every length.
  const n = Math.round(lerp(900, 3600, p.density));
  ctx.lineCap = 'round';
  ctx.globalCompositeOperation = pal.bg[0] + pal.bg[1] + pal.bg[2] > 450 ? 'multiply' : 'lighter';
  const lighter = ctx.globalCompositeOperation === 'lighter';
  for (let i = 0; i < n; i++) {
    const x = rng.range(-20, w + 20), y = rng.range(-20, h + 20);
    const pts = traceFlow(x, y, rng.int(50, 170), 3.2 * u, angleAt, w, h);
    if (pts.length < 3) continue;
    const t = (fbm(noise, x * freq * 0.4 + 40, y * freq * 0.4) + 1) / 2;
    const c = ramp(pal.colors, Math.min(1, t * 1.15));
    ctx.strokeStyle = rgba(c, lighter ? 0.3 : 0.45);
    ctx.lineWidth = lerp(0.5, 2.8, p.weight) * u * 2 * rng.range(0.4, 1.4);
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  vignette(a, 0.45);
}

// 2. Gradient mesh -------------------------------------------------------------
function mesh(a: Art) {
  const { ctx, w, h, rng, pal, p } = a;
  ctx.fillStyle = css(mix(pal.bg2, pal.colors[2], 0.3));
  ctx.fillRect(0, 0, w, h);
  const cols = 3, rows = 2;
  const blobs = Math.round(lerp(6, 12, p.density));
  const big = Math.max(w, h) * lerp(0.22, 0.5, p.scale);
  const tones = [pal.bg2, ...pal.colors];
  for (let b = 0; b < blobs; b++) {
    const gx = (b % cols + rng.range(0.05, 0.95)) / cols * w;
    const gy = (Math.floor(b / cols) % rows + rng.range(0.05, 0.95)) / rows * h;
    const c = tones[(b * 2 + rng.int(0, 5)) % tones.length];
    glow(a, gx, gy, big * rng.range(0.7, 1.4), c, rng.range(0.7, 1));
  }
  // Silky ribbons
  ctx.globalCompositeOperation = 'soft-light';
  for (let r = 0; r < 5; r++) {
    const y0 = rng.range(0, h);
    ctx.strokeStyle = rgba(r % 2 ? [255, 255, 255] : pal.dark, 0.5);
    ctx.lineWidth = lerp(0.04, 0.16, p.weight) * h;
    ctx.beginPath();
    ctx.moveTo(-w * 0.1, y0);
    ctx.bezierCurveTo(w * 0.3, y0 + rng.range(-h, h), w * 0.7, y0 + rng.range(-h, h), w * 1.1, rng.range(0, h));
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  grain(a, 16);
}

// 3. Contour lines -------------------------------------------------------------
function contour(a: Art) {
  const { ctx, w, h, u, rng, noise, pal, p } = a;
  const freq = lerp(0.0024, 0.0009, p.scale) / u;
  const ox = rng.range(0, 1000), oy = rng.range(0, 1000);
  const field = (x: number, y: number) => (fbm(noise, ox + x * freq, oy + y * freq, 3) + 1) / 2;
  const levels = Math.round(lerp(8, 22, p.density));
  // Banded fill
  const stops = [pal.bg, pal.bg2, ...pal.colors.slice(0, 4)];
  const band: RGB[] = [];
  for (let l = 0; l <= levels; l++) band.push(ramp(stops, l / levels));
  const step = w > 600 ? 2 : 1;
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const v = field(x + step / 2, y + step / 2);
      const c = band[Math.max(0, Math.min(levels, Math.floor(v * levels * 1.25 - levels * 0.12)))];
      for (let yy = y; yy < Math.min(h, y + step); yy++) for (let xx = x; xx < Math.min(w, x + step); xx++) {
        const o = (yy * w + xx) * 4;
        d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  // Contour strokes via marching squares
  const cell = Math.max(2, 5 * u);
  const cols = Math.ceil(w / cell), rows = Math.ceil(h / cell);
  const vals = new Float32Array((cols + 1) * (rows + 1));
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) vals[j * (cols + 1) + i] = field(i * cell, j * cell) * 1.25 - 0.12;
  const ink = pal.bg[0] + pal.bg[1] + pal.bg[2] > 450 ? pal.dark : pal.colors[4];
  ctx.lineCap = 'round';
  for (let l = 1; l < levels; l++) {
    const segs = marchingSquares(vals, cols, rows, l / levels);
    const major = l % 4 === 0;
    ctx.strokeStyle = rgba(ink, major ? 0.85 : 0.42);
    ctx.lineWidth = lerp(0.5, 2.2, p.weight) * u * 2 * (major ? 1.8 : 1);
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of segs) { ctx.moveTo(x1 * cell, y1 * cell); ctx.lineTo(x2 * cell, y2 * cell); }
    ctx.stroke();
  }
  vignette(a, 0.3);
}

// 4. Truchet tiles ---------------------------------------------------------------
function truchet(a: Art) {
  const { ctx, w, h, u, rng, noise, pal, p } = a;
  ctx.fillStyle = css(pal.bg);
  ctx.fillRect(0, 0, w, h);
  const size = lerp(70, 180, p.scale) * u * 2;
  const cells = truchetCells(w, h, size, rng, lerp(0.05, 0.55, p.density), 8 * u);
  const freq = 1.6 / Math.max(w, h);
  ctx.lineCap = 'butt';
  for (const c of cells) {
    const t = (noise(c.x * freq + 9, c.y * freq) + 1) / 2;
    const col = ramp(pal.colors, t);
    const bw = c.s * lerp(0.16, 0.42, p.weight);
    ctx.fillStyle = css(mix(pal.bg, pal.bg2, (noise(c.x * freq * 3, c.y * freq * 3) + 1) / 2));
    ctx.fillRect(c.x, c.y, c.s + 0.5, c.s + 0.5);
    ctx.save();
    ctx.beginPath(); ctx.rect(c.x, c.y, c.s, c.s); ctx.clip();
    const r = c.s / 2;
    const corners: [Pt, number][] = c.rot
      ? [[[c.x, c.y], 0], [[c.x + c.s, c.y + c.s], Math.PI]]
      : [[[c.x + c.s, c.y], Math.PI / 2], [[c.x, c.y + c.s], -Math.PI / 2]];
    // shadow band then colored band for depth
    for (const pass of [0, 1]) {
      ctx.strokeStyle = pass ? css(col) : rgba(pal.dark, 0.55);
      ctx.lineWidth = pass ? bw : bw * 1.35;
      for (const [[cx, cy], st] of corners) {
        ctx.beginPath(); ctx.arc(cx, cy, r, st, st + Math.PI / 2); ctx.stroke();
      }
    }
    ctx.strokeStyle = rgba(shade(col, 0.45), 0.55);
    ctx.lineWidth = Math.max(0.5, bw * 0.12);
    for (const [[cx, cy], st] of corners) { ctx.beginPath(); ctx.arc(cx, cy, r - bw * 0.25, st, st + Math.PI / 2); ctx.stroke(); }
    ctx.restore();
  }
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, 'rgba(255,255,255,0.10)');
  g.addColorStop(1, rgba(pal.dark, 0.35));
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}

// 5. Constellation -----------------------------------------------------------------
function constellation(a: Art) {
  const { ctx, w, h, u, rng, pal, p } = a;
  const dark = mix(pal.bg, pal.dark, 0.5);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, css(dark)); g.addColorStop(1, css(mix(pal.bg2, pal.colors[0], 0.4)));
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 5; k++) glow(a, rng.range(0, w), rng.range(0, h), Math.max(w, h) * rng.range(0.25, 0.55), pal.colors[rng.int(1, 3)], 0.28);
  // dust
  const dust = 900;
  for (let i = 0; i < dust; i++) {
    ctx.fillStyle = rgba(pal.colors[4], rng.range(0.05, 0.4));
    const s = rng.range(0.4, 1.3) * u * 2;
    ctx.fillRect(rng.range(0, w), rng.range(0, h), s, s);
  }
  // stars in clusters
  const n = Math.round(lerp(70, 220, p.density));
  const centers: Pt[] = Array.from({ length: 4 }, () => [rng.range(0.1, 0.9) * w, rng.range(0.1, 0.9) * h]);
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    if (rng.chance(0.55)) { const c = rng.pick(centers); pts.push([c[0] + rng.gauss() * w * 0.12, c[1] + rng.gauss() * h * 0.18]); }
    else pts.push([rng.range(0, w), rng.range(0, h)]);
  }
  const maxD = lerp(70, 190, p.scale) * u * 2;
  const edges = nearestEdges(pts, 3, maxD);
  ctx.lineWidth = lerp(0.4, 1.8, p.weight) * u * 2;
  for (const [i, j, dd] of edges) {
    ctx.strokeStyle = rgba(pal.colors[3], 0.55 * (1 - dd / maxD) + 0.08);
    ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[j][0], pts[j][1]); ctx.stroke();
  }
  for (const [x, y] of pts) {
    const big = rng.chance(0.15);
    const r = (big ? rng.range(2.2, 4) : rng.range(0.8, 1.8)) * u * 2;
    if (big) glow(a, x, y, r * 7, pal.colors[3], 0.45);
    ctx.fillStyle = css(mix(pal.colors[4], [255, 255, 255], 0.5));
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  vignette(a, 0.5);
}

// 6. Isometric blocks --------------------------------------------------------------
function iso(a: Art) {
  const { ctx, w, h, u, rng, noise, pal, p } = a;
  baseGradient(a, 1.2);
  const t = lerp(46, 18, p.density) * u * 2 * lerp(0.75, 1.35, p.scale);
  const freq = lerp(0.22, 0.08, p.scale);
  const maxZ = lerp(2, 6, p.scale);
  const ox = w / 2, oy = -h * 0.35;
  const n = Math.ceil((w + h * 2.6) / t) + 4;
  const seedOff = rng.range(0, 500);
  const cells: [number, number, number][] = [];
  for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) {
    const sx = ox + (i - j) * t, sy = oy + (i + j) * t * 0.5;
    if (sx < -t * 2 || sx > w + t * 2 || sy < -t * 2 || sy > h + t * (maxZ + 2)) continue;
    const v = (fbm(noise, seedOff + i * freq, j * freq, 2) + 1) / 2;
    const z = Math.max(0.15, Math.round(Math.pow(v, 1.6) * maxZ * 2) / 2);
    cells.push([i, j, z]);
  }
  cells.sort((A, B) => (A[0] + A[1]) - (B[0] + B[1]) || A[0] - B[0]);
  const line = rgba(pal.dark, lerp(0.05, 0.4, p.weight));
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(0.5, lerp(0.3, 1.6, p.weight) * u * 2);
  const poly = (pts: Pt[]) => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]); ctx.closePath(); };
  for (const [i, j, z] of cells) {
    const f = isoPrism(i, j, z, t, ox, oy);
    const c = ramp(pal.colors, Math.min(1, z / maxZ * 1.1));
    poly(f.left); ctx.fillStyle = css(shade(c, -0.28)); ctx.fill(); ctx.strokeStyle = line; ctx.stroke();
    poly(f.right); ctx.fillStyle = css(shade(c, -0.5)); ctx.fill(); ctx.stroke();
    poly(f.top); ctx.fillStyle = css(shade(c, 0.08)); ctx.fill(); ctx.stroke();
  }
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, rgba(pal.bg, 0)); g.addColorStop(1, rgba(pal.dark, 0.35));
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}

export const GENERATOR_FNS = [flow, mesh, contour, truchet, constellation, iso];

export function drawArt(ctx: Ctx, w: number, h: number, gen: number, seed: number, pal: PaletteRgb, p: ArtParams): void {
  const rng = createRng(seed);
  const noise = createNoise2(createRng(seed ^ 0x5bd1e995));
  const u = Math.sqrt((w * h) / (1280 * 640)) / 2; // 0.5 at GitHub size
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  GENERATOR_FNS[gen](({ ctx, w, h, u, rng, noise, pal, p }));
  ctx.restore();
}
