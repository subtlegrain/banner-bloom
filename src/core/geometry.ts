/** Pure geometry helpers used by the generators. No DOM. */
import type { Rng } from './prng';

export type Pt = [number, number];

/** Follow an angle field from (x,y). Stops when leaving the padded bounds. */
export function traceFlow(
  x: number, y: number, steps: number, stepLen: number,
  angleAt: (x: number, y: number) => number, w: number, h: number, pad = 20,
): Pt[] {
  const pts: Pt[] = [[x, y]];
  for (let i = 0; i < steps; i++) {
    const a = angleAt(x, y);
    x += Math.cos(a) * stepLen;
    y += Math.sin(a) * stepLen;
    if (x < -pad || y < -pad || x > w + pad || y > h + pad) break;
    pts.push([x, y]);
  }
  return pts;
}

/**
 * Marching squares on a (cols+1) x (rows+1) grid of values sampled at cell corners.
 * Returns line segments (in grid units) where the field crosses `level`.
 */
export function marchingSquares(values: Float32Array, cols: number, rows: number, level: number): [number, number, number, number][] {
  const segs: [number, number, number, number][] = [];
  const W = cols + 1;
  const lerp = (a: number, b: number) => (level - a) / (b - a || 1e-9);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const tl = values[j * W + i], tr = values[j * W + i + 1];
      const br = values[(j + 1) * W + i + 1], bl = values[(j + 1) * W + i];
      const c = (tl > level ? 8 : 0) | (tr > level ? 4 : 0) | (br > level ? 2 : 0) | (bl > level ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const top: Pt = [i + lerp(tl, tr), j];
      const right: Pt = [i + 1, j + lerp(tr, br)];
      const bottom: Pt = [i + lerp(bl, br), j + 1];
      const left: Pt = [i, j + lerp(tl, bl)];
      const add = (a: Pt, b: Pt) => segs.push([a[0], a[1], b[0], b[1]]);
      switch (c) {
        case 1: case 14: add(left, bottom); break;
        case 2: case 13: add(bottom, right); break;
        case 3: case 12: add(left, right); break;
        case 4: case 11: add(top, right); break;
        case 6: case 9: add(top, bottom); break;
        case 7: case 8: add(left, top); break;
        case 5: add(left, top); add(bottom, right); break;
        case 10: add(top, right); add(left, bottom); break;
      }
    }
  }
  return segs;
}

export interface TruchetCell { x: number; y: number; s: number; rot: 0 | 1 }

/** Square grid covering w x h with optional quadtree subdivision. */
export function truchetCells(w: number, h: number, size: number, rng: Rng, subdivP: number, minSize = 6): TruchetCell[] {
  const out: TruchetCell[] = [];
  const split = (x: number, y: number, s: number, depth: number) => {
    if (depth < 2 && s / 2 >= minSize && rng.chance(subdivP)) {
      const hs = s / 2;
      split(x, y, hs, depth + 1); split(x + hs, y, hs, depth + 1);
      split(x, y + hs, hs, depth + 1); split(x + hs, y + hs, hs, depth + 1);
    } else out.push({ x, y, s, rot: rng.chance(0.5) ? 1 : 0 });
  };
  const cols = Math.ceil(w / size), rows = Math.ceil(h / size);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) split(i * size, j * size, size, 0);
  return out;
}

