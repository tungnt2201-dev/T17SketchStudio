# T17 Sketch Studio v0.3

**10 non-AI offline photo filters + Sketch Focus · Windows portable · JavaScript Canvas**

## Effects

1. Pencil Graphite — shadows plus pencil detail, darker than v0.1
2. Clean Line Art — outlines for coloring-page style
3. Crosshatch Shading — image-adaptive diagonal stroke density
4. Pen & Ink — classic ink with controlled hatching
5. Charcoal Drawing — granular dark tonal sketch
6. Ink Wash — tonal ink illustration
7. Color Pencil — keeps the source colors and edges
8. Cartoon Color — quantized colors and stronger outlines
9. Posterize — reduced palette print look
10. Halftone Print — tonal dot-screen print

The four original filters were often too pale, and crosshatching appeared even over white areas. V0.2 changes the processing engine to preserve tonal mass and gates hatching on photo darkness.

## Sketch Focus (new in v0.3)

Draw a focus area on the photo: only that area is drawn as a sketch / ink / watercolour, while the rest is blurred, faded and desaturated so the eye goes to the subject. Edges are feathered so there is no hard cut.

This is **classical offline image stylization** (blurs, edge detection, tonal mapping, seeded noise). It is **not generative AI**: nothing is downloaded, no model is used, no photo leaves the device.

### How to use

1. Open a photo, then click the **Sketch Focus** tab.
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

The preview is rendered at 600 / 900 / 1400 px (selectable). Export re-renders at the original resolution, capped at 3000 px on the longest side to keep memory use reasonable. With an empty mask the whole photo gets the outer treatment.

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

## Usage (Studio tab)

- Download the Windows Portable artifact from **Actions → Build Windows Portable → latest successful run → Artifacts**.
- Unzip, run `T17SketchStudio-0.3.0-portable-x64.exe`.
- Open a photo, choose one of ten styles, adjust strength / detail / contrast / paper / ink.
- Use **Thư viện 10 kiểu** to compare styles, then click a specific style for PNG/JPG/WebP export.
- `index.html` can also be opened in Chrome/Edge for a no-install preview (keep `filters-v2.js` and the `focus-*.js` files next to it).
- All photos stay local; no network inference or uploads.

## Building

Requires Node.js 22 on a development machine:

```bash
npm install
npm test
npm run dist
```

GitHub Actions runs the tests and creates a portable Windows executable on every push to `main` and on pull requests. Portable means no installation or separately-installed Node/Python runtime; Electron/Chromium are bundled, so the file is relatively large.

## Important limitations

- Results use classic image algorithms, **not generative AI**. Visual comparisons previously presented were AI concept illustrations, not actual repo output.
- V0.2 does not implement true SVG vector tracing, and in the Studio tab the preview is capped at 1400px and export uses preview resolution. Sketch Focus exports at original resolution up to 3000px.
- Sketch Focus renders on the main thread; at the 1400px preview setting heavy styles can take a few hundred ms per change, and a 3000px export a few seconds.
- Batch export makes multiple downloads and may need browser permission.
- The source implements new algorithms and **does not copy third-party implementation code**.

## Source research and techniques

- [pv2004/Image-to-Pencil-Sketch](https://github.com/pv2004/Image-to-Pencil-Sketch): inverted blur / dodge pencil concepts.
- [bucks-hub/image-cartoonifier-opencv](https://github.com/bucks-hub/image-cartoonifier-opencv): color smoothing and edge-mask concepts.
- [mattbloom1/posterizer](https://github.com/mattbloom1/posterizer): halftone, posterization and layered print approaches.
- [AnkitK724/CodeSketch](https://github.com/AnkitK724/CodeSketch): multi-style interface inspiration.

Their software code is not included. Before any future source-code integration, review and preserve each dependency's applicable license.

## License

MIT, see [LICENSE](LICENSE).
