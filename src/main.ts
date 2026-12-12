import './styles.css';
import { renderBanner, type RenderResult } from './core/render';
import { PALETTES } from './core/palettes';
import { hashBytes, hashString, mixSeed } from './core/prng';
import {
  decodeSpec, encodeSpec, FONTS, gallerySpecs, GENERATOR_LABELS, GENERATORS, LAYOUTS, normalizeSpec, PRESETS,
  type BannerSpec,
} from './core/spec';
import { store } from './storage';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const SAMPLE_TITLE = 'banner-bloom';
const SAMPLE_SUB = 'Generative banners for every repo';

interface Saved { title: string; subtitle: string; preset: number; reroll: number }
function loadSaved(): Saved {
  try {
    const s = JSON.parse(store.get('bb:state') || 'null');
    if (s && typeof s.title === 'string') return { title: s.title, subtitle: String(s.subtitle ?? ''), preset: Number(s.preset) || 0, reroll: Number(s.reroll) || 0 };
  } catch { /* ignore */ }
  return { title: SAMPLE_TITLE, subtitle: SAMPLE_SUB, preset: 0, reroll: 0 };
}

const state = {
  ...loadSaved(),
  specs: [] as BannerSpec[],
  results: [] as RenderResult[],
  renderToken: 0,
  galleryRenders: 0,
  editing: null as BannerSpec | null,
  editorResult: null as RenderResult | null,
  editorIndex: -1,
};
state.preset = Math.max(0, Math.min(PRESETS.length - 1, state.preset));

function save() {
  store.set('bb:state', JSON.stringify({ title: state.title, subtitle: state.subtitle, preset: state.preset, reroll: state.reroll }));
}

function newCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return { canvas, ctx };
}

/** Render a spec into a fresh canvas at the given size (defaults to its preset). */
function renderSpec(spec: BannerSpec, w?: number, h?: number) {
  const p = PRESETS[spec.preset];
  const W = w ?? p.w, H = h ?? p.h;
  const { canvas, ctx } = newCanvas(W, H);
  const result = renderBanner(ctx, W, H, spec);
  return { canvas, ctx, result };
}

const yieldTask = () => new Promise<void>((r) => setTimeout(r, 0));
const debounce = <A extends unknown[]>(fn: (...a: A) => void, ms: number) => {
  let t: ReturnType<typeof setTimeout> | undefined;
  return (...a: A) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
};

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(msg: string) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

// ---------------- Gallery ----------------
const wall = $('wall');
const tiles: { root: HTMLButtonElement; frame: HTMLDivElement; front: HTMLCanvasElement; back: HTMLCanvasElement; cap: HTMLElement }[] = [];

function thumbSize() {
  const p = PRESETS[state.preset];
  const base = (window.devicePixelRatio || 1) >= 1.5 ? 480 : 320;
  return { w: base, h: Math.round((base * p.h) / p.w) };
}

function buildWall() {
  wall.innerHTML = '';
  tiles.length = 0;
  for (let i = 0; i < 12; i++) {
    const root = document.createElement('button');
    root.className = 'tile'; root.type = 'button';
    const frame = document.createElement('div'); frame.className = 'frame';
    const front = document.createElement('canvas'), back = document.createElement('canvas');
    back.className = 'back';
    frame.append(front, back);
    const cap = document.createElement('div'); cap.className = 'cap';
    root.append(frame, cap);
    root.addEventListener('click', () => openEditor(state.specs[i], i));
    wall.append(root);
    tiles.push({ root, frame, front, back, cap });
  }
}

function setAspect() {
  const p = PRESETS[state.preset];
  for (const t of tiles) t.frame.style.aspectRatio = `${p.w} / ${p.h}`;
}

