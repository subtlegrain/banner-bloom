/** Banner settings, presets, gallery tile derivation and URL-hash sharing. Pure. */
import { createRng, hashString, mixSeed } from './prng';
import { PALETTES } from './palettes';

export const GENERATORS = ['flow', 'mesh', 'contour', 'truchet', 'constellation', 'iso'] as const;
export type GeneratorId = (typeof GENERATORS)[number];
export const GENERATOR_LABELS: Record<GeneratorId, string> = {
  flow: 'Flow field', mesh: 'Gradient mesh', contour: 'Contour lines',
  truchet: 'Truchet tiles', constellation: 'Constellation', iso: 'Isometric blocks',
};

export const PRESETS = [
  { id: 'github', label: 'GitHub social', w: 1280, h: 640 },
  { id: 'og', label: 'Open Graph', w: 1200, h: 630 },
  { id: 'x', label: 'X header', w: 1500, h: 500 },
  { id: 'square', label: 'Square', w: 1080, h: 1080 },
] as const;
export type Preset = (typeof PRESETS)[number];

export const LAYOUTS = ['center', 'left', 'bottom'] as const;
export type Layout = (typeof LAYOUTS)[number];
export const FONTS = ['sans', 'serif', 'mono'] as const;
export type FontId = (typeof FONTS)[number];

export interface BannerSpec {
  gen: number;      // index into GENERATORS
  palette: number;  // index into PALETTES
  seed: number;     // uint32
  layout: number;   // index into LAYOUTS
  preset: number;   // index into PRESETS
  font: number;     // index into FONTS
  density: number;  // 0..100
  scale: number;    // 0..100
  weight: number;   // 0..100
  textSize: number; // 0..100
  title: string;
  subtitle: string;
}

export const MAX_TITLE = 60;
export const MAX_SUBTITLE = 100;

export function clampInt(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(Number.isFinite(v) ? v : lo)));
}

/** Normalise any partial/untrusted spec into a valid one. */
export function normalizeSpec(s: Partial<BannerSpec>): BannerSpec {
  return {
    gen: clampInt(s.gen ?? 0, 0, GENERATORS.length - 1),
    palette: clampInt(s.palette ?? 0, 0, PALETTES.length - 1),
    seed: (Number(s.seed ?? 1) >>> 0),
    layout: clampInt(s.layout ?? 0, 0, LAYOUTS.length - 1),
    preset: clampInt(s.preset ?? 0, 0, PRESETS.length - 1),
    font: clampInt(s.font ?? 0, 0, FONTS.length - 1),
    density: clampInt(s.density ?? 50, 0, 100),
    scale: clampInt(s.scale ?? 50, 0, 100),
    weight: clampInt(s.weight ?? 50, 0, 100),
    textSize: clampInt(s.textSize ?? 50, 0, 100),
    title: String(s.title ?? '').slice(0, MAX_TITLE),
    subtitle: String(s.subtitle ?? '').slice(0, MAX_SUBTITLE),
  };
}

export const TILE_COUNT = 12;

/**
 * The gallery: 6 generators x 2 variants. Seed derives from hash(title) and the
 * reroll counter, so the same text always yields the same wall.
 */
export function gallerySpecs(title: string, subtitle: string, reroll: number, preset: number): BannerSpec[] {
  const base = mixSeed(hashString(title.trim().toLowerCase()), reroll >>> 0);
  const specs: BannerSpec[] = [];
  // A seeded permutation spreads all palettes across the wall before any repeats.
  const perm = PALETTES.map((_, i) => i);
  const prng = createRng(base);
  for (let i = perm.length - 1; i > 0; i--) { const j = prng.int(0, i); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < TILE_COUNT; i++) {
    const g = Math.floor(i / 2), v = i % 2;
    const seed = mixSeed(base, i + 1);
    specs.push(normalizeSpec({
      gen: g,
      // Each tile gets a distinct palette; the two variants of a generator differ in palette and seed.
      palette: perm[i % perm.length],
      seed,
      layout: (i + (base >>> 5)) % 3 === 2 ? 2 : (v === 0 ? 0 : 1),
      preset, font: (g + v + (base >>> 9)) % 4 === 3 ? 1 : 0,
      density: 35 + ((seed >>> 3) % 40),
      scale: 30 + ((seed >>> 11) % 45),
      weight: 35 + ((seed >>> 17) % 40),
      textSize: 50,
      title, subtitle,
    }));
  }
  return specs;
}

// ---------- sharing: #b-<base36> ----------

function utf8(s: string): number[] { return Array.from(new TextEncoder().encode(s)); }

export function encodeSpec(spec: BannerSpec): string {
  const s = normalizeSpec(spec);
  const bytes = [
    1, // version
    s.gen, s.palette,
    (s.seed >>> 24) & 255, (s.seed >>> 16) & 255, (s.seed >>> 8) & 255, s.seed & 255,
    s.layout, s.preset, s.font, s.density, s.scale, s.weight, s.textSize,
    ...utf8(s.title), 0, ...utf8(s.subtitle),
  ];
  let n = 1n; // leading sentinel keeps leading zero bytes
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  return 'b-' + n.toString(36);
}

export function decodeSpec(hash: string): BannerSpec | null {
  const m = /^#?b-([0-9a-z]+)$/.exec(hash.trim());
  if (!m) return null;
  let n = 0n;
  for (const ch of m[1]) n = n * 36n + BigInt(parseInt(ch, 36));
  const bytes: number[] = [];
  while (n > 1n) { bytes.unshift(Number(n & 255n)); n >>= 8n; }
  if (n !== 1n || bytes.length < 14 || bytes[0] !== 1) return null;
  const rest = bytes.slice(14);
  const z = rest.indexOf(0);
  const dec = new TextDecoder();
  const title = dec.decode(new Uint8Array(z < 0 ? rest : rest.slice(0, z)));
  const subtitle = z < 0 ? '' : dec.decode(new Uint8Array(rest.slice(z + 1)));
  return normalizeSpec({
    gen: bytes[1], palette: bytes[2],
    seed: ((bytes[3] << 24) | (bytes[4] << 16) | (bytes[5] << 8) | bytes[6]) >>> 0,
    layout: bytes[7], preset: bytes[8], font: bytes[9],
    density: bytes[10], scale: bytes[11], weight: bytes[12], textSize: bytes[13],
    title, subtitle,
  });
}
