# T17 Sketch Studio v0.3

**Offline photo stylisation tool · 18 styles in 4 medium groups · Windows portable · JavaScript + Canvas**

T17 Sketch Studio turns a photo into a drawing-like image with **classical image-processing algorithms**
(edge-preserving smoothing, difference-of-Gaussians contours, flow-aligned strokes, procedural paper and
pigment models). It is **not generative AI**: nothing is invented, no model is downloaded, no image leaves
your computer. The result is always a re-interpretation of the photo's own shapes and tones, so the
quality depends a lot on the source photo.

## What changed in v0.3

v0.2 computed every pixel independently from three numbers (darkness, one Sobel edge, a blur difference)
and drew hatching as a perfect ruled grid. Every style was basically "grey photo + one edge layer", which
looked mechanical. v0.3 replaces the core with a layered pipeline:

| Stage | Engine | What it does |
|---|---|---|
| Tone | `filters/tone-engine.js` | Robust levels with key adaptation (dark photos are lifted, as an artist would), guided-filter abstraction that groups light/dark masses, soft tonal bands |
| Edges | `filters/edge-engine.js` | Two-scale DoG contours with compression for low-contrast edges, hierarchy (major contours thick, minor thin), hysteresis and small-fragment cleanup, structure-tensor flow field |
| Strokes | `filters/stroke-engine.js` | Hand-drawn lines (wobble, pressure, pen lifts), hatching built from individual tapered strokes gated by darkness bands, flow-aligned stroke textures (LIC) |
| Texture | `filters/texture-engine.js` | Drawing / cold-press paper tooth, fibres, splatter, organic wash borders |
| Composite | `filters/composite-engine.js` | Ink/graphite over paper, transparent pigment model with edge darkening and granulation |
| Media | `filters/medium-*.js` | Each style combines the engines in its own way (own shading model per medium) |

`filters/scene.js` caches the per-image analysis, so moving a slider only recomputes what changed.
Rendering runs in a Web Worker (`filters-worker.js`); preview uses a reduced size and export renders again
at full resolution. All sizes are expressed relative to the image, so preview and export look alike.

## Styles

### Graphite / Dry Media
| Style | Character | Good for |
|---|---|---|
| Pencil Graphite | graphite mass + flow-aligned pencil strokes + paper tooth + varied contour | portraits, objects, running/sport photos, landscapes |
| Charcoal Drawing | strong soft masses, smudge along the form, grain on paper tooth | high-contrast portraits, sport, still life |
| Color Pencil | coloured strokes that let the paper show, darker local-colour outlines | objects, flowers, colourful scenes, children |

### Ink / Line
| Style | Character | Good for |
|---|---|---|
| Clean Line Art | cleaned contours with line-weight hierarchy, optional solid blacks | architecture, objects, colouring pages |
| Pen & Ink | contours + form-following strokes + hatching + selective black fills | people, streets, architecture |
| Crosshatch Shading | 4 hatch layers by darkness band, each stroke slightly irregular | portraits, still life, architecture with clear light |
| Expressive Ink | bold masses with dry-brush edges, heavy lines, optional splatter | high-contrast portraits, street photos |
| Architectural Sketch | thin clean lines, light flat shadow tones, sparse hatch, cream paper | buildings, interiors |

### Wash / Painterly
| Style | Character | Good for |
|---|---|---|
| Loose Ink & Watercolor | fine nervous pen lines that overshoot, drips, wet ink blooms, muted washes with a few saturated accents, coloured splatter, lots of white paper | old buildings, temples, streets, travel sketches |
| Ink Wash | grey wash layers with bled edges and pooled rims + selective brush contours | landscapes, portraits, old buildings |
| Monochrome Ink Wash | minimal, high-key, soft wash (modern sumi-e feel), very few lines | landscapes, trees, flowers, simple subjects |
| Watercolor | flattened transparent colour, bleeding, edge darkening, granulation | landscapes, flowers, food, travel |
| Soft Watercolor Sketch | lighter washes with a soft outline, keeps natural colour | gentle portraits, children, pets |
| Urban Sketch | pen line + loose washes that are slightly off the line and fade before the edge | streets, architecture, cafés, travel |
| Mixed Sketch + Wash | pencil line and shading under a light watercolour | portraits, objects, running photos |

### Creative / Print
These are graphic effects, not hand-drawing simulations: **Posterize**, **Halftone Print**, **Cartoon Color**.

## Using the app

The window follows the layout of a photo editor:

- **Menu bar** (Tệp / Chỉnh sửa / Xem / Trợ giúp) with the keyboard shortcut next to each command.
- **Options bar**: undo/redo, view mode (Kết quả / Trước–sau / Gốc / Thư viện), zoom, preview quality,
  export size and format, and the **Xuất ảnh** button.
- **Tool rail** on the left: open, close image, hand (pan), zoom in/out, fit, before/after, gallery,
  new stroke variant, reset preset, help.