async function renderGallery() {
  const token = ++state.renderToken;
  state.specs = gallerySpecs(state.title, state.subtitle, state.reroll, state.preset);
  const { w, h } = thumbSize();
  const base = mixSeed(hashString(state.title.trim().toLowerCase()), state.reroll);
  $('seedInfo').textContent = `seed ${base.toString(36)}`;
  for (let i = 0; i < tiles.length; i++) {
    await yieldTask();
    if (token !== state.renderToken) return;
    const spec = state.specs[i];
    const t = tiles[i];
    // Render into the hidden canvas, then crossfade (the "morph").
    t.back.width = w; t.back.height = h;
    const ctx = t.back.getContext('2d', { willReadFrequently: true })!;
    state.results[i] = renderBanner(ctx, w, h, spec);
    t.back.classList.remove('back');
    t.front.classList.add('back');
    [t.front, t.back] = [t.back, t.front];
    t.cap.innerHTML = '';
    const b = document.createElement('b'); b.textContent = GENERATOR_LABELS[GENERATORS[spec.gen]];
    const s = document.createElement('span'); s.textContent = PALETTES[spec.palette].name;
    const e = document.createElement('span'); e.className = 'edit'; e.textContent = 'Edit →';
    const left = document.createElement('div'); left.append(b, ' ', s);
    t.cap.append(left, e);
    t.root.setAttribute('aria-label', `${b.textContent} banner in ${s.textContent} palette. Open editor.`);
  }
  state.galleryRenders++;
  (window as unknown as { __ready: boolean }).__ready = true;
}
const renderGallerySoon = debounce(() => void renderGallery(), 140);

function buildPresetSeg() {
  const seg = $('presetSeg');
  seg.innerHTML = '';
  PRESETS.forEach((p, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(i === state.preset));
    b.innerHTML = `${p.label}<small>${p.w}×${p.h}</small>`;
    b.addEventListener('click', () => {
      state.preset = i; save(); buildPresetSeg(); setAspect(); void renderGallery();
    });
    seg.append(b);
  });
}

// ---------------- Editor ----------------
const editor = $('editor');
const edCanvas = $<HTMLCanvasElement>('edCanvas');
const edCtx = edCanvas.getContext('2d', { willReadFrequently: true })!;
let lastFocus: HTMLElement | null = null;

const SLIDERS: { key: 'density' | 'scale' | 'weight' | 'textSize'; label: string }[] = [
  { key: 'density', label: 'Density' }, { key: 'scale', label: 'Scale' },
  { key: 'weight', label: 'Line weight' }, { key: 'textSize', label: 'Text size' },
];

function chipGroup(id: string, labels: readonly string[], current: number, onPick: (i: number) => void) {
  const el = $(id); el.innerHTML = '';
  labels.forEach((l, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = l;
    b.setAttribute('aria-pressed', String(i === current));
    b.addEventListener('click', () => onPick(i));
    el.append(b);
  });
}

function syncEditorControls() {
  const s = state.editing!;
  chipGroup('genChips', GENERATORS.map((g) => GENERATOR_LABELS[g]), s.gen, (i) => update({ gen: i }));
  chipGroup('layoutChips', ['Center', 'Left', 'Bottom'], s.layout, (i) => update({ layout: i }));
  chipGroup('fontChips', ['Sans', 'Serif', 'Mono'], s.font, (i) => update({ font: i }));
  chipGroup('sizeChips', PRESETS.map((p) => `${p.label}`), s.preset, (i) => update({ preset: i }));
  const pal = $('palChips'); pal.innerHTML = '';
  PALETTES.forEach((p, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'swatch'; b.title = p.name; b.setAttribute('aria-label', `${p.name} palette`);
    b.setAttribute('aria-pressed', String(i === s.palette));
    b.style.background = `linear-gradient(120deg, ${p.bg} 0 22%, ${p.colors[1]} 22% 44%, ${p.colors[2]} 44% 64%, ${p.colors[3]} 64% 84%, ${p.colors[4]} 84%)`;
    b.addEventListener('click', () => update({ palette: i }));
    pal.append(b);
  });
  $('seedVal').textContent = s.seed.toString(36);
  for (const { key } of SLIDERS) {
    const input = document.getElementById(`sl-${key}`) as HTMLInputElement | null;
    if (input) input.value = String(s[key]);
    const out = document.getElementById(`out-${key}`);
    if (out) out.textContent = String(s[key]);
  }
  const p = PRESETS[s.preset];
  $('dims').textContent = `${p.w} × ${p.h}`;
  ($<HTMLInputElement>('edTitleIn')).value = s.title;
  ($<HTMLInputElement>('edSubIn')).value = s.subtitle;
  $('edTitle').textContent = GENERATOR_LABELS[GENERATORS[s.gen]];
}

