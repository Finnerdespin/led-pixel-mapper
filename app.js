'use strict';

const LOGICAL_W = 1000;
const LOGICAL_H = 600;

const state = {
  shapes: [],
  selectedId: null,
  tool: 'select',
};

let canvas = null;
let ctx = null;
let drawing = null;
let move = null;

function uid() { return Math.random().toString(36).slice(2, 10); }
function getSelected() { return state.shapes.find(s => s.id === state.selectedId) || null; }

function logicalPos(e) {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const scale = Math.min(r.width / LOGICAL_W, r.height / LOGICAL_H);
  const offX = (r.width - LOGICAL_W * scale) / 2;
  const offY = (r.height - LOGICAL_H * scale) / 2;
  const x = (e.clientX - r.left - offX) / scale;
  const y = (e.clientY - r.top - offY) / scale;
  return { x: Math.max(0, Math.min(LOGICAL_W, x)), y: Math.max(0, Math.min(LOGICAL_H, y)) };
}

function setup() {
  canvas = document.getElementById('canvas');
  const stage = document.getElementById('stage');
  ctx = canvas.getContext('2d');
  const ro = new ResizeObserver(draw);
  ro.observe(stage);
  draw();
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  document.getElementById('exportBtn').addEventListener('click', exportJSON);
  document.getElementById('exportPresetBtn').addEventListener('click', exportResolumePreset);
  document.getElementById('clearBtn').addEventListener('click', () => {
    state.shapes = [];
    state.selectedId = null;
    draw();
    renderAll();
  });
  document.querySelectorAll('.tool').forEach(btn => {
    btn.addEventListener('click', () => {
      state.tool = btn.dataset.tool;
      document.querySelectorAll('.tool').forEach(b => b.classList.toggle('active', b.dataset.tool === state.tool));
      canvas.style.cursor = state.tool === 'select' ? 'default' : 'crosshair';
    });
  });
}

function draw() {
  const stage = document.getElementById('stage');
  const r = stage.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  if (r.width === 0 || r.height === 0) return;
  if (canvas.width !== Math.round(r.width * dpr) || canvas.height !== Math.round(r.height * dpr)) {
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
  }
  const scale = Math.min(r.width / LOGICAL_W, r.height / LOGICAL_H);
  const offX = (r.width - LOGICAL_W * scale) / 2;
  const offY = (r.height - LOGICAL_H * scale) / 2;
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offX, dpr * offY);

  ctx.fillStyle = '#0b1020';
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  ctx.strokeStyle = 'rgba(148,163,184,0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 50; x < LOGICAL_W; x += 50) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, LOGICAL_H); }
  for (let y = 50; y < LOGICAL_H; y += 50) { ctx.moveTo(0, y + 0.5); ctx.lineTo(LOGICAL_W, y + 0.5); }
  ctx.stroke();

  for (const s of state.shapes) drawShape(s);

  const sel = getSelected();
  if (sel) drawSelection(sel);
}

function drawShape(s) {
  ctx.save();
  ctx.strokeStyle = '#22c55e';
  ctx.fillStyle = 'rgba(34,197,94,0.18)';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (s.type === 'rect') { ctx.fillRect(s.x, s.y, s.w, s.h); ctx.strokeRect(s.x, s.y, s.w, s.h); }
  else if (s.type === 'circle') { ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(0.5, s.r), 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  else if (s.type === 'line') { ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke(); }
  else if (s.type === 'freehand') {
    ctx.beginPath();
    s.points.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    ctx.stroke();
  }
  ctx.restore();
}

function drawSelection(s) {
  ctx.save();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  if (s.type === 'rect') ctx.strokeRect(s.x, s.y, s.w, s.h);
  else if (s.type === 'circle') { ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(1, s.r), 0, Math.PI * 2); ctx.stroke(); }
  else if (s.type === 'line') { ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke(); }
  else if (s.type === 'freehand') { ctx.beginPath(); s.points.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); }); ctx.stroke(); }
  ctx.restore();
}

