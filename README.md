# banner bloom

![banner bloom: a wall of twelve generative banners](docs/screenshot.png)

Type a project name, get a wall of twelve generative-art banners for READMEs, social cards and portfolio pieces. Click one to tune it and export a PNG at GitHub social (1280×640), Open Graph (1200×630), X header (1500×500) or square (1080×1080). No Figma, no dependencies, nothing leaves your browser.

**Run:** `npm install && npm run dev` (or `npm run build && npm test && npm run smoke`).

## How it works

1. `seed = hash(title)` mixed with a reroll counter feeds a seeded PRNG and simplex noise, so the same text always gives the same art.
2. Six Canvas2D generators (flow field, gradient mesh, contour lines, Truchet tiles, constellation, isometric blocks) × 2 palette/seed variants = 12 tiles, rendered once at 320 px wide, debounced, and cross-faded as you type.
3. Text is laid out in one of three positions; the pixels under it are sampled and a scrim is solved so every glyph meets WCAG 4.5:1 (the editor shows the measured ratio).
4. The editor renders at full resolution only when open; export uses `canvas.toBlob`, with "Copy as data URL" for sandboxes that block downloads.
5. "Copy settings link" packs every setting plus the text into a plain `#b-<base36>` hash that reopens the exact banner.

## Features

- 10 curated palettes, 3 layouts, sans / serif / mono type, sliders for density, scale, line weight and text size
- Determinism tested: same seed → identical pixel hash, different seed → different hash, for every generator
- Works inside sandboxed iframes: in-page dialogs, clipboard fallbacks, storage with an in-memory fallback

MIT licensed.
