'use strict';

const imageCanvas = document.getElementById('image-canvas');
const imageCtx = imageCanvas.getContext('2d', { willReadFrequently: true });
const gradientCanvas = document.getElementById('gradient-canvas');
const gradientCtx = gradientCanvas.getContext('2d');
const svgOverlay = document.getElementById('svg-overlay');
const paletteEl = document.getElementById('palette-swatches');
const downloadBtn = document.getElementById('download-btn');
const fileInput = document.getElementById('file-input');

const CANVAS_W = 390;
const CANVAS_H = 520;
const MAX_STOPS = 10;
const STOP_R = 8;
const END_R = 6;

let img = null;
let imgNaturalW = 1, imgNaturalH = 1;

// Line defined by two endpoints (in canvas px)
let line = {
  x1: CANVAS_W / 2, y1: CANVAS_H * 0.08,
  x2: CANVAS_W / 2, y2: CANVAS_H * 0.92,
};

// Stops: t ∈ [0,1] along the line
let stops = [0, 0.2, 0.4, 0.6, 0.8, 1.0].map(t => ({ t, color: null }));

let selectedStop = null; // index
let dragging = null; // { type: 'stop'|'p1'|'p2', index?, startT?, startMouse? }

// ─── SVG helpers ──────────────────────────────────────────────────────────────

function stopPx(t) {
  return {
    x: line.x1 + (line.x2 - line.x1) * t,
    y: line.y1 + (line.y2 - line.y1) * t,
  };
}

function projectOntoLine(mx, my) {
  const dx = line.x2 - line.x1, dy = line.y2 - line.y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return 0;
  const t = ((mx - line.x1) * dx + (my - line.y1) * dy) / len2;
  return Math.max(0, Math.min(1, t));
}

function svgNS(tag, attrs) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function rebuildSVG() {
  while (svgOverlay.firstChild) svgOverlay.removeChild(svgOverlay.lastChild);

  // Main line (click to add stop)
  const lineEl = svgNS('line', {
    x1: line.x1, y1: line.y1, x2: line.x2, y2: line.y2,
    class: 'stop-line',
    'pointer-events': 'stroke',
    'stroke-width': 12,
    stroke: 'rgba(255,255,255,0.01)',
  });
  const visLine = svgNS('line', {
    x1: line.x1, y1: line.y1, x2: line.x2, y2: line.y2,
    class: 'stop-line',
    'pointer-events': 'none',
  });
  svgOverlay.appendChild(lineEl);
  svgOverlay.appendChild(visLine);

  lineEl.addEventListener('click', onLineClick);

  // Endpoint 1
  const ep1 = svgNS('circle', { cx: line.x1, cy: line.y1, r: END_R, class: 'endpoint', 'data-ep': '1' });
  svgOverlay.appendChild(ep1);
  ep1.addEventListener('mousedown', e => startDrag(e, { type: 'p1' }));

  // Endpoint 2
  const ep2 = svgNS('circle', { cx: line.x2, cy: line.y2, r: END_R, class: 'endpoint', 'data-ep': '2' });
  svgOverlay.appendChild(ep2);
  ep2.addEventListener('mousedown', e => startDrag(e, { type: 'p2' }));

  // Color stops
  stops.forEach((stop, i) => {
    const { x, y } = stopPx(stop.t);
    const c = svgNS('circle', {
      cx: x, cy: y, r: STOP_R,
      class: 'stop-circle' + (selectedStop === i ? ' selected' : ''),
      'data-idx': i,
    });
    svgOverlay.appendChild(c);
    c.addEventListener('mousedown', e => {
      e.stopPropagation();
      selectedStop = i;
      rebuildSVG();
      startDrag(e, { type: 'stop', index: i });
    });
  });
}

// ─── Drag ─────────────────────────────────────────────────────────────────────

