# T17 Sketch Studio v0.2

**10 non-AI offline photo filters · Windows portable · JavaScript Canvas**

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

## Usage

- Download the Windows Portable artifact from **Actions → Build Windows Portable → latest successful run → Artifacts**.
- Unzip, run `T17SketchStudio-0.2.0-portable-x64.exe`.
- Open a photo, choose one of ten styles, adjust strength / detail / contrast / paper / ink.
- Use **Thư viện 10 kiểu** to compare styles, then click a specific style for PNG/JPG/WebP export.
- `index.html` can also be opened in Chrome/Edge for a no-install preview (keep `filters-v2.js` next to it).
- All photos stay local; no network inference or uploads.

## Building

Requires Node.js 22 on a development machine:

```bash
npm install
npm test
npm run dist
```

GitHub Actions runs smoke tests and creates a portable Windows executable. Portable means no installation or separately-installed Node/Python runtime; Electron/Chromium are bundled, so the file is relatively large.

## Important limitations

- Results use classic image algorithms, **not generative AI**. Visual comparisons previously presented were AI concept illustrations, not actual repo output.
- V0.2 does not implement true SVG vector tracing, and raster output preview is capped at 1400px maximum dimension. Export currently uses preview resolution.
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
