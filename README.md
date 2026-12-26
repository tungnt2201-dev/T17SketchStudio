# T17 Sketch Studio v0.17

**Offline photo stylisation tool · 18 styles in 4 medium groups + Sketch Focus + Semantic Vision + Image Harvester + Smart Scan + Doc Compose + Photo Grade + PDF Studio · Windows portable · JavaScript + Canvas**

T17 Sketch Studio turns a photo into a drawing-like image with **classical image-processing algorithms**
(edge-preserving smoothing, difference-of-Gaussians contours, flow-aligned strokes, procedural paper and
pigment models). The filters are **not generative AI**: nothing is invented and the result is always a
re-interpretation of the photo's own shapes and tones, so the quality depends a lot on the source photo.

**New in v0.6 — Face Details.** For each detected face: 13 editable parts (eyes, irises, brows, nose, lips,
mouth, forehead, cheeks, chin), head pose (yaw/pitch/roll), gaze, expression scores (52 blendshapes from the same
Face Landmarker model) and eye/mouth measurements, with a separate protection level per part, point-by-point
manual correction that survives re-analysis, and export of parts as regions, Sketch Focus selections or masks.
Geometry only: no identity, age, gender or emotion recognition.

**New in v0.5 — T17 Semantic Vision (optional, removable).** Small recognition models that run entirely on
your computer tell the app *where* the faces and the text are, so the filters can treat them differently:
calmer strokes on faces, text kept readable or skipped by the filter, and recognised regions turned into
editable Sketch Focus selections or masks. No image, face or OCR text ever leaves the computer; there is no
cloud inference, no telemetry and no background download. Without any model the app runs in **Classic Only**
exactly as before. See [docs/SEMANTIC_VISION.md](docs/SEMANTIC_VISION.md) (Vietnamese) and the measured
[size / RAM / speed report](docs/VISION_REPORT.md).

