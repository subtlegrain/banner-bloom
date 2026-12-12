import { describe, expect, it } from 'vitest';
import { createNoise2, createRng, hashBytes, hashString, mixSeed } from '../src/core/prng';
import { contrastRatio, hexToRgb, minContrastWithScrim, pickInk, solveScrim, type RGB } from '../src/core/color';
import { PALETTES, paletteRgb } from '../src/core/palettes';
import { decodeSpec, encodeSpec, gallerySpecs, normalizeSpec, PRESETS, TILE_COUNT } from '../src/core/spec';
import { isoPrism, layoutText, marchingSquares, nearestEdges, polygonArea, traceFlow, truchetCells } from '../src/core/geometry';

describe('seeded randomness', () => {
  it('hash(title) is stable and sensitive', () => {
    expect(hashString('banner-bloom')).toBe(hashString('banner-bloom'));
    expect(hashString('banner-bloom')).not.toBe(hashString('banner-blooM'));
  });
  it('same seed -> same sequence, different seed -> different sequence', () => {
    const seq = (s: number) => { const r = createRng(s); return Array.from({ length: 8 }, () => r.next()); };
    expect(seq(42)).toEqual(seq(42));
    expect(seq(42)).not.toEqual(seq(43));
    expect(seq(7).every((v) => v >= 0 && v < 1)).toBe(true);
  });
  it('noise is deterministic per seed and bounded', () => {
    const a = createNoise2(createRng(1)), b = createNoise2(createRng(1)), c = createNoise2(createRng(2));
    let diff = 0;
    for (let i = 0; i < 200; i++) {
      const x = i * 0.137, y = i * 0.071;
      expect(a(x, y)).toBe(b(x, y));
      expect(Math.abs(a(x, y))).toBeLessThanOrEqual(1.01);
      if (a(x, y) !== c(x, y)) diff++;
    }
    expect(diff).toBeGreaterThan(150);
  });
  it('mixSeed and hashBytes spread values', () => {
    const s = new Set(Array.from({ length: 100 }, (_, i) => mixSeed(123, i)));
    expect(s.size).toBe(100);
    expect(hashBytes([1, 2, 3])).not.toBe(hashBytes([1, 2, 4]));
  });
});

describe('color and contrast', () => {
  it('WCAG contrast of black on white is 21', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
  });
  it('solveScrim reaches 4.5:1 for every sample of every palette accent', () => {
    for (let i = 0; i < PALETTES.length; i++) {
      const p = paletteRgb(i);
      const samples: RGB[] = [p.bg, p.bg2, ...p.colors, [255, 255, 255], [128, 128, 128], [0, 0, 0]];
      const { ink, scrim } = pickInk(samples, p.ink, p.dark);
      const a = solveScrim(samples, ink, scrim, 4.5);
      expect(minContrastWithScrim(samples, ink, scrim, a)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(ink, scrim)).toBeGreaterThanOrEqual(4.5); // an opaque scrim always suffices
    }
  });
  it('needs no scrim when the background already contrasts', () => {
    expect(solveScrim([[10, 10, 20]], [255, 255, 255], [0, 0, 0])).toBe(0);
  });
  it('palettes are well formed (~10 curated)', () => {
    expect(PALETTES.length).toBeGreaterThanOrEqual(10);
    for (const p of PALETTES) { expect(p.colors.length).toBe(5); expect(hexToRgb(p.bg)).toHaveLength(3); }
  });
});

