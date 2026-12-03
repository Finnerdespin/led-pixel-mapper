'use strict';

const LOGICAL_W = 1000;
const LOGICAL_H = 600;

const state = {
  shapes: [],
  selectedId: null,
  tool: 'select',
  history: { undo: [], redo: [] },
  zoom: 1,
  pan: { x: 0, y: 0 },
};

let canvas = null;
let ctx = null;
let drawing = null;
let move = null;
let panState = null;
let lastSnapshot = null;

/* ================= helpers ================= */

function uid() { return Math.random().toString(36).slice(2, 10); }
function getSelected() { return state.shapes.find(s => s.id === state.selectedId) || null; }

function defaultMapping() {
  return { enabled: false, count: 1, startX: 0, startY: 0, endX: 0, endY: 0, startAngle: 0, direction: 'ccw', reverse: false, spacing: 0, layout: 'grid' };
}
function defaultDmx() { return { universe: 1, startAddress: 1, brightness: 255, rgbw: false, channelOrder: 'RGB' }; }
function defaultShape(type) {
  const m = defaultMapping();
  const d = defaultDmx();
  const s = { id: uid(), type, name: type, mapping: { ...m }, dmx: { ...d } };
  if (type === 'rect') { s.x = 100; s.y = 100; s.w = 200; s.h = 120; s.mapping.startX = s.x; s.mapping.startY = s.y; s.mapping.endX = s.x + s.w; s.mapping.endY = s.y + s.h; }
  if (type === 'circle') { s.x = 300; s.y = 150; s.r = 60; s.mapping.startX = s.x - s.r; s.mapping.startY = s.y; s.mapping.endX = s.x + s.r; s.mapping.endY = s.y; }
  if (type === 'line') { s.x1 = 100; s.y1 = 100; s.x2 = 400; s.y2 = 300; s.mapping.startX = s.x1; s.mapping.startY = s.y1; s.mapping.endX = s.x2; s.mapping.endY = s.y2; }
  if (type === 'freehand') { s.points = [{ x: 100, y: 100 }, { x: 200, y: 150 }]; s.mapping.startX = s.points[0].x; s.mapping.startY = s.points[0].y; s.mapping.endX = s.points[s.points.length - 1].x; s.mapping.endY = s.points[s.points.length - 1].y; }
  if (type === 'rect') { s.rotation = 0; }
  if (type === 'circle') { s.rotation = 0; }
  if (type === 'line') { s.rotation = 0; }
  if (type === 'freehand') { s.rotation = 0; }
  return s;
}

function logicalPos(e) {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const baseScale = Math.min(r.width / LOGICAL_W, r.height / LOGICAL_H);
  const offX = (r.width - LOGICAL_W * baseScale) / 2;
  const offY = (r.height - LOGICAL_H * baseScale) / 2;
  const zoom = state.zoom;
  const x = ((e.clientX - r.left) - (offX * zoom + state.pan.x)) / (baseScale * zoom);
  const y = ((e.clientY - r.top) - (offY * zoom + state.pan.y)) / (baseScale * zoom);
  return { x: Math.max(0, Math.min(LOGICAL_W, x)), y: Math.max(0, Math.min(LOGICAL_H, y)) };
}