function buildSliders() {
  const box = $('sliders'); box.innerHTML = '';
  for (const { key, label } of SLIDERS) {
    const wrap = document.createElement('label'); wrap.className = 'slider';
    const name = document.createElement('span'); name.textContent = label;
    const input = document.createElement('input');
    input.type = 'range'; input.min = '0'; input.max = '100'; input.id = `sl-${key}`;
    const out = document.createElement('output');
    out.id = `out-${key}`;
    wrap.append(name, out, input);
    input.addEventListener('input', () => { out.textContent = input.value; update({ [key]: Number(input.value) } as Partial<BannerSpec>, true); });
    input.addEventListener('change', () => renderEditor(1));
    box.append(wrap);
  }
}

function renderEditor(scale: number) {
  const s = state.editing; if (!s) return;
  const p = PRESETS[s.preset];
  const w = Math.round(p.w * scale), h = Math.round(p.h * scale);
  if (edCanvas.width !== p.w || edCanvas.height !== p.h) { edCanvas.width = p.w; edCanvas.height = p.h; }
  if (scale === 1) {
    state.editorResult = renderBanner(edCtx, p.w, p.h, s);
  } else {
    // quick low-res preview while dragging
    const { canvas, result } = renderSpec(s, w, h);
    edCtx.imageSmoothingQuality = 'high';
    edCtx.drawImage(canvas, 0, 0, p.w, p.h);
    state.editorResult = result;
  }
  const c = state.editorResult.contrast;
  $('contrastBadge').textContent = Number.isFinite(c) ? `${c >= 7 ? 'AAA' : 'AA'} ${c.toFixed(1)}:1` : 'no text';
}
const renderEditorFull = debounce(() => renderEditor(1), 220);
const renderEditorQuick = debounce(() => { renderEditor(0.5); renderEditorFull(); }, 30);

function update(patch: Partial<BannerSpec>, quick = false) {
  if (!state.editing) return;
  state.editing = normalizeSpec({ ...state.editing, ...patch });
  if (!quick) syncEditorControls();
  else $('seedVal').textContent = state.editing.seed.toString(36);
  $('fallback').hidden = true;
  if (quick) renderEditorQuick(); else renderEditor(1);
}

function openEditor(spec: BannerSpec, index = -1) {
  lastFocus = document.activeElement as HTMLElement;
  state.editing = normalizeSpec({ ...spec });
  state.editorIndex = index;
  editor.hidden = false;
  document.body.style.overflow = 'hidden';
  $('fallback').hidden = true;
  syncEditorControls();
  renderEditor(1);
  (editor.querySelector('.icon-btn') as HTMLElement).focus();
}

function closeEditor() {
  editor.hidden = true;
  document.body.style.overflow = '';
  state.editing = null;
  try { if (location.hash) history.replaceState(null, '', location.pathname + location.search); } catch { /* sandbox */ }
  lastFocus?.focus();
}

function fileName(s: BannerSpec) {
  const slug = s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'banner';
  const p = PRESETS[s.preset];
  return `${slug}-${GENERATORS[s.gen]}-${p.w}x${p.h}.png`;
}

function exportBlob(spec: BannerSpec): Promise<Blob> {
  const { canvas } = renderSpec(spec);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'));
}