- **Filmstrip** at the bottom: every open photo, each with a close (×) button, plus a "+" tile to add more.
- **Side panel**: *Phong cách* shows each style as a thumbnail of the current photo, grouped by medium;
  *Điều chỉnh* shows what the style is good for and only the sliders it uses. Double-click a slider to reset
  it; **Preset** resets all of them, **Biến thể nét** re-randomises stroke placement.
- **Before/after**: a draggable split line over the image. **Gallery** renders all styles side by side.
- Zoom with the mouse wheel or the buttons; pan with the hand tool, Space+drag or the middle mouse button.
- Export renders again at full resolution (up to 4000px on the long side, or 2400/1600px) as PNG/JPG/WebP;
  batch export processes every open photo.

| Shortcut | Action |
|---|---|
| Ctrl+O / Ctrl+W / Ctrl+S | open / close image / export |
| Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) | undo / redo a style or slider change |
| V / C / O / G | result / before–after / original / gallery |
| 0 / 1 / + / − | fit / 100% / zoom in / zoom out |
| ← / → | previous / next photo |
| H / R / ? / Esc | hand tool / new stroke variant / help / close dialog |

`index.html` can also be opened directly in Chrome/Edge without installing; from `file://` the browser
blocks the worker, so the app falls back to the main thread (slower, but works).

Measured on a 4-core cloud VM (Chromium, so a desktop PC is usually faster): the first 1200px preview of a
photo takes 1–3.5 s depending on the style; slider changes reuse the cached analysis (e.g. 0.2 s for
Pencil strength). A 7-megapixel export takes 5–13 s, in the background without freezing the window.

## Building

Requires Node.js 22:

```bash
npm install
npm test          # syntax check + API and output-quality tests (no browser needed)
npm run quality   # statistics per style on synthetic scenes; add -- --png out/ to save renders
npm run dist      # Windows portable exe (electron-builder)
```

GitHub Actions builds the portable exe on pushes to `main` and on pull requests
(Actions → Build Windows Portable → Artifacts). The exe bundles Electron/Chromium, so it is large (~70 MB),
but needs no installation and no separate runtime.

### Tests

`tests/filters.test.cjs` renders every style on synthetic scenes with known regions and checks that:
results are not washed out or flat; the dark mass stays dark and the face stays lighter than it;
light backgrounds and a bright sky stay clean paper (no hatching wallpaper); line styles keep the main
building contour and leave flat walls clean; hatch coverage rises with darkness; dark (night) photos
are not turned into a black sheet; no two styles are near-identical; preview and full-size output
have the same tone; results are deterministic and the stroke seed works; the v0.2 API still works.

## API (for other features in the app)

```js
// v0.2-compatible
T17Filters.render(canvas, 'pencil', {strength, detail, contrast, paper, ink}) // -> new canvas
T17Filters.styles   // [[id, label], ...] — all v0.2 ids still exist
// new
T17Filters.renderImageData({width, height, data}, id, cfg, {cache}) // DOM-free, worker-safe
T17Filters.groups, T17Filters.params, T17Filters.info(id), T17Filters.defaults(id), T17Filters.createCache()
```
Missing `cfg` keys fall back to the style's preset. Scripts must be loaded in this order:
`filters/core.js`, `tone-engine.js`, `edge-engine.js`, `stroke-engine.js`, `texture-engine.js`,
`composite-engine.js`, `scene.js`, `medium-*.js`, then `filters-v2.js` (see `index.html`).

## Honest limitations

- These are algorithmic simulations. They do not understand the scene: they cannot decide that an eye
  matters more than a pattern on a shirt, and they will not invent missing detail. Busy, flat-lit or very
  low-contrast photos give weaker results; a subject that stands out from its background works best.
- Line extraction follows tone edges, so a face against a similar-toned wall can lose part of its outline,
  and textured areas (grass, gravel, hair) can still produce more marks than an artist would draw.
- Hatching uses fixed angles per layer with wobble, not true contour hatching that wraps around 3D form.
- Watercolor is a lightweight procedural approximation (no fluid simulation); colour edges can look soft
  rather than having crisp wet-on-dry borders. Very dark photos keep dark washes in colour styles.
- Large exports (7 MP+) take several seconds; output is raster only (no SVG/vector tracing).
- Loose Ink & Watercolor imitates the look of a loose urban sketch, but its drips, blooms and splatter are
  placed by rules and noise, not by composition; on busy photos it can look noisier than an artist would draw.
- Batch export triggers several downloads, which the browser may ask permission for.
- The implementation is original; techniques follow published ideas (guided filter: He et al. 2010;
  DoG/XDoG line drawing: Winnemöller et al.; watercolor pigment density: Bousseau et al. 2006;
  line integral convolution: Cabral & Leedom 1993). No third-party code is included.

## License

MIT, see [LICENSE](LICENSE).