/* ================= setup / draw ================= */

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
  document.getElementById('clearBtn').addEventListener('click', () => { state.shapes = []; state.selectedId = null; pushHistory(); draw(); renderAll(); });
  document.getElementById('undoBtn').addEventListener('click', undo);
  document.getElementById('redoBtn').addEventListener('click', redo);
  document.getElementById('saveBtn').addEventListener('click', saveShapes);
  document.getElementById('openBtn').addEventListener('click', openShapes);
  document.getElementById('dupBtn').addEventListener('click', duplicateSelected);
  document.getElementById('zoomInBtn').addEventListener('click', () => { state.zoom = Math.min(10, state.zoom * 1.25); draw(); });
  document.getElementById('zoomOutBtn').addEventListener('click', () => { state.zoom = Math.max(0.1, state.zoom / 1.25); draw(); });
  document.getElementById('zoomResetBtn').addEventListener('click', () => { state.zoom = 1; state.pan = { x: 0, y: 0 }; draw(); });
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo(); }
  });
  document.querySelectorAll('.tool').forEach(btn => {
    btn.addEventListener('click', () => {
      state.tool = btn.dataset.tool;
      document.querySelectorAll('.tool').forEach(b => b.classList.toggle('active', b.dataset.tool === state.tool));
      canvas.style.cursor = state.tool === 'select' ? 'default' : state.tool === 'hand' ? 'grab' : 'crosshair';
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
  const baseScale = Math.min(r.width / LOGICAL_W, r.height / LOGICAL_H);
  const offX = (r.width - LOGICAL_W * baseScale) / 2;
  const offY = (r.height - LOGICAL_H * baseScale) / 2;
  const zoom = state.zoom;
  ctx.setTransform(dpr * baseScale * zoom, 0, 0, dpr * baseScale * zoom, dpr * (offX * zoom + state.pan.x), dpr * (offY * zoom + state.pan.y));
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
  if (sel) { drawSelection(sel); if (sel.mapping && sel.mapping.enabled) drawPixelMarker(sel); }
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
  else if (s.type === 'freehand') { ctx.beginPath(); s.points.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); }); ctx.stroke(); }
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

function drawPixelMarker(s) {
  const pixels = computePixels(s);
  if (!pixels || pixels.length === 0) return;
  const p = pixels[0];
  ctx.save();
  ctx.fillStyle = '#facc15';
  ctx.strokeStyle = '#0b1020';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#0b1020';
  ctx.font = '12px system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('1', p.x, p.y + 0.5);
  ctx.restore();
}

/* ================= input ================= */

function onPointerDown(e) {
  e.preventDefault();
  const p = logicalPos(e);
  if (state.tool === 'hand') {
    panState = { startX: p.x, startY: p.y, panX: state.pan.x, panY: state.pan.y };
    return;
  }
  if (state.tool === 'select') {
    const s = hitTest(p.x, p.y, null);
    if (s) { state.selectedId = s.id; move = { id: s.id, orig: cloneShape(s), startX: p.x, startY: p.y }; }
    else { state.selectedId = null; }
    draw(); renderAll();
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
    } else { drawing.current = { ...p }; }
    draw();
  }
  if (panState) {
    state.pan.x = panState.panX + (p.x - panState.startX);
    state.pan.y = panState.panY + (p.y - panState.startY);
    draw();
    return;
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
      draw(); renderAll();
    }
  }
}

function onPointerUp(e) {
  if (drawing) {
    const d = drawing;
    const p = logicalPos(e);
    if (d.tool === 'rect') {
      const x = Math.min(d.start.x, p.x), y = Math.min(d.start.y, p.y);
      const s = newShape('rect');
      s.x = x; s.y = y; s.w = Math.max(1, Math.abs(p.x - d.start.x)); s.h = Math.max(1, Math.abs(p.y - d.start.y));
    } else if (d.tool === 'circle') {
      const s = newShape('circle');
      s.x = d.start.x; s.y = d.start.y; s.r = Math.max(1, Math.hypot(p.x - d.start.x, p.y - d.start.y));
    } else if (d.tool === 'line') {
      const s = newShape('line');
      s.x1 = d.start.x; s.y1 = d.start.y; s.x2 = p.x; s.y2 = p.y;
    } else if (d.tool === 'freehand') {
      const pts = d.points.filter((pt, i, arr) => i === 0 || Math.hypot(pt.x - arr[i - 1].x, pt.y - arr[i - 1].y) > 4);
      const s = newShape('freehand');
      s.points = pts.length > 1 ? pts : [{ x: d.start.x, y: d.start.y }, { ...p }];
    }
    state.shapes.push(s);
    state.selectedId = s.id;
    commitHistory();
    drawing = null;
    draw();
  }
  if (panState) { panState = null; }
  move = null;
}