async function copyText(text: string, what: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`);
    return true;
  } catch {
    const fb = $('fallback');
    fb.hidden = false;
    $('fallbackMsg').textContent = `Clipboard is blocked here. Select and copy the ${what.toLowerCase()} below.`;
    const ta = $<HTMLTextAreaElement>('fallbackText');
    ta.value = text; ta.focus(); ta.select();
    return false;
  }
}

function shareUrl(spec: BannerSpec) {
  return location.href.split('#')[0] + '#' + encodeSpec(spec);
}

function wireEditor() {
  buildSliders();
  editor.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-close]')) closeEditor(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !editor.hidden) closeEditor(); });
  $('edReroll').addEventListener('click', () => update({ seed: mixSeed(state.editing!.seed, Date.now() & 0xffff) }));
  $<HTMLInputElement>('edTitleIn').addEventListener('input', (e) => update({ title: (e.target as HTMLInputElement).value }, true));
  $<HTMLInputElement>('edSubIn').addEventListener('input', (e) => update({ subtitle: (e.target as HTMLInputElement).value }, true));
  $('dlBtn').addEventListener('click', async () => {
    const s = state.editing!; 
    try {
      const blob = await exportBlob(s);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = fileName(s);
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast(`Saved ${fileName(s)}. If nothing downloaded, use Copy as data URL.`);
    } catch { toast('Export failed. Try Copy as data URL.'); }
  });
  $('copyDataBtn').addEventListener('click', () => {
    const { canvas } = renderSpec(state.editing!);
    void copyText(canvas.toDataURL('image/png'), 'Data URL');
  });
  $('copyLinkBtn').addEventListener('click', () => {
    const s = state.editing!;
    try { history.replaceState(null, '', '#' + encodeSpec(s)); } catch { /* sandbox */ }
    void copyText(shareUrl(s), 'Settings link');
  });
}

// ---------------- Boot ----------------
function boot() {
  const titleIn = $<HTMLInputElement>('title'), subIn = $<HTMLInputElement>('subtitle');
  const fromHash = decodeSpec(location.hash);
  if (fromHash) { state.title = fromHash.title; state.subtitle = fromHash.subtitle; state.preset = fromHash.preset; }
  titleIn.value = state.title; subIn.value = state.subtitle;
  titleIn.addEventListener('input', () => { state.title = titleIn.value.slice(0, 60); save(); renderGallerySoon(); });
  subIn.addEventListener('input', () => { state.subtitle = subIn.value.slice(0, 100); save(); renderGallerySoon(); });
  $('reroll').addEventListener('click', () => { state.reroll = (state.reroll + 1) >>> 0; save(); void renderGallery(); });
  buildPresetSeg();
  buildWall();
  setAspect();
  wireEditor();
  void renderGallery().then(() => { if (fromHash) openEditor(fromHash); });
  window.addEventListener('hashchange', () => { const s = decodeSpec(location.hash); if (s) openEditor(s); });
}

// Test hooks
function pixelStats(spec: BannerSpec, w: number, h: number) {
  const { ctx } = renderSpec(spec, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  let filled = 0;
  const colors = new Set<number>();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] > 0) filled++;
    if ((i & 63) === 0) colors.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
  }
  return { hash: hashBytes(d), fill: filled / (w * h), colors: colors.size };
}

(window as unknown as Record<string, unknown>).__app = {
  state,
  get ready() { return (window as unknown as { __ready?: boolean }).__ready === true; },
  PRESETS, GENERATORS, LAYOUTS, FONTS,
  pixelStats,
  normalizeSpec, encodeSpec, decodeSpec,
  async exportSize(spec: BannerSpec) {
    const blob = await exportBlob(normalizeSpec(spec));
    const bmp = await createImageBitmap(blob);
    return { width: bmp.width, height: bmp.height, type: blob.type, bytes: blob.size };
  },
  benchmark() {
    return GENERATORS.map((g, i) => {
      const spec = normalizeSpec({ gen: i, palette: i, seed: 99, title: 'bench', subtitle: 'timing' });
      let t = performance.now(); renderSpec(spec, 320, 160); const thumb = performance.now() - t;
      t = performance.now(); renderSpec(spec); const full = performance.now() - t;
      return { g, thumb: Math.round(thumb), full: Math.round(full) };
    });
  },
  renderContrast(spec: BannerSpec, w?: number, h?: number) { return renderSpec(normalizeSpec(spec), w, h).result.contrast; },
  openEditor: (i: number) => openEditor(state.specs[i], i),
  closeEditor,
  setTitle(t: string) { const el = $<HTMLInputElement>('title'); el.value = t; el.dispatchEvent(new Event('input')); },
};

boot();