describe('specs, gallery and share hash', () => {
  it('gallery is 12 tiles: 6 generators x 2 variants, deterministic in title', () => {
    const a = gallerySpecs('banner-bloom', 'sub', 0, 0);
    expect(a).toHaveLength(TILE_COUNT);
    expect(new Set(a.map((s) => s.gen)).size).toBe(6);
    for (let g = 0; g < 6; g++) {
      const pair = a.filter((s) => s.gen === g);
      expect(pair).toHaveLength(2);
      expect(pair[0].palette).not.toBe(pair[1].palette);
      expect(pair[0].seed).not.toBe(pair[1].seed);
    }
    expect(gallerySpecs('banner-bloom', 'sub', 0, 0)).toEqual(a);
    expect(gallerySpecs('other', 'sub', 0, 0).map((s) => s.seed)).not.toEqual(a.map((s) => s.seed));
    expect(gallerySpecs('banner-bloom', 'sub', 1, 0).map((s) => s.seed)).not.toEqual(a.map((s) => s.seed));
  });
  it('round-trips through a plain #b-<base36> hash, including unicode', () => {
    const spec = normalizeSpec({ gen: 4, palette: 9, seed: 0xfedcba98, layout: 2, preset: 3, font: 2, density: 0, scale: 100, weight: 7, textSize: 63, title: 'Ünïcode ✿ bloom', subtitle: 'a b c' });
    const h = encodeSpec(spec);
    expect(h).toMatch(/^b-[0-9a-z]+$/);
    expect(decodeSpec('#' + h)).toEqual(spec);
    expect(decodeSpec('#nope')).toBeNull();
    expect(decodeSpec('#b-zz')).toBeNull();
  });
  it('normalizeSpec clamps hostile input', () => {
    const s = normalizeSpec({ gen: 99, palette: -3, density: 1e9, title: 'x'.repeat(500) });
    expect(s.gen).toBe(5); expect(s.palette).toBe(0); expect(s.density).toBe(100); expect(s.title.length).toBe(60);
  });
  it('size presets match the spec', () => {
    expect(PRESETS.map((p) => `${p.w}x${p.h}`)).toEqual(['1280x640', '1200x630', '1500x500', '1080x1080']);
  });
});

describe('geometry', () => {
  it('traceFlow follows a constant field and stops outside bounds', () => {
    const pts = traceFlow(0, 50, 500, 2, () => 0, 100, 100, 0);
    expect(pts[1]).toEqual([2, 50]);
    expect(pts.at(-1)![0]).toBeLessThanOrEqual(100);
    expect(pts.length).toBe(51);
  });
  it('marchingSquares finds a circle contour', () => {
    const cols = 20, rows = 20, v = new Float32Array(21 * 21);
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) v[j * 21 + i] = Math.hypot(i - 10, j - 10);
    const segs = marchingSquares(v, cols, rows, 5);
    expect(segs.length).toBeGreaterThan(20);
    for (const [x1, y1] of segs) expect(Math.hypot(x1 - 10, y1 - 10)).toBeCloseTo(5, 0);
  });
  it('truchetCells tile the whole canvas exactly', () => {
    const cells = truchetCells(300, 200, 50, createRng(3), 0.5);
    const area = cells.reduce((a, c) => a + c.s * c.s, 0);
    expect(area).toBe(300 * 200);
  });
  it('nearestEdges respects k and maxD with no duplicates', () => {
    const pts: [number, number][] = [[0, 0], [1, 0], [2, 0], [50, 50]];
    const e = nearestEdges(pts, 2, 3);
    expect(e.every(([, , d]) => d <= 3)).toBe(true);
    expect(e.some(([i, j]) => i === 3 || j === 3)).toBe(false);
    expect(new Set(e.map(([i, j]) => `${Math.min(i, j)}-${Math.max(i, j)}`)).size).toBe(e.length);
  });
  it('isoPrism faces have the expected areas', () => {
    const f = isoPrism(0, 0, 1, 10, 0, 0);
    expect(polygonArea(f.top)).toBeCloseTo(100, 5); // rhombus: 2t * t
    expect(polygonArea(f.left)).toBeCloseTo(100, 5);
  });
  it('layoutText keeps the title inside the canvas for every layout', () => {
    const measure = (t: string, px: number) => t.length * px * 0.6;
    for (const layout of ['center', 'left', 'bottom'] as const) {
      const L = layoutText(1280, 640, layout, 50, 'a very long project title that must shrink', 'subtitle words here that wrap', measure);
      expect(L.box.x).toBeGreaterThanOrEqual(0);
      expect(L.box.x + L.box.w).toBeLessThanOrEqual(1280);
      expect(L.box.y).toBeGreaterThanOrEqual(0);
      expect(L.box.y + L.box.h).toBeLessThanOrEqual(640);
      expect(L.subLines.length).toBeLessThanOrEqual(2);
    }
  });
});