function svgPoint(e) {
  const rect = svgOverlay.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

function startDrag(e, info) {
  e.preventDefault();
  dragging = info;
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseup', onMouseUp);
}

function onMouseMove(e) {
  if (!dragging) return;
  const { x, y } = svgPoint(e);
  if (dragging.type === 'p1') {
    line.x1 = clamp(x, 0, CANVAS_W);
    line.y1 = clamp(y, 0, CANVAS_H);
  } else if (dragging.type === 'p2') {
    line.x2 = clamp(x, 0, CANVAS_W);
    line.y2 = clamp(y, 0, CANVAS_H);
  } else if (dragging.type === 'stop') {
    const t = projectOntoLine(x, y);
    stops[dragging.index].t = t;
  }
  sampleAll();
  rebuildSVG();
  renderGradient();
  renderPalette();
}

function onMouseUp() {
  dragging = null;
  document.removeEventListener('mousemove', onMouseMove);
  document.removeEventListener('mouseup', onMouseUp);
}

function onLineClick(e) {
  if (stops.length >= MAX_STOPS) return;
  const { x, y } = svgPoint(e);
  const t = projectOntoLine(x, y);
  // Don't add if clicking near existing stop
  for (const s of stops) {
    if (Math.abs(s.t - t) < 0.03) return;
  }
  stops.push({ t, color: null });
  stops.sort((a, b) => a.t - b.t);
  sampleAll();
  rebuildSVG();
  renderGradient();
  renderPalette();
}

// ─── Delete ───────────────────────────────────────────────────────────────────

document.addEventListener('keydown', e => {
  if ((e.key === 'Delete' || e.key === 'Backspace') && selectedStop !== null) {
    if (stops.length <= 2) return; // keep minimum 2
    stops.splice(selectedStop, 1);
    selectedStop = null;
    rebuildSVG();
    renderGradient();
    renderPalette();
  }
});

function deleteStop(i) {
  if (stops.length <= 2) return;
  stops.splice(i, 1);
  if (selectedStop === i) selectedStop = null;
  else if (selectedStop > i) selectedStop--;
  rebuildSVG();
  renderGradient();
  renderPalette();
}

// ─── Color sampling ───────────────────────────────────────────────────────────

function sampleAt(t) {
  if (!img) return { r: 128, g: 128, b: 128, a: 255 };
  const { x, y } = stopPx(t);
  // Map canvas px → image px
  const ix = Math.round((x / CANVAS_W) * imgNaturalW);
  const iy = Math.round((y / CANVAS_H) * imgNaturalH);
  const px = Math.max(0, Math.min(imgNaturalW - 1, ix));
  const py = Math.max(0, Math.min(imgNaturalH - 1, iy));
  const d = imageCtx.getImageData(px, py, 1, 1).data;
  return { r: d[0], g: d[1], b: d[2], a: d[3] };
}

function sampleAll() {
  stops.forEach(s => { s.color = sampleAt(s.t); });
}

// ─── Gradient render ──────────────────────────────────────────────────────────

function renderGradient() {
  const w = gradientCanvas.width;
  const h = gradientCanvas.height;
  gradientCtx.clearRect(0, 0, w, h);
  const sorted = [...stops].sort((a, b) => a.t - b.t);
  if (sorted.length < 2 || !sorted[0].color) return;
  const grad = gradientCtx.createLinearGradient(0, 0, 0, h);
  sorted.forEach(s => {
    const { r, g, b, a } = s.color;
    grad.addColorStop(s.t, `rgba(${r},${g},${b},${a / 255})`);
  });
  gradientCtx.fillStyle = grad;
  gradientCtx.fillRect(0, 0, w, h);
}

// ─── Palette ──────────────────────────────────────────────────────────────────

function toHex(c) {
  return '#' + [c.r, c.g, c.b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function renderPalette() {
  paletteEl.innerHTML = '';
  const sorted = [...stops].map((s, origIdx) => ({ ...s, origIdx })).sort((a, b) => a.t - b.t);
  sorted.forEach((s, i) => {
    const c = s.color || { r: 128, g: 128, b: 128, a: 255 };
    const hex = toHex(c);
    const rgba = `rgba(${c.r},${c.g},${c.b},${(c.a / 255).toFixed(2)})`;

    const swatch = document.createElement('div');
    swatch.className = 'swatch';
    swatch.style.background = hex;
    swatch.title = 'Click to copy hex';

    const info = document.createElement('div');
    info.className = 'swatch-info';
    info.innerHTML = `${hex}<br>${rgba}`;
    swatch.appendChild(info);

    const delBtn = document.createElement('button');
    delBtn.className = 'swatch-delete';
    delBtn.textContent = '×';
    delBtn.title = 'Remove stop';
    delBtn.addEventListener('click', e => {
      e.stopPropagation();
      deleteStop(s.origIdx);
    });
    swatch.appendChild(delBtn);

    swatch.addEventListener('click', () => {
      navigator.clipboard.writeText(hex).catch(() => {});
    });

    paletteEl.appendChild(swatch);
  });
}

// ─── Image loading ────────────────────────────────────────────────────────────

function loadImage(src) {
  const image = new Image();
  image.onload = () => {
    img = image;
    imgNaturalW = image.naturalWidth;
    imgNaturalH = image.naturalHeight;
    // Fit image into canvas preserving aspect
    const ratio = Math.min(CANVAS_W / imgNaturalW, CANVAS_H / imgNaturalH);
    const drawW = Math.round(imgNaturalW * ratio);
    const drawH = Math.round(imgNaturalH * ratio);
    imageCanvas.width = drawW;
    imageCanvas.height = drawH;
    gradientCanvas.width = drawW;
    gradientCanvas.height = drawH;
    imageCtx.drawImage(image, 0, 0, drawW, drawH);
    // Re-init line
    line = { x1: drawW / 2, y1: drawH * 0.08, x2: drawW / 2, y2: drawH * 0.92 };
    stops = [0, 0.2, 0.4, 0.6, 0.8, 1.0].map(t => ({ t, color: null }));
    selectedStop = null;
    sampleAll();
    rebuildSVG();
    renderGradient();
    renderPalette();
  };
  image.src = src;
}

fileInput.addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  loadImage(url);
});

// ─── Download ─────────────────────────────────────────────────────────────────

downloadBtn.addEventListener('click', () => {
  const W = 1080, H = 1920;
  const offscreen = document.createElement('canvas');
  offscreen.width = W;
  offscreen.height = H;
  const ctx = offscreen.getContext('2d');
  const sorted = [...stops].sort((a, b) => a.t - b.t);
  if (sorted.length < 2 || !sorted[0].color) return;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  sorted.forEach(s => {
    const { r, g, b, a } = s.color;
    grad.addColorStop(s.t, `rgba(${r},${g},${b},${a / 255})`);
  });
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  offscreen.toBlob(blob => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'gradient-wallpaper.png';
    a.click();
  });
});

// ─── Utils ────────────────────────────────────────────────────────────────────

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

// ─── Init with placeholder gradient ──────────────────────────────────────────

imageCanvas.width = CANVAS_W;
imageCanvas.height = CANVAS_H;
gradientCanvas.width = CANVAS_W;
gradientCanvas.height = CANVAS_H;

// Draw a placeholder checkerboard so the canvas is visible before upload
(function drawPlaceholder() {
  const size = 20;
  for (let y = 0; y < CANVAS_H; y += size) {
    for (let x = 0; x < CANVAS_W; x += size) {
      imageCtx.fillStyle = ((x / size + y / size) % 2 === 0) ? '#ddd' : '#eee';
      imageCtx.fillRect(x, y, size, size);
    }
  }
  imageCtx.fillStyle = '#aaa';
  imageCtx.font = '16px sans-serif';
  imageCtx.textAlign = 'center';
  imageCtx.fillText('Upload an image', CANVAS_W / 2, CANVAS_H / 2);
  stops.forEach(s => { s.color = { r: 128, g: 128, b: 128, a: 255 }; });
  rebuildSVG();
  renderGradient();
  renderPalette();
})();
