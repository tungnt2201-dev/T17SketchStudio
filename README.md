# T17 Sketch Studio

Offline photo-to-sketch studio for Windows. Four algorithmic, non-AI filters: Pencil, Line Art, Crosshatch and Pen & Ink.

## Run locally

Open `index.html` in a modern browser; all image processing happens locally. No upload, API, or AI inference.

## Build Windows portable executable

```bash
npm install
npm run dist
```

The output will be in `dist/`. Alternatively go to GitHub **Actions → Build Windows Portable**, run the workflow and download the artifact. The workflow also runs on pushes to `main`.

## Features

- Import files by picker or drag-and-drop; supported formats depend on browser decoding (PNG/JPEG/WebP).
- Four sketch styles using Canvas 2D pixel operations; adjustable detail, strength, contrast and ink tone.
- Before/after preview, 2×2 comparison, PNG/JPEG/WebP export and batch export.
- Local application, no tracking or remote service.

## Attribution

This initial implementation is original Canvas code, **not a copy of other repositories**. Inspirations for future compatibility investigation include [CodeSketch](https://github.com/AnkitK724/CodeSketch), [pencil_art](https://github.com/NitroBrain/pencil_art), and [linedraw](https://github.com/LingDong-/linedraw). Their original code is not included.

## Limitations

Algorithmic filter results differ from AI-generated illustrative mockups. No true vector SVG extraction in V1, and performance varies with image resolution.

## License

MIT — see `LICENSE`.
