# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Running the App

No build step required. Serve with any static file server:

```bash
python3 -m http.server 4322
# then open http://localhost:4322
```

A `.claude/launch.json` is configured — use `preview_start` with name `"gradient"` to start the server via the preview MCP.

## Architecture

Single-page vanilla JS app. Three files, no dependencies, no bundler:

- **`index.html`** — layout only: canvas elements, SVG overlay, palette container, upload button
- **`style.css`** — layout and visual styling
- **`app.js`** — all application logic

### Core data model (`app.js`)

- `line` — two endpoints `{x1,y1,x2,y2}` in canvas pixels defining the sample line
- `stops` — array of `{t, color}` where `t ∈ [0,1]` is position along the line vector, `color` is `{r,g,b,a}` sampled from the image

### Rendering pipeline

1. User drags line or stops → updates `line` / `stops[i].t`
2. `sampleAll()` calls `imageCtx.getImageData()` at each stop's canvas coordinate → fills `stops[i].color`
3. `rebuildSVG()` redraws the SVG overlay (line + endpoint circles + stop circles)
4. `renderGradient()` redraws the right canvas using `ctx.createLinearGradient()` with the sampled colors
5. `renderPalette()` rebuilds the swatch row from sorted stops

### Key constants

- `CANVAS_W / CANVAS_H` — display canvas size (390×520); the image is scaled to fit within this
- `MAX_STOPS` — 10
- Wallpaper export size: 1080×1920 (off-screen canvas, `toBlob()` → anchor download)

### SVG overlay

Positioned absolutely over the left canvas. The hit-transparent line segment (`pointer-events: stroke`) handles click-to-add-stop. Endpoint circles and stop circles each have their own `mousedown` handlers that set `dragging` state; global `mousemove`/`mouseup` listeners on `document` handle the drag.