/* ================= hit testing ================= */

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

/* ================= history / workflow ================= */

function snapshotShapes() { return JSON.parse(JSON.stringify(state.shapes)); }
function commitHistory() { const snap = snapshotShapes(); state.history.undo.push(lastSnapshot || { shapes: [] }); if (state.history.undo.length > 50) state.history.undo.shift(); state.history.redo = []; lastSnapshot = snap; }
function undo() { const prev = state.history.undo.pop(); if (!prev) return; state.history.redo.push(lastSnapshot || { shapes: [] }); lastSnapshot = prev; state.shapes = prev.shapes || []; state.selectedId = null; draw(); renderAll(); }
function redo() { const next = state.history.redo.pop(); if (!next) return; state.history.undo.push(lastSnapshot || { shapes: [] }); lastSnapshot = next; state.shapes = next.shapes || []; state.selectedId = null; draw(); renderAll(); }
function duplicateSelected() { const sel = getSelected(); if (!sel) return; const copy = cloneShape(sel); copy.id = uid(); copy.name = sel.name + ' kopie'; const idx = state.shapes.findIndex(s => s.id === sel.id); state.shapes.splice(idx + 1, 0, copy); state.selectedId = copy.id; commitHistory(); draw(); renderAll(); }
function renameSelected(name) { const sel = getSelected(); if (!sel) return; sel.name = name; commitHistory(); draw(); renderAll(); }
function saveShapes() { try { localStorage.setItem('led-pixel-mapper', JSON.stringify(state.shapes)); } catch (e) { } }
function openShapes() { try { const raw = localStorage.getItem('led-pixel-mapper'); if (!raw) return; const parsed = JSON.parse(raw); if (!Array.isArray(parsed)) return; state.shapes = parsed; state.selectedId = null; commitHistory(); draw(); renderAll(); } catch (e) { } }

/* ================= pixel geometry (module) ================= */

function rectPerimeterPoint(s, d) {
  const w = Math.max(0, s.w), h = Math.max(0, s.h);
  const per = 2 * (w + h);
  const dd = ((d % per) + per) % per;
  const hw = w / 2, hh = h / 2;
  const corners = [ { x: s.x + hw - hw, y: s.y + hh - hh, a: 0 }, { x: s.x + hw + hw, y: s.y + hh - hh, a: 90 }, { x: s.x + hw + hw, y: s.y + hh + hh, a: 180 }, { x: s.x + hw - hw, y: s.y + hh + hh, a: 270 } ];
  let acc = 0;
  for (let i = 0; i < 4; i++) {
    const c = corners[i], c2 = corners[(i + 1) % 4];
    const dx = c2.x - c.x, dy = c2.y - c.y;
    const len = Math.hypot(dx, dy);
    if (dd <= acc + len || i === 3) {
      const t = len === 0 ? 0 : Math.min(1, (dd - acc) / len);
      return { x: c.x + dx * t, y: c.y + dy * t };
    }
    acc += len;
  }
  return { x: s.x, y: s.y };
}