/** Connect each point to up to k nearest neighbours within maxD. Deduplicated. */
export function nearestEdges(pts: Pt[], k: number, maxD: number): [number, number, number][] {
  const seen = new Set<number>();
  const edges: [number, number, number][] = [];
  const md2 = maxD * maxD;
  for (let i = 0; i < pts.length; i++) {
    const cand: [number, number][] = [];
    for (let j = 0; j < pts.length; j++) {
      if (i === j) continue;
      const dx = pts[i][0] - pts[j][0], dy = pts[i][1] - pts[j][1];
      const d2 = dx * dx + dy * dy;
      if (d2 <= md2) cand.push([d2, j]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [d2, j] of cand.slice(0, k)) {
      const key = i < j ? i * 100003 + j : j * 100003 + i;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push([i, j, Math.sqrt(d2)]);
    }
  }
  return edges;
}

/** Three faces (top, left, right) of an isometric prism at grid (i,j) with height z (in tile units). */
export function isoPrism(i: number, j: number, z: number, t: number, ox: number, oy: number): { top: Pt[]; left: Pt[]; right: Pt[] } {
  const P = (a: number, b: number, c: number): Pt => [ox + (a - b) * t, oy + (a + b) * t * 0.5 - c * t];
  const top = [P(i, j, z), P(i + 1, j, z), P(i + 1, j + 1, z), P(i, j + 1, z)];
  const left = [P(i, j + 1, z), P(i + 1, j + 1, z), P(i + 1, j + 1, 0), P(i, j + 1, 0)];
  const right = [P(i + 1, j, z), P(i + 1, j + 1, z), P(i + 1, j + 1, 0), P(i + 1, j, 0)];
  return { top, left, right };
}

export function polygonArea(poly: Pt[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

export interface TextBox { x: number; y: number; w: number; h: number }
export interface TextLayoutResult {
  align: 'left' | 'center';
  titleSize: number; subSize: number;
  titleX: number; titleY: number; subY: number[];
  box: TextBox;
}

/**
 * Lay out title + subtitle lines. `measure(text, px)` returns rendered width.
 * Title shrinks to fit; subtitle wraps to at most 2 lines.
 */
export function layoutText(
  w: number, h: number, layout: 'center' | 'left' | 'bottom', textSize: number,
  title: string, subtitle: string, measure: (text: string, px: number, sub: boolean) => number,
): TextLayoutResult & { subLines: string[] } {
  const u = Math.min(w, h * 2);
  const margin = Math.round(Math.min(w, h) * 0.09);
  const maxW = (layout === 'center' ? 0.84 : 0.72) * w;
  let titleSize = u * (0.055 + 0.05 * (textSize / 100));
  const tw = measure(title, titleSize, false);
  if (tw > maxW && tw > 0) titleSize *= maxW / tw;
  titleSize = Math.max(8, titleSize);
  const subSize = Math.max(6, Math.min(titleSize * 0.42, u * 0.032));
  const subLines: string[] = [];
  if (subtitle.trim()) {
    const words = subtitle.trim().split(/\s+/);
    let line = '';
    for (const wd of words) {
      const next = line ? line + ' ' + wd : wd;
      if (measure(next, subSize, true) > maxW && line) {
        subLines.push(line); line = wd;
        if (subLines.length === 2) break;
      } else line = next;
    }
    if (subLines.length < 2 && line) subLines.push(line);
    else if (subLines.length === 2 && line && !subLines.includes(line)) subLines[1] = subLines[1].replace(/\s*\S*$/, '') + '…';
  }
  const titleW = Math.min(maxW, measure(title, titleSize, false));
  const subW = subLines.reduce((m, l) => Math.max(m, measure(l, subSize, true)), 0);
  const contentW = Math.max(titleW, subW);
  const gap = subLines.length ? titleSize * 0.38 : 0;
  const lineH = subSize * 1.35;
  const contentH = titleSize * 1.0 + gap + subLines.length * lineH;
  const pad = titleSize * 0.42;
  let cx: number, top: number;
  if (layout === 'center') { cx = w / 2; top = (h - contentH) / 2; }
  else if (layout === 'left') { cx = margin; top = (h - contentH) / 2; }
  else { cx = margin; top = h - margin - contentH; }
  const align = layout === 'center' ? 'center' : 'left';
  const titleY = top + titleSize * 0.82; // alphabetic baseline approx
  const subY = subLines.map((_, i) => top + titleSize + gap + lineH * i + subSize * 1.0);
  const bx = align === 'center' ? cx - contentW / 2 - pad : cx - pad;
  const box = { x: bx, y: top - pad * 0.85, w: contentW + pad * 2, h: contentH + pad * 1.7 };
  return { align, titleSize, subSize, titleX: cx, titleY, subY, box, subLines };
}
