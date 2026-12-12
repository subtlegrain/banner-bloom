/** Color math: parsing, mixing, WCAG luminance/contrast, scrim solving. Pure. */
export type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: RGB): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function rgba(c: RGB, a: number): string {
  return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
}

export function shade(c: RGB, amount: number): RGB {
  return amount < 0 ? mix(c, [0, 0, 0], -amount) : mix(c, [255, 255, 255], amount);
}

const lin = (v: number) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};

/** WCAG 2.x relative luminance. */
export function luminance(c: RGB): number {
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}

export function contrastRatio(a: RGB, b: RGB): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Interpolate along a multi-stop ramp, t in [0,1]. */
export function ramp(stops: RGB[], t: number): RGB {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i], stops[i + 1], x - i);
}

/**
 * Pick the ink (light or dark) that reads best over a set of background samples,
 * judged by the worst-case sample.
 */
export function pickInk(samples: RGB[], light: RGB, dark: RGB): { ink: RGB; scrim: RGB } {
  const worst = (ink: RGB) => samples.reduce((m, s) => Math.min(m, contrastRatio(ink, s)), Infinity);
  // Light ink on dark scrim is the house style; prefer it on ties.
  return worst(light) >= worst(dark) * 0.9 ? { ink: light, scrim: dark } : { ink: dark, scrim: light };
}

/** Minimum contrast of ink over samples after compositing a scrim at `alpha`. */
export function minContrastWithScrim(samples: RGB[], ink: RGB, scrim: RGB, alpha: number): number {
  let m = Infinity;
  for (const s of samples) m = Math.min(m, contrastRatio(ink, mix(s, scrim, alpha)));
  return m;
}

/**
 * Smallest scrim opacity (0..1) so every sample reaches `target` contrast against ink.
 * Returns 1 if even an opaque scrim cannot (only when ink and scrim are too close).
 */
export function solveScrim(samples: RGB[], ink: RGB, scrim: RGB, target = 4.5, floor = 0): number {
  if (minContrastWithScrim(samples, ink, scrim, floor) >= target) return floor;
  let lo = floor, hi = 1;
  for (let k = 0; k < 18; k++) {
    const mid = (lo + hi) / 2;
    if (minContrastWithScrim(samples, ink, scrim, mid) >= target) hi = mid; else lo = mid;
  }
  return hi;
}