function computePixels(s) {
  const m = s.mapping || defaultMapping();
  const N = Math.max(1, Math.round(m.count) || 1);
  const spacing = Math.max(0, m.spacing) || 0;
  const arr = [];
  const pushList = (list) => { let out = list.slice(); if (m.reverse) out = out.slice().reverse(); for (const p of out) arr.push({ x: p.x, y: p.y }); };
  if (s.type === 'line') {
    const x1 = s.x1, y1 = s.y1, x2 = s.x2, y2 = s.y2;
    const L = Math.hypot(x2 - x1, y2 - y1) || 1e-6;
    const segs = spacing > 0 ? Math.max(1, Math.round(L / spacing)) : Math.max(1, N - 1);
    const raw = [];
    for (let i = 0; i <= segs; i++) { const t = segs === 0 ? 0 : i / segs; raw.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t }); }
    pushList(raw);
  } else if (s.type === 'circle') {
    const startRad = (m.startAngle * Math.PI) / 180;
    const sweep = m.direction === 'cw' ? -Math.PI * 2 : Math.PI * 2;
    const raw = [];
    for (let i = 0; i < N; i++) { const t = N > 1 ? i / (N - 1) : 0; const a = startRad + t * sweep; raw.push({ x: s.x + s.r * Math.cos(a), y: s.y + s.r * Math.sin(a) }); }
    pushList(raw);
  } else if (s.type === 'rect') {
    const raw = [];
    if (m.layout === 'perimeter') {
      const per = 2 * (Math.max(0, s.w) + Math.max(0, s.h)) || 0.0001;
      const segs = spacing > 0 ? Math.max(1, Math.round(per / spacing)) : Math.max(1, N - 1);
      for (let i = 0; i <= segs; i++) { const t = segs === 0 ? 0 : i / segs; raw.push(rectPerimeterPoint(s, t * per)); }
    } else {
      const maxPerRow = Math.max(1, Math.round(s.w));
      const rows = Math.max(1, Math.ceil(N / maxPerRow));
      for (let r = 0; r < rows && arr.length < N; r++) {
        const y = s.y + (s.h * r) / rows;
        for (let c = 0; c < maxPerRow && arr.length < N; c++) { const x = s.x + (s.w * c) / maxPerRow; raw.push({ x, y }); }
      }
    }
    pushList(raw);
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
    }
    pushList(raw);
  }
  // rotation around shape center
  const rad = ((s.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const cx = s.type === 'rect' ? s.x + s.w / 2 : s.type === 'circle' ? s.x : s.type === 'line' ? (s.x1 + s.x2) / 2 : (s.points[0].x + (s.points[s.points.length - 1].x || s.points[0].x)) / 2;
  const cy = s.type === 'rect' ? s.y + s.h / 2 : s.type === 'circle' ? s.y : s.type === 'line' ? (s.y1 + s.y2) / 2 : (s.points[0].y + (s.points[s.points.length - 1].y || s.points[0].y)) / 2;
  const rotated = arr.map(p => ({ x: cx + (p.x - cx) * cos - (p.y - cy) * sin, y: cy + (p.x - cx) * sin + (p.y - cy) * cos }));
  const ch = shapeChannels(s);
  const base = ((s.dmx && s.dmx.universe ? s.dmx.universe : 1) - 1) * 512 + ((s.dmx && s.dmx.startAddress ? s.dmx.startAddress : 1) - 1);
  const v = Math.min(255, Math.max(0, Math.round((s.dmx && s.dmx.brightness) || 255)));
  return rotated.map((p, i) => ({ ...p, index: i, dmxAddress: base + i * ch + 1, rgb: { r: v, g: v, b: v } }));
}

function shapeChannels(s) { return (s.dmx && s.dmx.rgbw) ? 4 : 3; }

function autoPatch(shapes) {
  let addr = 1;
  const overlaps = [];
  for (const s of shapes) {
    if (s.mapping && s.mapping.enabled) {
      s.dmx.startAddress = addr;
      addr += Math.max(1, Math.round(s.mapping.count) || 1) * shapeChannels(s);
    }
  }
  for (let i = 0; i < shapes.length; i++) {
    const a = shapes[i];
    if (!(a.mapping && a.mapping.enabled)) continue;
    const aEnd = ((a.dmx.universe - 1) * 512 + (a.dmx.startAddress - 1)) + Math.max(1, Math.round(a.mapping.count) || 1) * shapeChannels(a);
    for (let j = i + 1; j < shapes.length; j++) {
      const b = shapes[j];
      if (!(b.mapping && b.mapping.enabled)) continue;
      const bEnd = ((b.dmx.universe - 1) * 512 + (b.dmx.startAddress - 1)) + Math.max(1, Math.round(b.mapping.count) || 1) * shapeChannels(b);
      if (aEnd > ((b.dmx.universe - 1) * 512 + (b.dmx.startAddress - 1))) overlaps.push({ a: a.id, b: b.id });
    }
  }
  return overlaps;
}

/* ================= exports ================= */

function exportJSON() {
  const shapes = state.shapes.filter(s => s.mapping && s.mapping.enabled).map(s => {
    const base = ((s.dmx && s.dmx.universe ? s.dmx.universe : 1) - 1) * 512 + ((s.dmx && s.dmx.startAddress ? s.dmx.startAddress : 1) - 1);
    const brightness = (s.dmx && s.dmx.brightness) ? s.dmx.brightness : 255;
    return { id: s.id, type: s.type, name: s.name, mapping: s.mapping, dmx: s.dmx, pixels: computePixels(s).map(p => ({ index: p.index, x: p.x, y: p.y, dmxAddress: p.dmxAddress, rgb: p.rgb })) };
  });
  const payload = { app: 'LED Pixel Mapper', version: '2.0.0', exportFormat: 'resolume', generatedAt: new Date().toISOString(), note: 'Resolume-ready DMX mapping export', shapes };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'led-pixel-mapper-resolume.json';
  a.click();
  URL.revokeObjectURL(a.href);
}

function exportResolumePreset() {
  const shapes = state.shapes.filter(s => s.mapping && s.mapping.enabled);
  const screens = shapes.map((s, i) => {
    const brightness = (s.dmx && s.dmx.brightness) || 255;
    const rgbw = s.dmx && s.dmx.rgbw;
    const lines = [];
    lines.push('      <ParamRange name="Opacity" T="DOUBLE" default="1" value="' + (brightness / 255) + '">');
    lines.push('        <PhaseSourceStatic name="PhaseSourceStatic"/>');
    lines.push('        <BehaviourDouble name="BehaviourDouble"/>');
    lines.push('        <ValueRange name="defaultRange" min="0" max="1"/>');
    lines.push('        <ValueRange name="minMax" min="0" max="1"/>');
    lines.push('        <ValueRange name="startStop" min="0" max="1"/>');
    lines.push('      </ParamRange>');
    lines.push('      <ParamRange name="Brightness" T="DOUBLE" default="0" value="' + (brightness / 255 - 1) + '">');
    lines.push('        <PhaseSourceStatic name="PhaseSourceStatic"/>');
    lines.push('        <BehaviourDouble name="BehaviourDouble"/>');
    lines.push('        <ValueRange name="defaultRange" min="-1" max="1"/>');
    lines.push('        <ValueRange name="minMax" min="-1" max="1"/>');
    lines.push('        <ValueRange name="startStop" min="-1" max="1"/>');
    lines.push('      </ParamRange>');
    lines.push('      <ParamRange name="Red" T="DOUBLE" default="0" value="' + (brightness / 255) + '">');
    lines.push('        <PhaseSourceStatic name="PhaseSourceStatic"/>');
    lines.push('        <BehaviourDouble name="BehaviourDouble"/>');
    lines.push('        <ValueRange name="defaultRange" min="-1" max="1"/>');
    lines.push('        <ValueRange name="minMax" min="-1" max="1"/>');
    lines.push('        <ValueRange name="startStop" min="-1" max="1"/>');
    lines.push('      </ParamRange>');
    lines.push('      <ParamRange name="Green" T="DOUBLE" default="0" value="' + (brightness / 255) + '">');
    lines.push('        <PhaseSourceStatic name="PhaseSourceStatic"/>');
    lines.push('        <BehaviourDouble name="BehaviourDouble"/>');
    lines.push('        <ValueRange name="defaultRange" min="-1" max="1"/>');
    lines.push('        <ValueRange name="minMax" min="-1" max="1"/>');
    lines.push('        <ValueRange name="startStop" min="-1" max="1"/>');
    lines.push('      </ParamRange>');
    lines.push('      <ParamRange name="Blue" T="DOUBLE" default="0" value="' + (brightness / 255) + '">');
    lines.push('        <PhaseSourceStatic name="PhaseSourceStatic"/>');
    lines.push('        <BehaviourDouble name="BehaviourDouble"/>');
    lines.push('        <ValueRange name="defaultRange" min="-1" max="1"/>');
    lines.push('        <ValueRange name="minMax" min="-1" max="1"/>');
    lines.push('        <ValueRange name="startStop" min="-1" max="1"/>');
    lines.push('      </ParamRange>');
    const screenXml = [
      '    <Screen name="Screen ' + (i + 1) + '" uniqueId="' + (1793979283236 + i) + '">',
      '      <Params name="Params">',
      '        <Param name="Name" T="STRING" default="" value="Screen ' + (i + 1) + '"/>',
      '        <Param name="Enabled" T="BOOL" default="1" value="1"/>',
      '        <Param name="Hidden" T="BOOL" default="0" value="0"/>',
      '      </Params>',
      '      <Params name="Output">',
      lines.join('\n'),
      '      </Params>',
      '    </Screen>',
    ].join('\n');
    return screenXml;
  });
  const xml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<XmlState name="Led Pixel Mapper">',
    '  <versionInfo name="Resolume Arena" majorVersion="7" minorVersion="28" microVersion="1" revision="26535"/>',
    '  <ScreenSetup name="ScreenSetup">',
    '    <Params name="ScreenSetupParams"/>',
    '    <CurrentCompositionTextureSize width="1920" height="1080"/>',
    '    <screens>',
    screens.join('\n'),
    '    </screens>',
    '  </ScreenSetup>',
    '</XmlState>',
  ].join('\n');
  const blob = new Blob([xml], { type: 'application/xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'led-pixel-mapper-resolume.preset';
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ================= inspectors ================= */

function buildShapeEditor(sel) {
  if (!sel) return '<p class="muted">Selecteer een vorm om te bewerken.</p>';
  let html = `<h3>${sel.name}</h3>`;
  html += '<div class="field"><label>Type</label><input type="text" value="' + sel.type + '" disabled /></div>';
  if (sel.type === 'rect') {
    html += numField('x', sel.x, 'setShape');
    html += numField('y', sel.y, 'setShape');
    html += numField('w', sel.w, 'setShape');
    html += numField('h', sel.h, 'setShape');
  } else if (sel.type === 'circle') {
    html += numField('x', sel.x, 'setShape');
    html += numField('y', sel.y, 'setShape');
    html += numField('r', sel.r, 'setShape');
  } else if (sel.type === 'line') {
    html += numField('x1', sel.x1, 'setShape');
    html += numField('y1', sel.y1, 'setShape');
    html += numField('x2', sel.x2, 'setShape');
    html += numField('y2', sel.y2, 'setShape');
  } else if (sel.type === 'freehand') {
    html += '<div class="field"><label>Punten</label><div id="freehandPoints"></div></div>';
    html += '<button type="button" id="addPointBtn">Punt toevoegen</button>';
    html += '<button type="button" id="delBtn" onclick="deleteShape(\'' + sel.id + '\')">Verwijderen</button>';
    html += '    <div class="field"><label>Rotatie</label><input type="number" id="shapeRot" value="' + (sel.rotation || 0) + '" step="any" oninput="updateShapeField(\'rotation\', this)"></div>';
  } else {
    html += '<div class="field"><label>Rotatie</label><input type="number" id="shapeRot" value="' + (sel.rotation || 0) + '" step="any" oninput="updateShapeField(\'rotation\', this)"></div>';
  }
  return html;
}

function numField(id, value, setter) {
  return `<div class="field"><label>${id}</label><input type="number" id="f-${id}" value="${value}" step="any" oninput="updateShapeField('${id}', this)"></div>`;
}

function buildMappingEditor(sel) {
  const m = sel && sel.mapping ? sel.mapping : defaultMapping();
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
    <div class="field-row">
      <div class="field"><label>Start hoek</label><input type="number" id="mapStartAngle" value="${m.startAngle}" step="any" oninput="updateMapping()"></div>
      <div class="field"><label>Richting</label><select id="mapDir" onchange="updateMapping()"><option value="ccw" ${m.direction === 'ccw' ? 'selected' : ''}>CounterClockwise</option><option value="cw" ${m.direction === 'cw' ? 'selected' : ''}>Clockwise</option></select></div>
    </div>
    <div class="field"><label>Omgekeerde volgorde</label><input type="checkbox" id="mapRev" ${m.reverse ? 'checked' : ''} onchange="updateMapping()"></div>
    <div class="field"><label>Pixelafstand</label><input type="number" id="mapSpacing" value="${m.spacing}" min="0" step="any" oninput="updateMapping()"></div>
    <div class="field"><label>Rect layout</label><select id="mapLayout" onchange="updateMapping()"><option value="grid" ${m.layout === 'grid' ? 'selected' : ''}>Grid</option><option value="perimeter" ${m.layout === 'perimeter' ? 'selected' : ''}>Perimeter</option></select></div>
  `;
}

function buildDmxEditor(sel) {
  const d = (sel && sel.dmx) || defaultDmx();
  return `
    <div class="field"><label>Universe</label><input type="number" id="dmxUniverse" value="${d.universe}" min="1" max="4" oninput="updateDmx()"></div>
    <div class="field"><label>Start adres</label><input type="number" id="dmxAddr" value="${d.startAddress}" min="1" max="512" oninput="updateDmx()"></div>
    <div class="field"><label>Brightness</label><input type="number" id="dmxBri" value="${d.brightness}" min="0" max="255" oninput="updateDmx()"></div>
    <div class="field"><label>RGB / RGBW</label><input type="checkbox" id="dmxRgbw" ${d.rgbw ? 'checked' : ''} onchange="updateDmx()"></div>
    <div class="field"><label>Kanaalvolgorde</label><select id="dmxOrder" onchange="updateDmx()"><option value="RGB" ${d.channelOrder === 'RGB' ? 'selected' : ''}>RGB</option><option value="RBG" ${d.channelOrder === 'RBG' ? 'selected' : ''}>RBG</option><option value="GRB" ${d.channelOrder === 'GRB' ? 'selected' : ''}>GRB</option><option value="GBR" ${d.channelOrder === 'GBR' ? 'selected' : ''}>GBR</option><option value="BRG" ${d.channelOrder === 'BRG' ? 'selected' : ''}>BRG</option><option value="BGR" ${d.channelOrder === 'BGR' ? 'selected' : ''}>BGR</option></select></div>
    <button type="button" id="autoPatchBtn" onclick="autoPatchShapes()">Auto patch</button>
    <div id="overlapInfo"></div>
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
  const saEl = document.getElementById('mapStartAngle');
  const dirEl = document.getElementById('mapDir');
  const revEl = document.getElementById('mapRev');
  const spEl = document.getElementById('mapSpacing');
  const layEl = document.getElementById('mapLayout');
  sel.mapping = {
    enabled: enabledEl ? enabledEl.checked : sel.mapping.enabled,
    count: Math.max(1, parseFloat(countEl ? countEl.value : sel.mapping.count) || 1),
    startX: parseFloat(sxEl ? sxEl.value : sel.mapping.startX) || 0,
    startY: parseFloat(syEl ? syEl.value : sel.mapping.startY) || 0,
    endX: parseFloat(exEl ? exEl.value : sel.mapping.endX) || 0,
    endY: parseFloat(eyEl ? eyEl.value : sel.mapping.endY) || 0,
    startAngle: parseFloat(saEl ? saEl.value : sel.mapping.startAngle) || 0,
    direction: dirEl ? dirEl.value : sel.mapping.direction,
    reverse: revEl ? revEl.checked : !!sel.mapping.reverse,
    spacing: Math.max(0, parseFloat(spEl ? spEl.value : sel.mapping.spacing) || 0),
    layout: layEl ? layEl.value : sel.mapping.layout,
  };
  commitHistory();
  draw();
}

function updateDmx() {
  const sel = getSelected();
  if (!sel) return;
  sel.dmx = {
    universe: Math.max(1, parseInt(document.getElementById('dmxUniverse')?.value) || 1),
    startAddress: Math.max(1, parseInt(document.getElementById('dmxAddr')?.value) || 1),
    brightness: Math.min(255, Math.max(0, parseInt(document.getElementById('dmxBri')?.value) || 0)),
    rgbw: document.getElementById('dmxRgbw') ? document.getElementById('dmxRgbw').checked : !!sel.dmx.rgbw,
    channelOrder: document.getElementById('dmxOrder') ? document.getElementById('dmxOrder').value : sel.dmx.channelOrder,
  };
  commitHistory();
  draw();
}

function autoPatchShapes() {
  const overlaps = autoPatch(state.shapes);
  const info = document.getElementById('overlapInfo');
  if (overlaps.length > 0) info.textContent = 'Overlap gedetecteerd: ' + overlaps.map(o => o.a + ' <-> ' + o.b).join(', ');
  else info.textContent = 'Geen overlap. Automatische patching toegepast.';
  draw();
}

function updateShapeField(key, el) {
  const sel = getSelected();
  if (!sel) return;
  const v = parseFloat(el.value);
  sel[key] = isNaN(v) ? 0 : v;
  if (key === 'rotation') { commitHistory(); }
  draw();
}

function setShape(key, value) { const sel = getSelected(); if (!sel) return; sel[key] = isNaN(parseFloat(value)) ? 0 : parseFloat(value); commitHistory(); draw(); }

function deleteShape(id) { state.shapes = state.shapes.filter(s => s.id !== id); if (state.selectedId === id) state.selectedId = null; commitHistory(); draw(); renderAll(); }
function addFreehandPoint() { const sel = getSelected(); if (!sel || sel.type !== 'freehand') return; if (sel.points.length < 2) { sel.points.push({ x: sel.points[0].x + 20, y: sel.points[0].y + 20 }); } else { const a = sel.points[sel.points.length - 2], b = sel.points[sel.points.length - 1]; sel.points.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); } commitHistory(); draw(); renderAll(); }
function removeFreehandPoint(index) { const sel = getSelected(); if (!sel || sel.type !== 'freehand') return; sel.points.splice(index, 1); commitHistory(); draw(); renderAll(); }

/* ================= render ================= */

function renderAll() {
  const sel = getSelected();
  document.getElementById('shapeEditor').innerHTML = buildShapeEditor(sel);
  document.getElementById('mappingEditor').innerHTML = buildMappingEditor(sel);
  document.getElementById('dmxEditor').innerHTML = buildDmxEditor(sel);
  const fp = document.getElementById('freehandPoints');
  if (fp) { fp.innerHTML = ''; if (sel && sel.type === 'freehand') { sel.points.forEach((p, i) => { const d = document.createElement('div'); d.className = 'field'; d.innerHTML = '<label>Punt ' + (i + 1) + '</label><span>' + p.x.toFixed(0) + ',' + p.y.toFixed(0) + '</span><button type="button" onclick="removeFreehandPoint(' + i + ')">x</button>'; fp.appendChild(d); }); }
  const addBtn = document.getElementById('addPointBtn');
  if (addBtn) addBtn.onclick = () => addFreehandPoint();
}
}

/* ================= main ================= */

setup();
renderAll();