| Module | Status | Model / runtime | Licence |
|---|---|---|---|
| Human Face Vision | Core (pre-installed, removable) | MediaPipe BlazeFace full-range + Face Landmarker (478 points) | Apache-2.0 |
| Text & Number Vision (OCR) | Core (pre-installed, removable) | Tesseract 5 LSTM (tesseract.js 7, WASM SIMD) + tessdata_fast `vie` + `eng` | Apache-2.0 |
| Object Vision · Hand Vision · Human Pose | Optional (install on request) | MediaPipe EfficientDet-Lite0 · Hand Landmarker · Pose Landmarker Lite | Apache-2.0 |
| Person Segmentation | Optional | MediaPipe Selfie Multiclass 256 (hair, face skin, body skin, clothes, accessories; pixel masks) | Apache-2.0 |
| Magic Select (key W) | Optional | MediaPipe Interactive Segmenter MagicTouch v2 (stroke to select any object) | Apache-2.0 |
| Animal Vision | Optional | EfficientDet-Lite0 + DeepLab-v3 (pixel masks for bird, cat, cow, dog, horse, sheep) | Apache-2.0 |
| Handwriting OCR tiếng Việt | Optional (Install downloads it from this repo's `model-packs` branch, or offline `.t17model` in `model-packs/`) | VietOCR `vgg_transformer` (pbcquoc/vietocr) converted to ONNX, int8 weights, 40 MB; onnxruntime-web 1.22 WASM runtime (MIT, 10.7 MB pack) | Apache-2.0 |
| SenOCR-Vi (Vietnamese handwriting + print, third OCR engine) | Optional, ~0.9 GB (Install downloads it in 90 MB parts from the `model-packs` branch) | SenOCR-Vi (VietAlphaLabs, LoRA fine-tune of PaddleOCR-VL-1.6) as ONNX int8, reads the app's line regions; runs in a native utility process with ONNX Runtime native (onnxruntime-node 1.31.1, MIT, Windows/Linux x64 pack) | Apache-2.0 |
| Vietnamese OCR word list | Optional | tesseract langdata_lstm `vie.wordlist` (7 300 words) for the diacritic clean-up | Apache-2.0 |
| Feet · Animal Face · Scene | Planned (shown, not installable) | — | — |

Models are **not inside the EXE**: the portable release is `T17SketchStudio.exe` + `Data/Models/…` (28 MB of
Core AI). *Settings → AI Module Manager* installs, disables (frees RAM), uninstalls (frees disk), verifies
SHA-256, updates, installs offline `.t17model` packs and switches to Classic Only.

## Image Harvester (F3)

A third mode collects images from websites: enter one or more URLs (or import a TXT/CSV list), crawl to a
chosen depth inside a scope (same page / same URL folder / same domain / with subdomains), detect images in
HTML, CSS, lazy-loading attributes, `srcset` and (optionally) JavaScript-rendered pages, filter them by pixel
size, aspect ratio, file size, real file type and include/exclude keywords (AND / OR), drop duplicates by
SHA-256, and save them either mirroring the website structure (Mode A) or into one flat folder (Mode B),
with Original / YYMMDD / YYMMDD_HHMM / YYMMDD_HHMMSS names that never overwrite an existing file.
Queue control (start, pause, resume, stop, retry), session history with resume, JSON config import/export,
a metadata log, and one-click hand-off to Sketch Studio or Sketch Focus are included. It respects
robots.txt, rate limits and access restrictions and blocks SSRF / path traversal / non-image files.
It only works in the desktop (.exe) build. Full guide (Vietnamese): [docs/HARVESTER.md](docs/HARVESTER.md).

## Smart Scan (F4, new in v0.8)

A fourth mode turns phone photos of documents, handwritten pages, notebooks and sketches into clean scans.
Everything is classical image processing written in JavaScript (scan core 1.0.0) and runs in a worker on
the computer; no document is uploaded.

| Step | What it does |
|---|---|
| Page | Finds the paper edge (paper-likeness + colour distance from the background, convex-hull quad, sub-pixel edge fit), crops, corrects perspective with a homography, estimates the real aspect ratio from the camera geometry (snaps to A4/Letter) and deskews the text |
| Light | Removes shadows, uneven light and folds by dividing by an estimated paper-background map (morphological closing with a content guard) plus a fine crease pass; denoises and removes dirt specks without dropping Vietnamese diacritics |
| Ink | Levels and sharpens handwriting, pen and ruled lines; keeps stamp / pen colours or converts to grey, blueprint or 1-bit black & white (Sauvola) |
| Paper pattern | Detects dot grid, ruled (with margin), squared Vietnamese *ô ly* and grid paper and optionally removes it with directional opening, keeping strokes that cross the lines |
| Modes | Document, Handwriting, Technical Sketch, Blueprint (auto-inverts white-on-blue photos), Black & White, Preserve Original Ink |
| Manual edits | Corner editing (perspective), crop, rotate 90° / fine angle, restore brush, eraser, lasso (protect / erase / restore) and protected rectangles; stored as vectors, undo / redo |
| OCR | Three engines, chosen by hand or by scan mode: Tesseract (print, Core), VietOCR (Vietnamese handwriting, optional pack) and SenOCR-Vi (most accurate on real photos, optional ~0.9 GB pack, native process); own line finder for handwriting, Vietnamese syllable-grammar clean-up (only impossible syllables are changed, the raw reading is kept). Review & correction: zoomed line crop, low-confidence flags, Enter to confirm, compare the other installed engines line by line (never merged automatically), edits survive re-running OCR; export TXT / JSON (`t17.ocr/1`: position, text, confidence, engine + model version, review status) and the reviewed text as the invisible layer of a searchable PDF. See [docs/OCR_UPGRADE.md](docs/OCR_UPGRADE.md) |
| Output | Before/after compare, PNG / JPG / PDF (A4, Letter or page size), batch export of all open images into one multi-page PDF |

Processing is non-destructive: the original photo is never changed; each image keeps its own settings
(mode, corners, edits, OCR corrections) and user presets are saved locally. Guide and design notes (Vietnamese):
[docs/SMART_SCAN.md](docs/SMART_SCAN.md); measured quality on handwriting and technical-drawing test pages:
[docs/SMART_SCAN_REPORT.md](docs/SMART_SCAN_REPORT.md); Electron end-to-end run: [docs/SMART_SCAN_E2E.md](docs/SMART_SCAN_E2E.md).

## Màu ảnh / Photo Grade (F6, new in v0.15)

A sixth mode for photos that should stay photos: it changes light, colour and film character, never shapes.

| Part | What it does |
|---|---|
| Film and camera looks | 37 looks in 6 groups: colour negative, slide, black and white, mechanical / old cameras (rangefinder, 70s SLR, 90s compact with date, LC-A, Holga, instant, expired film), cinema, modern digital. Strength 0 to 150 % |
| Light and colour | Exposure, contrast, local highlights / shadows, white / black point, temperature, tint, vibrance, saturation, white-balance eyedropper, automatic correction, live RGB histogram |
| Curves, mixer, wheels | Master + R / G / B curves, 8-band hue / saturation / lightness mixer, colour wheels for shadows / midtones / highlights |
| Film effects | Grain and grain size, fade, vignette, halation, bloom, light leak, dust and scratches, lens fringe, seven-segment date stamp, clarity, sharpness / softness |
| Library | Save your own settings, import 3D `.cube` LUTs, export the colour part as `.cube`, copy / paste settings, apply to every open photo |
| Output | Original size (or 4000 / 2400 / 1600 px) PNG, JPG or WebP; JPG from JPG keeps EXIF. "Dùng làm ảnh mới" feeds the result to the other modes. Settings and undo history are saved per photo in `.t17proj` |

The looks are tuned by eye from each stock's published character. They are not measured profiles and are not
made or endorsed by the companies named. Code: `grade/grade-core.js` (engine, Node-tested in
`tests/grade.test.cjs`), `grade/grade-looks.js` (recipes), `grade/grade-worker.js`, `grade/grade-ui.js`.
Electron end-to-end: `xvfb-run -a node scripts/grade-smoke.cjs photo1.jpg photo2.jpg [shotsDir]`.

## Ghép văn bản / Doc Compose (F5, new in v0.13)

A fifth mode gathers pieces from several photos onto one page: text lines, headings, stamps, signatures,
picture details. Each piece becomes a layer, Photoshop style. Classical image processing, all on the computer.

| Step | What it does |
|---|---|
| Cut | Pick a photo in the film strip, press `G`, drag a rectangle (`M`) or draw a lasso (`L`), press `Enter`. The piece lands on the page at the same relative place as on its photo. Cut from the original photo or from the Smart Scan-cleaned page |
| Colour to transparent | On by default: the paper colour (auto-detected near-white, or exactly white) becomes transparent. It works like "Color to Alpha": ink is un-mixed from the paper, so text edges carry no white halo; lighter-than-paper spots (uneven light) count as paper. Pick another colour with the eyedropper (`I`), presets white / black / ivory; tolerance and edge softness sliders |
| Layers | Move (drag, arrows, Shift = 10×), scale and rotate with handles (Shift = 15° steps), flip, show / hide, lock, rename, duplicate, reorder, delete |
| Blend modes | Normal, Multiply, Darken, Color Burn, Screen, Lighten, Color Dodge, Overlay, Soft Light, Hard Light, Difference, Exclusion, Hue, Saturation, Color, Luminosity (W3C compositing formulas, same as Photoshop). New cuts use Multiply |
| Colour | Hue / Saturation / Lightness, R / G / B, brightness / contrast, invert, re-ink (dark strokes take a chosen ink colour: blue, black, stamp red…) |
| Page | A4 / A5 / A3 / Letter / square / screen at 300 dpi, portrait or landscape, paper colour, transparent, or a photo as background (cover / contain / stretch, or page size = photo size) |
| Output | PNG (keeps transparency), JPG, PDF, or "add to film strip" to use the page in Studio, Sketch Focus or Smart Scan. Saved with the project (`.t17proj`, pieces + undo history) |

Code: `compose/compose-core.js` (pixel maths, geometry, documents; Node-tested in `tests/compose.test.cjs`),
`compose/compose-ui.js`, `compose/compose-ui.css`. Electron end-to-end: `xvfb-run -a node scripts/compose-smoke.cjs [shotsDir]`.

## PDF Studio (F7, new in v0.16)

A mode for PDF files, fully offline. User guide in Vietnamese: [docs/PDF_STUDIO.md](docs/PDF_STUDIO.md).

| Group | What it does |
|---|---|
| Pages | Open and merge PDFs and photos (password prompt), drag to reorder, rotate, delete, duplicate, blank pages, crop |
| Edit | Text (Vietnamese fonts embedded), signature from a photo or drawn, pen, highlight, box, white-out, permanent redaction |
| Whole document | Page numbers, watermark, title / author |
| Text | Accent-insensitive search, select and copy, OCR for scanned pages (Text Vision module) as an invisible searchable layer |
| Export | One PDF, split per page / every N pages / by ranges, JPG, PNG, TXT, image compression, AES-256 password |

Limits: existing text in a PDF cannot be edited in place, only covered and written over; white-out only covers, use
redaction to really remove content (the page becomes a picture); digital signatures stop being valid after any change.

Code: `pdf/pdf-core.js` (document model and writer, runs in `pdf-worker.js`), `pdf/pdf-view.js` (PDF.js), `pdf/pdf-ui.js`,
`electron/pdf-main.cjs`. Libraries in `pdf/vendor` (made by `scripts/vendor-pdf.cjs`): PDF.js (Apache-2.0), @cantoo/pdf-lib
and fontkit (MIT), Arimo and Tinos fonts (OFL). Tests: `tests/pdf.test.cjs`, end to end
`xvfb-run -a node scripts/pdf-smoke.cjs [shotsDir]`.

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
- Export renders again at full resolution (up to 4000px on the long side, or 2400/1600px; the 6000px option needs about 4 GB of free memory and 30–60 s) as PNG/JPG/WebP;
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

## Sketch Focus (new in v0.3)

Draw a focus area on the photo: only that area is drawn as a sketch / ink / watercolour, while the rest is blurred, faded and desaturated so the eye goes to the subject. Edges are feathered so there is no hard cut.

This is **classical offline image stylization** (blurs, edge detection, tonal mapping, seeded noise). It is **not generative AI**: nothing is downloaded, no model is used, no photo leaves the device.

### How to use

1. Open a photo, then click **Sketch Focus** in the options bar (or press F2; F1 returns to Studio).
2. Pick a tool on the editor toolbar above the preview (keyboard shortcut in brackets) and draw:
   - **Chọn / sửa** [V]: select a shape to move or resize it.
   - **Chữ nhật** (rectangle) [M]: drag, hold Shift for a square.
   - **Tròn / Elip** (circle / ellipse) [E]: drag, hold Shift for a perfect circle.
   - **Đa giác** (polygon) [P]: click each corner. While drawing, the action bar shows **Khép hình** (close, Enter, or click the first point / double-click), **Bỏ điểm cuối** (remove last point, Backspace) and **Hủy hình** (cancel, Esc).
   - **Lasso tự do** (freehand) [L]: hold the mouse button and draw.
   You can draw several shapes; they are combined. With a shape selected, the action bar shows **Bỏ chọn** (deselect, Esc / Ctrl+D) and **Xóa hình** (delete, Delete); **Xóa hết** clears the mask.
   The toolbar also has undo / redo (Ctrl+Z / Ctrl+Shift+Z), overlay on/off (O), invert (Ctrl+Shift+I) and hold-to-compare with the original (hold \\).
3. **Edit Mask**: drag the yellow handles to resize (polygon: move a vertex), drag inside a shape to move it, Delete removes the selected shape. **New Mask** starts over, **Clear Mask** removes everything, **Invert Mask** swaps inside and outside.
4. Choose a preset and click **Apply Preset**, or adjust the sliders:
   - Focus area: overlay on/off, feather.
   - Inside: style, strength, detail, contrast, wash amount, colour preservation, paper texture, splatter (with a button to re-roll drop positions), ink colour, paper colour.
   - Outside: keep original, blur, fade, desaturate, brightness.
5. Pick PNG / JPG / WebP and click **Xuất ảnh**. The file is named `originalname_sketch-focus_style_timestamp.ext`.

The preview is rendered at 600 / 900 / 1400 px (selectable). Export re-renders at the original resolution, capped at 4000 px on the longest side to keep memory use reasonable. With an empty mask the whole photo gets the outer treatment.

### Styles (inside the mask)

| Style | What it does |
|---|---|
| Pencil Focus | graphite tone + dodge-style shading + directional grain |
| Pen & Ink Focus | crisp contour lines + tone-gated, anti-aliased hatching |
| Watercolor Focus | colour-smoothed flat washes, bare-paper highlights, pigment edges, blooms, soft broken lines |
| Ink Wash / Thủy mặc | monochrome ink dilutions, blooms, granulation, dry-brush line emphasis |
| Mixed Sketch + Wash | pencil lines over a watercolour wash |
| Clean Line Art (Architectural) | clean contours with light shadow strokes |
| Urban Sketch · Ink + Watercolor | thin, wobbly, broken fine-liner lines (edge thinning + hand-tremor offset), loose saturated washes that drift across the lines, grey ink in deep shadows, coloured splatter |

### Presets

| Preset | Inside | Outside |
|---|---|---|
| A · Sketch Focus Classic | pencil | blur + desaturate + brighten |
| B · Watercolor Focus | watercolour wash + soft lines, light splatter | light fade |
| C · Ink Wash / Thủy mặc | monochrome ink wash + line emphasis | very pale grayscale fade |
| D · Architectural Focus | clean line art, sepia ink | almost white washed background |
| E · Mixed Sketch + Wash | pencil + wash | soft blur + fade |
| F · Urban Sketch | fine-liner ink + loose watercolour, splatter | almost bare paper |

### Region layers (new in v0.7)

Sketch Focus can now hold several regions (**Lớp vùng**), each with its own filter, stacked like layers:

- **Filter per region**: any of the 7 Sketch Focus styles or any of the 18 Studio styles (with that style's own parameters: strength, detail, edge, wash, colour, paper texture, ink, paper, stroke variant...). Studio filters run in the background worker and are cached, so moving or reshaping a region only re-composites.
- **Order**: the list shows the top layer first; ↑ / ↓ move the active region, the eye hides it, *Thêm vùng* adds one, the copy button duplicates, the bin deletes. Drawing tools always edit the active region. Undo / redo covers shapes and the layer stack.
- **Transition to what lies below** (*Chuyển tiếp với lớp dưới*): soft edge (feather), linear gradient (with direction), radial gradient, luminosity blend (show the region mainly in the dark or the light parts of the photo, with a threshold) and watercolour bleed (an irregular, noise-driven edge with darker pigment at the front). Each region also has an opacity.
- **Background** (*Vùng ngoài (nền)*): the classic blur / fade treatment, or any Studio style.
- Presets apply to the active region (style) and to the shared paper / outer settings. Semantic Vision protection and *Convert to Selection* work as before (shapes go to the active region; `addShapes(shapes,{newLayer:'Mặt'})` puts them on a new one).
- Code: `focus-layers.js` (layer model, transitions, compositor), tests in `tests/focus-layers.test.cjs`.

### Code layout

- `focus-mask.js`: mask model in normalized coordinates (rectangle, ellipse, polygon, lasso), rasterization to an alpha map, feathering, hit-testing and editing helpers.
- `focus-render.js`: inner styles, outer effects, compositing, paper texture, splatter, presets, file naming and a cached renderer (moving the mask only re-feathers and re-blends; outer sliders do not re-run the inner style).
- `focus-ui.js` + `focus-ui.css`: self-contained editor UI (SVG icon toolbar, contextual action bar, side panel, undo/redo, keyboard shortcuts), live preview, full-resolution export. The host page only provides a panel container, the stage and a status callback.
- `tests/focus.test.cjs`: logic tests (shapes, feather, blend, presets, empty / tiny / edge masks, cache and crop consistency, splatter, texture, engine swap).

Pipeline: load image → mask from user shapes → rasterize to alpha → feather → inner style → outer effect → blend by alpha → splatter + paper texture → preview / export.

### Preparing for OpenCV.js (optional, not required)

All heavy low-level operations go through `T17FocusRender.engine` (`boxBlur`, `gaussian`, `sobel`). A future offline adapter can replace them without changing the styles:

```js
// e.g. after loading a local vendor/opencv.js (no CDN), wrap cv.GaussianBlur / cv.Sobel:
T17FocusRender.registerEngine({name: 'opencv-js', gaussian: myGaussian, sobel: mySobel});
```

The current version ships no OpenCV and needs no backend. If OpenCV.js is added later, bundle it locally, add it to `build.files`, and keep its Apache-2.0 license notice.

## Saving your work: project files (new in v0.11)

- **File → Lưu kết quả (Ctrl+S)** saves the work itself as a project `.t17proj`; **Lưu dự án thành… (Ctrl+Shift+S)** saves a copy under a new name; **Mở dự án… (Ctrl+Shift+O)** and **Dự án gần đây…** reopen it. You can also drop a `.t17proj` on the window. Exporting a picture is separate: **Xuất ảnh (Ctrl+E)**, **Xuất tất cả ảnh (Ctrl+Shift+E)**.
- A `.t17proj` is a plain ZIP: `project.json` (Studio style + settings, Sketch Focus layers/masks/filters/transitions, Semantic Vision regions and protection settings, Smart Scan job + OCR text, and the undo history of every editor) plus `images/` with the original photos byte for byte. The originals on disk are never changed, and the project still opens if they were moved.
- Default folder: `Documents\T17 Sketch Studio\Projects` (the dialog lets you pick any folder). The title bar shows `●` while there are unsaved changes; closing the window then asks Save / Don't save / Cancel.
- Code: `project.js` (format, ZIP writer/reader with CRC checks), `electron/project-main.cjs` (dialogs, atomic write, recent list, close guard). Test: `xvfb-run -a node scripts/project-smoke.cjs <photo>`.

### Autosave and crash recovery (new in v0.17)

While there are unsaved changes the desktop app keeps a copy in its own recovery folder (`electron/recovery.cjs`): a few seconds after you pause, and at least once a minute while you work. Photos and PDFs are written once, then only the state. After a crash or a power cut the next start offers to restore it. Your `.t17proj` file is never touched; saving, discarding or closing normally removes the copy. Test: `xvfb-run -a node scripts/recovery-smoke.cjs <photo>`.

## Responsiveness and undo history (new in v0.8)

- **Nothing heavy runs on the UI thread.** Studio styles render in two background workers: one for the picture you are editing, one for thumbnails, the style gallery and export, so the preview never waits behind them. Queued renders are replaced by the newest one (dragging a slider renders only the last value) and thumbnails of a photo you left are cancelled.
- **Sketch Focus renders in its own worker** (`focus-worker.js`, the same compositor as `focus-layers.js`), including Studio filters on region layers. Export runs in a short-lived worker that is closed afterwards, so its memory is returned. If workers are unavailable the app falls back to the old main-thread path.
- Measured on a 3000 px photo (headless Chromium, 4 cores): before, dragging a Sketch Focus slider blocked the window 100–150 ms per step and a 3000 px Focus export froze it for ~2.9 s; after, no main-thread task over 50 ms in the same scenario.
- **Undo / redo**: `history.js` (window.T17History) keeps up to 200 steps per editor (Studio, Sketch Focus), also bounded by memory (48 MB of snapshots). Sketch Focus history covers shapes, layers, each layer's filter and settings, transitions, background and paper. One slider drag is one step. Toolbar: Undo, Redo and a History list (click a row to jump there); Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z also work while a slider has focus.

## Building

Requires Node.js 22:

```bash
npm install
npm run packs     # downloads the model files from their publishers, checks SHA-256, builds .cache/packs/*.t17model
npm test          # syntax check + filters, Sketch Focus, module manager, semantic scene and real-model OCR tests
npm run quality   # statistics per style on synthetic scenes; add -- --png out/ to save renders
npm run dist      # Windows portable exe (electron-builder) — app only, no model inside
npm run release   # dist/release/T17SketchStudio/{T17SketchStudio.exe, Data/Models (Core AI)} + model-packs/
xvfb-run -a npm run vision:smoke -- --photos <dir> --report docs/VISION_REPORT.md   # real Electron + real models end-to-end
npm run scan:report -- --out docs/SMART_SCAN_REPORT.md  # Smart Scan quality table -> docs/SMART_SCAN_REPORT.md
xvfb-run -a npm run scan:smoke -- --report docs/SMART_SCAN_E2E.md   # Smart Scan in the real Electron app (OCR needs npm run packs)
npm run ocr:bench -- --samples .cache/bench/samples --configs base,hand+vi+lex   # Vietnamese OCR benchmark (scripts/ocr-bench-make.cjs builds the pages)
xvfb-run -a npm run ocr:smoke -- --report docs/OCR_E2E.md            # handwriting OCR, review, export in Electron (needs the packs + scripts/vietocr)
```

GitHub Actions builds on pushes to `main` and on pull requests (Actions → Build Windows Portable → Artifacts):
**T17SketchStudio-Windows-Portable** (exe + `Data/` with Core AI — keep them together), **T17SketchStudio-Model-Packs**
(offline `.t17model` installers, incl. optional modules) and **T17SketchStudio-Windows-Classic-exe** (exe only = Classic Only).
The exe bundles Electron/Chromium, so it is large (~71 MB), but needs no installation and no separate runtime.

### Tests

`tests/filters.test.cjs` renders every style on synthetic scenes with known regions and checks that:
results are not washed out or flat; the dark mass stays dark and the face stays lighter than it;
light backgrounds and a bright sky stay clean paper (no hatching wallpaper); line styles keep the main
building contour and leave flat walls clean; hatch coverage rises with darkness; dark (night) photos
are not turned into a black sheet; no two styles are near-identical; preview and full-size output
have the same tone; results are deterministic and the stroke seed works; the v0.2 API still works.

`tests/harvester.test.cjs` runs the Image Harvester core against a local test website: crawl depth and
scope, robots.txt, CSS / lazy / srcset / script detection, SHA-256 de-duplication, fake image files, SSRF
(private addresses, redirects into the LAN), size limits, path traversal and Windows names, file naming,
no-overwrite, Mode A / Mode B, metadata, pause / resume / stop / retry and session persistence.
`xvfb-run -a node scripts/harvester-smoke.cjs` drives the real Electron app through the whole Harvester UI.

`tests/scan.test.cjs` uses handwritten pages (ô ly, ruled), technical sketches (grid, dot paper), a printed
document with stamp and signature and a blueprint (`tests/fixtures/scan`, made by `scripts/make-scan-fixtures.cjs`),
photographs them in simulation (`tests/scan-sim.cjs`: camera tilt, shadow, fold, noise, blur) and checks corner
error, kept ink, false ink, pattern residue, deskew, aspect ratio, edits, presets and the PDF writer.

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

- The filters are algorithmic simulations. On their own they do not understand the scene; Semantic Vision
  now tells them where faces and text are, but only faces and text (bounding boxes for objects/hands/pose),
  and they still will not invent missing detail.
- Semantic Vision: BlazeFace + Face Landmarker find frontal and moderately turned faces; very small, strongly
  turned or occluded faces can be missed (the 4-tile scan helps with small ones). OCR (tessdata_fast) is good
  on printed text, weaker on handwriting, stylised signage, curved or very small text. "Hide Text" covers text
  with a blur of its surroundings; it does not reconstruct the background (no inpainting). Busy, flat-lit or very
  low-contrast photos give weaker results; a subject that stands out from its background works best.
- Line extraction follows tone edges, so a face against a similar-toned wall can lose part of its outline,
  and textured areas (grass, gravel, hair) can still produce more marks than an artist would draw.
- Hatching uses fixed angles per layer with wobble, not true contour hatching that wraps around 3D form.
- Watercolor is a lightweight procedural approximation (no fluid simulation); colour edges can look soft
  rather than having crisp wet-on-dry borders. Very dark photos keep dark washes in colour styles.
- Large exports (7 MP+) take several seconds; output is raster only (no SVG/vector tracing).
- Loose Ink & Watercolor imitates the look of a loose urban sketch, but its drips, blooms and splatter are
  placed by rules and noise, not by composition; on busy photos it can look noisier than an artist would draw.
- Sketch Focus renders its own styles on the main thread; Studio styles used in a region run in the worker (about 1–2 s per region at preview size, a few seconds each at 3000 px export). The luminosity and bleed transitions are rule-based, not a simulation of real paint flow.
- Batch export triggers several downloads, which the browser may ask permission for.
- Image Harvester: no login / cookies / CAPTCHA solving (by design), no system proxy support yet, and the
  JavaScript-rendering option is slower and can miss lazy images that wait for an image load event. See
  [docs/HARVESTER.md](docs/HARVESTER.md#giới-hạn-hiện-tại).
- Smart Scan: paper detection needs the page edge to be visible against a different background (white paper on a
  white desk may need the 4 corners set by hand); heavy curl of a thick notebook spine is only flattened as far as
  lighting goes, not geometrically; handwriting OCR is much better with the VietOCR pack but still needs review
  on real notebook photos (about half of the characters right on low-resolution phone screenshots, see
  [docs/OCR_UPGRADE_ASSESSMENT.md](docs/OCR_UPGRADE_ASSESSMENT.md)); labels inside drawings are read only when they
  form text lines. See
  [docs/SMART_SCAN.md](docs/SMART_SCAN.md).
- The implementation is original; techniques follow published ideas (guided filter: He et al. 2010;
  DoG/XDoG line drawing: Winnemöller et al.; watercolor pigment density: Bousseau et al. 2006;
  line integral convolution: Cabral & Leedom 1993). No third-party code is included.

## Source research and techniques

- [pv2004/Image-to-Pencil-Sketch](https://github.com/pv2004/Image-to-Pencil-Sketch): inverted blur / dodge pencil concepts.
- [bucks-hub/image-cartoonifier-opencv](https://github.com/bucks-hub/image-cartoonifier-opencv): color smoothing and edge-mask concepts.
- [mattbloom1/posterizer](https://github.com/mattbloom1/posterizer): halftone, posterization and layered print approaches.
- [AnkitK724/CodeSketch](https://github.com/AnkitK724/CodeSketch): multi-style interface inspiration.

Their software code is not included. Before any future source-code integration, review and preserve each dependency's applicable license.

## License

MIT, see [LICENSE](LICENSE).