function distToSeg(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((x - x1) * dx + (y - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const px = x1 + dx * t, py = y1 + dy * t;
  return Math.hypot(x - px, y - py);
}

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function hitShape(s, x, y) {
  switch (s.type) {
    case 'rect': return x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h;
    case 'circle': return Math.hypot(x - s.x, y - s.y) <= Math.max(1, s.r);
    case 'line': return distToSeg(x, y, s.x1, s.y1, s.x2, s.y2) <= 8;
    case 'freehand': {
      const pts = s.points;
      for (let i = 0; i < pts.length - 1; i++) if (distToSeg(x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= 8) return true;
      if (pts.length > 0) return distToSeg(x, y, pts[0].x, pts[0].y, pts[pts.length - 1].x, pts[pts.length - 1].y) <= 8;
      return false;
    }
  }
  return false;
}

function hitTest(x, y, excludeId) {
  for (let i = state.shapes.length - 1; i >= 0; i--) {
    const s = state.shapes[i];
    if (s.id === excludeId) continue;
    if (hitShape(s, x, y)) return s;
  }
  return null;
}

function onPointerDown(e) {
  e.preventDefault();
  const p = logicalPos(e);
  if (state.tool === 'select') {
    const s = hitTest(p.x, p.y, null);
    if (s) {
      state.selectedId = s.id;
      move = { id: s.id, orig: cloneShape(s), startX: p.x, startY: p.y };
    } else {
      state.selectedId = null;
    }
    draw();
    renderAll();
    return;
  }
  drawing = { tool: state.tool, start: { ...p }, current: { ...p } };
  if (state.tool === 'freehand') drawing.points = [{ ...p }];
}

function onPointerMove(e) {
  const p = logicalPos(e);
  if (drawing) {
    if (drawing.tool === 'freehand') {
      const last = drawing.points[drawing.points.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 4) drawing.points.push({ ...p });
    } else {
      drawing.current = { ...p };
    }
    draw();
  }
  if (move) {
    const s = state.shapes.find(sh => sh.id === move.id);
    if (s) {
      const ns = cloneShape(s);
      const dx = p.x - move.startX;
      const dy = p.y - move.startY;
      if (ns.type === 'rect') { ns.x = move.orig.x + dx; ns.y = move.orig.y + dy; }
      else if (ns.type === 'circle') { ns.x = move.orig.x + dx; ns.y = move.orig.y + dy; }
      else if (ns.type === 'line') { ns.x1 = move.orig.x1 + dx; ns.y1 = move.orig.y1 + dy; ns.x2 = move.orig.x2 + dx; ns.y2 = move.orig.y2 + dy; }
      else { for (const pt of ns.points) { pt.x += dx; pt.y += dy; } }
      const idx = state.shapes.findIndex(sh => sh.id === move.id);
      state.shapes[idx] = ns;
      draw();
      renderAll();
    }
  }
}

function onPointerUp(e) {
  if (drawing) {
    const d = drawing;
    const p = logicalPos(e);
    if (d.tool === 'rect') {
      const x = Math.min(d.start.x, p.x), y = Math.min(d.start.y, p.y);
      const s = { id: uid(), type: 'rect', x, y, w: Math.max(1, Math.abs(p.x - d.start.x)), h: Math.max(1, Math.abs(p.y - d.start.y)) };
      s.mapping = { enabled: false, count: 1, startX: s.x, startY: s.y, endX: s.x + s.w, endY: s.y + s.h, direction: 'forward', reverse: false, spacing: 0 };
      s.dmx = { startAddress: 1, brightness: 255 };
      state.shapes.push(s);
      state.selectedId = s.id;
    } else if (d.tool === 'circle') {
      const s = { id: uid(), type: 'circle', x: d.start.x, y: d.start.y, r: Math.max(1, Math.hypot(p.x - d.start.x, p.y - d.start.y)) };
      s.mapping = { enabled: false, count: 1, startX: s.x - s.r, startY: s.y, endX: s.x + s.r, endY: s.y, direction: 'forward', reverse: false, spacing: 0 };
      s.dmx = { startAddress: 1, brightness: 255 };
      state.shapes.push(s);
      state.selectedId = s.id;
    } else if (d.tool === 'line') {
      const s = { id: uid(), type: 'line', x1: d.start.x, y1: d.start.y, x2: p.x, y2: p.y };
      s.mapping = { enabled: false, count: 1, startX: s.x1, startY: s.y1, endX: s.x2, endY: s.y2, direction: 'forward', reverse: false, spacing: 0 };
      s.dmx = { startAddress: 1, brightness: 255 };
      state.shapes.push(s);
      state.selectedId = s.id;
    } else if (d.tool === 'freehand') {
      const pts = d.points.filter((pt, i, arr) => i === 0 || Math.hypot(pt.x - arr[i - 1].x, pt.y - arr[i - 1].y) > 4);
      const s = { id: uid(), type: 'freehand', points: pts.length > 1 ? pts : [{ x: d.start.x, y: d.start.y }, { ...p }] };
      s.mapping = { enabled: false, count: 1, startX: s.points[0].x, startY: s.points[0].y, endX: s.points[s.points.length - 1].x, endY: s.points[s.points.length - 1].y, direction: 'forward', reverse: false, spacing: 0 };
      s.dmx = { startAddress: 1, brightness: 255 };
      state.shapes.push(s);
      state.selectedId = s.id;
    }
    drawing = null;
    draw();
  }
  move = null;
}

function cloneShape(s) { return JSON.parse(JSON.stringify(s)); }

function getShapeStart(s) { return { x: s.type === 'rect' || s.type === 'circle' ? s.x : s.type === 'line' ? s.x1 : s.points[0].x, y: s.type === 'rect' || s.type === 'circle' ? s.y : s.type === 'line' ? s.y1 : s.points[0].y }; }
function getShapeEnd(s) { return { x: s.type === 'rect' ? s.x + s.w : s.type === 'circle' ? s.x : s.type === 'line' ? s.x2 : s.points[s.points.length - 1].x, y: s.type === 'rect' ? s.y + s.h : s.type === 'circle' ? s.y : s.type === 'line' ? s.y2 : s.points[s.points.length - 1].y }; }

function computePixels(s) {
  const m = s.mapping || { count: 1, startX: 0, startY: 0, endX: 0, endY: 0, direction: 'forward', reverse: false, spacing: 0 };
  const N = Math.max(1, Math.round(m.count) || 1);
  const spacing = Math.max(0, m.spacing) || 0;
  const arr = [];
  if (s.type === 'line') {
    const x1 = s.x1, y1 = s.y1, x2 = s.x2, y2 = s.y2;
    const L = Math.hypot(x2 - x1, y2 - y1) || 1e-6;
    const segs = spacing > 0 ? Math.max(1, Math.round(L / spacing)) : Math.max(1, N - 1);
    const raw = [];
    for (let i = 0; i <= segs; i++) { const t = segs === 0 ? 0 : i / segs; raw.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t }); }
    let out = raw;
    if (m.reverse) out = out.slice().reverse();
    for (const p of out.slice(0, N)) arr.push(p);
  } else if (s.type === 'circle') {
    const raw = [];
    for (let i = 0; i < N; i++) { const a = (2 * Math.PI * i) / N; raw.push({ x: s.x + s.r * Math.cos(a), y: s.y + s.r * Math.sin(a) }); }
    let out = raw;
    if (m.reverse) out = out.slice().reverse();
    for (const p of out) arr.push(p);
  } else if (s.type === 'rect') {
    const raw = [];
    const maxPerRow = Math.max(1, Math.round(s.w));
    const rows = Math.max(1, Math.ceil(N / maxPerRow));
    for (let r = 0; r < rows && raw.length < N; r++) {
      const y = s.y + (s.h * r) / rows;
      for (let c = 0; c < maxPerRow && raw.length < N; c++) {
        const x = s.x + (s.w * c) / maxPerRow;
        raw.push({ x, y });
      }
    }
    let out = raw;
    if (m.reverse) out = out.slice().reverse();
    for (const p of out) arr.push(p);
  } else if (s.type === 'freehand') {
    const pts = s.points;
    const raw = [];
    if (pts.length > 1) {
      const segs = Math.max(1, N - 1);
      const lens = [0];
      for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
      const total = lens[lens.length - 1] || 1;
      for (let i = 0; i <= segs; i++) {
        const target = (total * i) / segs;
        let acc = 0, seg = 0;
        while (seg < pts.length - 2 && acc + Math.hypot(pts[seg + 1].x - pts[seg].x, pts[seg + 1].y - pts[seg].y) < target) { acc += Math.hypot(pts[seg + 1].x - pts[seg].x, pts[seg + 1].y - pts[seg].y); seg++; }
        const segLen = Math.hypot(pts[seg + 1].x - pts[seg].x, pts[seg + 1].y - pts[seg].y) || 1;
        const t = (target - acc) / segLen;
        raw.push({ x: pts[seg].x + (pts[seg + 1].x - pts[seg].x) * t, y: pts[seg].y + (pts[seg + 1].y - pts[seg].y) * t });
      }
      let out = raw;
      if (m.reverse) out = out.slice().reverse();
      for (const p of out) arr.push(p);
    }
  }
  const start = { x: m.startX, y: m.startY };
  const end = { x: m.endX, y: m.endY };
  return arr.map((p, i) => ({ ...p, index: i, dmx: Math.min(255, Math.max(0, Math.round((s.dmx && s.dmx.brightness) ?? 255))) }));
}

function exportJSON() {
  const shapes = state.shapes.filter(s => s.mapping && s.mapping.enabled).map(s => {
    const base = (s.dmx && s.dmx.startAddress) ? s.dmx.startAddress : 1;
    const brightness = (s.dmx && s.dmx.brightness) ? s.dmx.brightness : 255;
    return {
      id: s.id,
      type: s.type,
      mapping: s.mapping,
      dmx: { startAddress: base, brightness },
      pixels: computePixels(s).map(p => ({
        index: p.index,
        x: p.x,
        y: p.y,
        dmxAddress: base + (p.index * 3) + 1,
        rgb: { r: p.dmx, g: p.dmx, b: p.dmx },
      })),
    };
  });
  const payload = { app: 'LED Pixel Mapper', version: '1.0.0', exportFormat: 'resolume', generatedAt: new Date().toISOString(), note: 'Resolume-ready DMX mapping export', shapes };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'led-pixel-mapper-resolume.json';
  a.click();
  URL.revokeObjectURL(a.href);
}

function exportResolumePreset() {
  const shapes = state.shapes.filter(s => s.mapping && s.mapping.enabled);
  let shortcuts = '';
  shapes.forEach((s, si) => {
    const base = (s.dmx && s.dmx.startAddress) || 1;
    const brightness = (s.dmx && s.dmx.brightness) || 255;
    computePixels(s).forEach(p => {
      const channel = base + (p.index * 3) + 1;
      shortcuts += `    <Shortcut name="Pixel ${si}_${p.index}" targetMode="ByPosition">\n      <Target path="/dmx/lumiverse/1/channel/${channel}" />\n      <DMX lumiverse="1" channel="${channel}" is16Bit="0" invert="0" />\n      <Range min="0.0" max="${(brightness / 255).toFixed(4)}" />\n    </Shortcut>\n`;
    });
  });
  const xml = `<?xml version="1.0" encoding="utf-8"?>\n<Preset name="LED Pixel Mapper" version="7.0">\n  <ShortcutList>\n${shortcuts}  </ShortcutList>\n</Preset>\n`;
  const blob = new Blob([xml], { type: 'application/xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'led-pixel-mapper-resolume.preset';
  a.click();
  URL.revokeObjectURL(a.href);
}

function renderAll() {
  const sel = getSelected();
  document.getElementById('shapeEditor').innerHTML = buildShapeEditor(sel);
  document.getElementById('mappingEditor').innerHTML = buildMappingEditor(sel);
  document.getElementById('dmxEditor').innerHTML = buildDmxEditor(sel);
}

function fieldNum(id, value, oninput, onchange) {
  return `<div class="field"><label>${id}</label><input type="number" id="f-${id}" value="${value}" step="any" oninput="${oninput}(${oninput ? '' : ''}, this)"></div>`;
}

function buildShapeEditor(sel) {
  if (!sel) return '<p class="muted">Selecteer een vorm om te bewerken.</p>';
  let html = `<h3>${sel.type}</h3>`;
  if (sel.type === 'rect') {
    html += numField('x', sel.x, v => setShape('x', v));
    html += numField('y', sel.y, v => setShape('y', v));
    html += numField('w', sel.w, v => setShape('w', Math.max(1, parseFloat(v) || 1)));
    html += numField('h', sel.h, v => setShape('h', Math.max(1, parseFloat(v) || 1)));
  } else if (sel.type === 'circle') {
    html += numField('x', sel.x, v => setShape('x', v));
    html += numField('y', sel.y, v => setShape('y', v));
    html += numField('r', sel.r, v => setShape('r', Math.max(0.1, parseFloat(v) || 0.1)));
  } else if (sel.type === 'line') {
    html += numField('x1', sel.x1, v => setShape('x1', v));
    html += numField('y1', sel.y1, v => setShape('y1', v));
    html += numField('x2', sel.x2, v => setShape('x2', v));
    html += numField('y2', sel.y2, v => setShape('y2', v));
  } else if (sel.type === 'freehand') {
    html += `<p class="muted">Vrij polygoon: ${sel.points.length} punten. Verplaats via selecteren en slepen.</p>`;
  }
  html += `<button type="button" id="delBtn" onclick="deleteShape('${sel.id}')">Verwijderen</button>`;
  return html;
}

function numField(id, value, oninput) {
  return `<div class="field"><label>${id}</label><input type="number" id="f-${id}" value="${value}" step="any" oninput="updateShapeField('${id}', this)"></div>`;
}

function setShape(key, value) {
  const sel = getSelected();
  if (!sel) return;
  sel[key] = isNaN(parseFloat(value)) ? 0 : parseFloat(value);
  draw();
}

function updateShapeField(key, el) {
  const v = parseFloat(el.value);
  const sel = getSelected();
  if (!sel) return;
  sel[key] = isNaN(v) ? 0 : v;
  draw();
}

function deleteShape(id) {
  state.shapes = state.shapes.filter(s => s.id !== id);
  if (state.selectedId === id) state.selectedId = null;
  draw();
  renderAll();
}

function buildMappingEditor(sel) {
  const m = sel ? sel.mapping : { enabled: false, count: 1, startX: 0, startY: 0, endX: 0, endY: 0, direction: 'forward', reverse: false, spacing: 0 };
  return `
    <div class="field"><label>Inschakelen</label><input type="checkbox" id="mapEnabled" ${m.enabled ? 'checked' : ''} onchange="updateMapping()"></div>
    <div class="field"><label>Aantal pixels</label><input type="number" id="mapCount" value="${m.count}" min="1" oninput="updateMapping()"></div>
    <div class="field-row">
      <div class="field"><label>Start X</label><input type="number" id="mapStartX" value="${m.startX}" step="any" oninput="updateMapping()"></div>
      <div class="field"><label>Start Y</label><input type="number" id="mapStartY" value="${m.startY}" step="any" oninput="updateMapping()"></div>
    </div>
    <div class="field-row">
      <div class="field"><label>Eind X</label><input type="number" id="mapEndX" value="${m.endX}" step="any" oninput="updateMapping()"></div>
      <div class="field"><label>Eind Y</label><input type="number" id="mapEndY" value="${m.endY}" step="any" oninput="updateMapping()"></div>
    </div>
    <div class="field"><label>Draairichting</label>
      <select id="mapDir" onchange="updateMapping()">
        <option value="forward" ${m.direction === 'forward' ? 'selected' : ''}>Forward</option>
        <option value="reverse" ${m.direction === 'reverse' ? 'selected' : ''}>Reverse</option>
      </select>
    </div>
    <div class="field"><label>Omgekeerde volgorde</label><input type="checkbox" id="mapRev" ${m.reverse ? 'checked' : ''} onchange="updateMapping()"></div>
    <div class="field"><label>Pixelafstand</label><input type="number" id="mapSpacing" value="${m.spacing}" min="0" step="any" oninput="updateMapping()"></div>
  `;
}

function buildDmxEditor(sel) {
  const d = sel ? sel.dmx : { startAddress: 1, brightness: 255 };
  return `
    <div class="field"><label>Start adres</label><input type="number" id="dmxAddr" value="${d.startAddress}" min="1" max="512" oninput="updateDmx()"></div>
    <div class="field"><label>Brightness</label><input type="number" id="dmxBri" value="${d.brightness}" min="0" max="255" oninput="updateDmx()"></div>
  `;
}

function updateMapping() {
  const sel = getSelected();
  if (!sel) return;
  const enabledEl = document.getElementById('mapEnabled');
  const countEl = document.getElementById('mapCount');
  const sxEl = document.getElementById('mapStartX');
  const syEl = document.getElementById('mapStartY');
  const exEl = document.getElementById('mapEndX');
  const eyEl = document.getElementById('mapEndY');
  const dirEl = document.getElementById('mapDir');
  const revEl = document.getElementById('mapRev');
  const spEl = document.getElementById('mapSpacing');
  sel.mapping = {
    enabled: enabledEl ? enabledEl.checked : sel.mapping.enabled,
    count: Math.max(1, parseFloat(countEl ? countEl.value : sel.mapping.count) || 1),
    startX: parseFloat(sxEl ? sxEl.value : sel.mapping.startX) || 0,
    startY: parseFloat(syEl ? syEl.value : sel.mapping.startY) || 0,
    endX: parseFloat(exEl ? exEl.value : sel.mapping.endX) || 0,
    endY: parseFloat(eyEl ? eyEl.value : sel.mapping.endY) || 0,
    direction: dirEl ? dirEl.value : sel.mapping.direction,
    reverse: revEl ? revEl.checked : !!sel.mapping.reverse,
    spacing: Math.max(0, parseFloat(spEl ? spEl.value : sel.mapping.spacing) || 0),
  };
  draw();
}

function updateDmx() {
  const sel = getSelected();
  if (!sel) return;
  sel.dmx = {
    startAddress: Math.max(1, parseInt(document.getElementById('dmxAddr')?.value) || 1),
    brightness: Math.min(255, Math.max(0, parseInt(document.getElementById('dmxBri')?.value) || 0)),
  };
  draw();
}

setup();
renderAll();
