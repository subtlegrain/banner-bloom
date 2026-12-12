/** Full banner render: art + typography with guaranteed text contrast. Context-only, no document. */
import { contrastRatio, pickInk, rgba, solveScrim, type RGB } from './color';
import { drawArt, type Ctx } from './generators';
import { layoutText, type TextBox } from './geometry';
import { paletteRgb } from './palettes';
import { FONTS, LAYOUTS, type BannerSpec } from './spec';

export const FONT_STACKS: Record<(typeof FONTS)[number], string> = {
  sans: '"Inter", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
  serif: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace',
};

export interface RenderResult {
  contrast: number;      // measured worst-case contrast of ink vs pixels under text (Infinity if no text)
  scrimAlpha: number;
  ink: string;
  box: TextBox | null;
}

function sampleRegion(ctx: Ctx, box: TextBox, w: number, h: number): RGB[] {
  const x = Math.max(0, Math.floor(box.x)), y = Math.max(0, Math.floor(box.y));
  const bw = Math.min(w, Math.ceil(box.x + box.w)) - x, bh = Math.min(h, Math.ceil(box.y + box.h)) - y;
  if (bw <= 0 || bh <= 0) return [];
  const d = ctx.getImageData(x, y, bw, bh).data;
  const stride = Math.max(1, Math.floor(Math.sqrt((bw * bh) / 5000)));
  const seen = new Set<number>();
  const out: RGB[] = [];
  for (let j = 0; j < bh; j += stride) for (let i = 0; i < bw; i += stride) {
    const o = (j * bw + i) * 4;
    const key = ((d[o] >> 2) << 12) | ((d[o + 1] >> 2) << 6) | (d[o + 2] >> 2);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([d[o], d[o + 1], d[o + 2]]);
  }
  return out;
}

function roundRect(ctx: Ctx, b: TextBox, r: number) {
  ctx.beginPath();
  ctx.moveTo(b.x + r, b.y);
  ctx.arcTo(b.x + b.w, b.y, b.x + b.w, b.y + b.h, r);
  ctx.arcTo(b.x + b.w, b.y + b.h, b.x, b.y + b.h, r);
  ctx.arcTo(b.x, b.y + b.h, b.x, b.y, r);
  ctx.arcTo(b.x, b.y, b.x + b.w, b.y, r);
  ctx.closePath();
}

export function fontFor(spec: BannerSpec, px: number, sub: boolean): string {
  const fam = FONT_STACKS[FONTS[spec.font]];
  return `${sub ? 500 : FONTS[spec.font] === 'serif' ? 700 : 800} ${px.toFixed(2)}px ${fam}`;
}

export function renderBanner(ctx: Ctx, w: number, h: number, spec: BannerSpec): RenderResult {
  const pal = paletteRgb(spec.palette);
  drawArt(ctx, w, h, spec.gen, spec.seed, pal, { density: spec.density / 100, scale: spec.scale / 100, weight: spec.weight / 100 });
  const title = spec.title.trim();
  const subtitle = spec.subtitle.trim();
  if (!title && !subtitle) return { contrast: Infinity, scrimAlpha: 0, ink: '', box: null };

  const measure = (t: string, px: number, sub: boolean) => { ctx.font = fontFor(spec, px, sub); return ctx.measureText(t).width; };
  const L = layoutText(w, h, LAYOUTS[spec.layout], spec.textSize, title, subtitle, measure);
  const pad = L.titleSize * 0.42;
  // The region the glyphs actually occupy (box minus its padding) is what must reach 4.5:1.
  const inner: TextBox = { x: L.box.x + pad * 0.6, y: L.box.y + pad * 0.5, w: L.box.w - pad * 1.2, h: L.box.h - pad * 1.0 };

  const samples = sampleRegion(ctx, inner, w, h);
  const { ink, scrim } = pickInk(samples, pal.ink, pal.dark);
  let alpha = solveScrim(samples, ink, scrim, 4.75);
  // Avoid muddy half-tones: a light touch or a deliberate frosted card.
  // Busy backgrounds (large contrast spread under the text) also get the card, for legibility beyond the 4.5 floor.
  const cs = samples.map((c) => contrastRatio(ink, c));
  const busy = cs.length > 0 && Math.max(...cs) / Math.min(...cs) > 2.6;
  if (alpha > 0.12 || busy) alpha = Math.max(alpha, 0.8);
  let total = 0;
  let measured = Infinity;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (alpha > 0.01) {
      ctx.save();
      roundRect(ctx, L.box, pad * 0.9);
      ctx.fillStyle = rgba(scrim, Math.min(1, alpha));
      ctx.fill();
      if (attempt === 0) { ctx.strokeStyle = rgba(ink, 0.14); ctx.lineWidth = Math.max(1, L.titleSize * 0.03); ctx.stroke(); }
      ctx.restore();
      total = 1 - (1 - total) * (1 - Math.min(1, alpha));
    }
    const after = sampleRegion(ctx, inner, w, h);
    measured = after.reduce((m, s) => Math.min(m, contrastRatio(ink, s)), Infinity);
    if (measured >= 4.5) break;
    alpha = solveScrim(after, ink, scrim, 4.75);
    if (alpha <= 0.01) alpha = 0.2;
  }

  ctx.save();
  ctx.fillStyle = rgba(ink, 1);
  ctx.textAlign = L.align;
  ctx.textBaseline = 'alphabetic';
  const anyCtx = ctx as unknown as { letterSpacing?: string };
  if ('letterSpacing' in anyCtx) anyCtx.letterSpacing = `${(-L.titleSize * 0.025).toFixed(2)}px`;
  ctx.font = fontFor(spec, L.titleSize, false);
  ctx.fillText(title, L.titleX, L.titleY, L.box.w);
  if ('letterSpacing' in anyCtx) anyCtx.letterSpacing = '0px';
  ctx.font = fontFor(spec, L.subSize, true);
  ctx.fillStyle = rgba(ink, 1);
  L.subLines.forEach((line, i) => ctx.fillText(line, L.titleX, L.subY[i]));
  ctx.restore();
  return { contrast: measured, scrimAlpha: total, ink: rgba(ink, 1), box: L.box };
}
