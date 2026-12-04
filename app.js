'use strict';

const LOGICAL_W = 1000;
const LOGICAL_H = 600;
const STORAGE_KEY = 'led-pixel-mapper-v2';

const state = {
  shapes: [],
  selectedId: null,
  tool: 'select',
  history: { undo: [], redo: [] },
  zoom: 1,
  pan: { x: 0, y: 0 },
  showLabels: true,
  showDmx: true,
};

let canvas, ctx, drawing = null, move = null, panDrag = null;

/* ================= helpers ================= */

function uid() { return 's_' + Math.random().toString(36).slice(2, 10); }
function getSelected() { return state.shapes.find(s => s.id === state.selectedId) || null; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function cloneShape(s) { return JSON.parse(JSON.stringify(s)); }

function defaultMapping() {
  return { enabled: true, count: 30, startAngle: 0, direction: 'cw', reverse: false, spacing: 0, layout: 'perimeter' };
}
function defaultDmx() {
  return { universe: 1, startAddress: 1, brightness: 255, rgbw: false, channelOrder: 'RGB' };
}
function shapeLabel(type) {
  return ({ rect: 'Rechthoek', circle: 'Cirkel', line: 'Lijn', freehand: 'Vrij' })[type] || type;
}
function nextName(type) {
  const base = shapeLabel(type);
  let n = 1;
  while (state.shapes.some(s => s.name === base + ' ' + n)) n++;
  return base + ' ' + n;
}

function normalizeShape(s) {
  if (!s.mapping) s.mapping = defaultMapping();
  if (!s.dmx) s.dmx = defaultDmx();
  if (s.rotation == null) s.rotation = 0;
  s.mapping.count = Math.max(1, Math.round(Number(s.mapping.count) || 1));
  s.mapping.startAngle = Number(s.mapping.startAngle) || 0;
  s.mapping.direction = s.mapping.direction === 'ccw' ? 'ccw' : 'cw';
  s.mapping.reverse = !!s.mapping.reverse;
  s.mapping.spacing = Math.max(0, Number(s.mapping.spacing) || 0);
  s.mapping.layout = s.mapping.layout === 'grid' ? 'grid' : 'perimeter';
  s.dmx.universe = clamp(Math.round(Number(s.dmx.universe) || 1), 1, 999);
  s.dmx.startAddress = clamp(Math.round(Number(s.dmx.startAddress) || 1), 1, 512);
  s.dmx.brightness = clamp(Math.round(Number(s.dmx.brightness) ?? 255), 0, 255);
  s.dmx.rgbw = !!s.dmx.rgbw;
  s.dmx.channelOrder = (s.dmx.channelOrder || 'RGB').toUpperCase();
  if (s.type === 'rect') { s.x = Number(s.x)||0; s.y = Number(s.y)||0; s.w = Math.max(1, Number(s.w)||1); s.h = Math.max(1, Number(s.h)||1); }
  if (s.type === 'circle') { s.x = Number(s.x)||0; s.y = Number(s.y)||0; s.r = Math.max(1, Number(s.r)||1); }
  if (s.type === 'line') { s.x1=Number(s.x1)||0; s.y1=Number(s.y1)||0; s.x2=Number(s.x2)||0; s.y2=Number(s.y2)||0; }
  if (s.type === 'freehand') { if (!Array.isArray(s.points) || s.points.length < 2) s.points = [{x:100,y:100},{x:200,y:150}]; s.points = s.points.map(p=>({x:Number(p.x)||0,y:Number(p.y)||0})); }
  return s;
}

function newShape(type) {
  const s = { id: uid(), type, name: nextName(type), rotation: 0, mapping: defaultMapping(), dmx: defaultDmx() };
  if (type === 'rect') { s.x = 100; s.y = 100; s.w = 220; s.h = 140; }
  if (type === 'circle') { s.x = 300; s.y = 200; s.r = 90; }
  if (type === 'line') { s.x1 = 100; s.y1 = 100; s.x2 = 420; s.y2 = 300; }
  if (type === 'freehand') { s.points = [{ x: 100, y: 100 }, { x: 260, y: 160 }, { x: 360, y: 120 }]; }
  return normalizeShape(s);
}

/* ================= history ================= */

function snapshot() { return JSON.stringify({ shapes: state.shapes, selectedId: state.selectedId }); }
function restore(snap) {
  try {
    const data = JSON.parse(snap);
    state.shapes = (data.shapes || []).map(normalizeShape);
    state.selectedId = data.selectedId && state.shapes.some(s => s.id === data.selectedId) ? data.selectedId : null;
  } catch (e) { /* ignore */ }
  draw(); renderAll();
}
function pushHistory() {
  // Save current state as a checkpoint (post-mutation). Undo returns to previous checkpoint.
  const snap = snapshot();
  const last = state.history.undo[state.history.undo.length - 1];
  if (last === snap) return;
  state.history.undo.push(snap);
  if (state.history.undo.length > 120) state.history.undo.shift();
  state.history.redo = [];
}
function undo() {
  if (state.history.undo.length <= 1) { flashStatus('Niets om ongedaan te maken.'); return; }
  const cur = state.history.undo.pop();
  state.history.redo.push(cur);
  restore(state.history.undo[state.history.undo.length - 1]);
  flashStatus('Ongedaan gemaakt.');
}
function redo() {
  if (state.history.redo.length === 0) { flashStatus('Niets om opnieuw te doen.'); return; }
  const next = state.history.redo.pop();
  state.history.undo.push(next);
  restore(next);
  flashStatus('Opnieuw uitgevoerd.');
}

/* ================= geometry ================= */

function shapeCenter(s) {
  if (s.type === 'rect') return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
  if (s.type === 'circle') return { x: s.x, y: s.y };
  if (s.type === 'line') return { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
  const xs = s.points.map(p=>p.x), ys = s.points.map(p=>p.y);
  return { x: (Math.min(...xs)+Math.max(...xs))/2, y: (Math.min(...ys)+Math.max(...ys))/2 };
}
function rotatePoint(p, cx, cy, deg) {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const dx = p.x - cx, dy = p.y - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}
function rotatePoints(points, s) {
  const deg = Number(s.rotation) || 0;
  if (!deg) return points.map(p => ({x:p.x,y:p.y}));
  const c = shapeCenter(s);
  return points.map(p => rotatePoint(p, c.x, c.y, deg));
}

function distToSeg(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((x - x1) * dx + (y - y1) * dy) / lenSq;
  t = clamp(t, 0, 1);
  return Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t));
}
function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function shapeOutline(s) {
  if (s.type === 'rect') {
    const pts = [{x:s.x,y:s.y},{x:s.x+s.w,y:s.y},{x:s.x+s.w,y:s.y+s.h},{x:s.x,y:s.y+s.h}];
    return rotatePoints(pts, s);
  }
  if (s.type === 'circle') {
    const pts = [];
    const n = 72;
    for (let i=0;i<n;i++){ const a = (i/n)*Math.PI*2; pts.push({x:s.x+Math.cos(a)*s.r, y:s.y+Math.sin(a)*s.r}); }
    return pts; // rotation irrelevant
  }
  if (s.type === 'line') return rotatePoints([{x:s.x1,y:s.y1},{x:s.x2,y:s.y2}], s);
  if (s.type === 'freehand') return rotatePoints(s.points, s);
  return [];
}

function hitShape(s, x, y) {
  if (s.type === 'rect') {
    const pts = shapeOutline(s);
    return pointInPoly(x,y,pts);
  }
  if (s.type === 'circle') return Math.hypot(x - s.x, y - s.y) <= Math.max(1, s.r);
  if (s.type === 'line') {
    const p = shapeOutline(s);
    return distToSeg(x,y,p[0].x,p[0].y,p[1].x,p[1].y) <= 8;
  }
  if (s.type === 'freehand') {
    const pts = shapeOutline(s);
    for (let i=0;i<pts.length-1;i++) if (distToSeg(x,y,pts[i].x,pts[i].y,pts[i+1].x,pts[i+1].y) <= 8) return true;
    if (pts.length>=3 && pointInPoly(x,y,pts)) return true;
    return false;
  }
  return false;
}
function hitTest(x,y) {
  for (let i=state.shapes.length-1;i>=0;i--) if (hitShape(state.shapes[i],x,y)) return state.shapes[i];
  return null;
}

/* ================= pixel mapping (independent) ================= */

function sampleLine(a,b,n) {
  const out=[]; for(let i=0;i<n;i++){ const t=n===1?0:i/(n-1); out.push({x:a.x+(b.x-a.x)*t, y:a.y+(b.y-a.y)*t}); } return out;
}
function samplePolyline(points, n) {
  if (points.length === 0) return [];
  if (points.length === 1) return Array.from({length:n}, ()=>({x:points[0].x,y:points[0].y}));
  const segLens=[]; let total=0;
  for(let i=1;i<points.length;i++){ const L=Math.hypot(points[i].x-points[i-1].x, points[i].y-points[i-1].y); segLens.push(L); total+=L; }
  if (total === 0) return Array.from({length:n}, ()=>({x:points[0].x,y:points[0].y}));
  const out=[];
  for(let i=0;i<n;i++){
    const target = n===1?0:(total*i)/(n-1);
    let acc=0, seg=0;
    while(seg < segLens.length-1 && acc + segLens[seg] < target){ acc+=segLens[seg]; seg++; }
    const L = segLens[seg] || 1;
    const t = clamp((target-acc)/L,0,1);
    const p0 = points[seg], p1 = points[seg+1];
    out.push({x:p0.x+(p1.x-p0.x)*t, y:p0.y+(p1.y-p0.y)*t});
  }
  return out;
}
function rectPerimeterPoints(s, n) {
  const w=Math.max(0,s.w), h=Math.max(0,s.h);
  const per = 2*(w+h);
  if (per === 0) return Array.from({length:n}, ()=>({x:s.x,y:s.y}));
  const pts=[];
  for(let i=0;i<n;i++){
    const d = n===1?0:(per*i)/n; // evenly around perimeter, last before closing
    let rem = d;
    let x=s.x, y=s.y;
    if (rem <= w) { x=s.x+rem; y=s.y; }
    else { rem-=w; if (rem <= h) { x=s.x+w; y=s.y+rem; }
    else { rem-=h; if (rem <= w) { x=s.x+w-rem; y=s.y+h; }
    else { rem-=w; x=s.x; y=s.y+h-rem; } } }
    pts.push({x,y});
  }
  return pts;
}
function rectGridPoints(s, n) {
  const w=Math.max(1,s.w), h=Math.max(1,s.h);
  const cols = Math.max(1, Math.ceil(Math.sqrt(n * (w/h))));
  const rows = Math.max(1, Math.ceil(n / cols));
  const out=[];
  for(let r=0;r<rows;r++){
    for(let c=0;c<cols;c++){
      if(out.length>=n) break;
      const cc = (r%2===1) ? (cols-1-c) : c; // serpentine, practical for LED strips
      const x = s.x + (cols===1 ? w/2 : (cc*(w/(cols-1))));
      const y = s.y + (rows===1 ? h/2 : (r*(h/(rows-1))));
      out.push({x,y});
    }
  }
  return out.slice(0,n);
}

function computePixels(s) {
  const m = s.mapping || defaultMapping();
  const n = Math.max(1, Math.round(Number(m.count) || 1));
  let pts = [];
  if (s.type === 'line') {
    const a = {x:s.x1,y:s.y1}, b={x:s.x2,y:s.y2};
    pts = sampleLine(a,b,n);
  } else if (s.type === 'circle') {
    const start = (Number(m.startAngle)||0) * Math.PI/180;
    const dir = m.direction === 'cw' ? 1 : -1; // screen coords: +angle is clockwise visually
    // We want clockwise option to go clockwise on screen (positive angle in screen coords y-down)
    const step = (Math.PI*2) / n;
    for(let i=0;i<n;i++){
      const a = start + dir * step * i;
      pts.push({x:s.x + Math.cos(a)*s.r, y:s.y + Math.sin(a)*s.r});
    }
  } else if (s.type === 'rect') {
    pts = (m.layout === 'grid') ? rectGridPoints(s,n) : rectPerimeterPoints(s,n);
  } else if (s.type === 'freehand') {
    pts = samplePolyline(s.points, n);
  }
  if (m.reverse) pts = pts.slice().reverse();
  // apply rotation around shape center (for line/rect/freehand; circle uses center already but rotation irrelevant)
  if (s.type !== 'circle') pts = rotatePoints(pts, s);
  return pts.map((p,i)=>({ ...p, index:i }));
}

/* ================= DMX (independent) ================= */

function channelsPerPixel(s) { return s.dmx && s.dmx.rgbw ? 4 : 3; }
function orderChannels(order) {
  const o = (order || 'RGB').toUpperCase();
  const base = ['R','G','B'];
  const valid = base.every(c=>o.includes(c)) && o.length===3;
  return valid ? o.split('') : ['R','G','B'];
}
function pixelDmxAddress(s, pixelIndex) {
  const uni = clamp(Math.round(Number(s.dmx.universe)||1),1,999);
  const start = clamp(Math.round(Number(s.dmx.startAddress)||1),1,512);
  const ch = channelsPerPixel(s);
  const abs = (uni - 1) * 512 + (start - 1) + pixelIndex * ch; // 0-based absolute
  const outUni = Math.floor(abs / 512) + 1;
  const outAddr = (abs % 512) + 1;
  return { universe: outUni, address: outAddr, absolute: abs + 1 };
}

function buildDmxMap(s) {
  const pixels = computePixels(s);
  const bri = clamp(Math.round(Number(s.dmx.brightness)||0),0,255);
  const order = orderChannels(s.dmx.channelOrder);
  const ch = channelsPerPixel(s);
  return pixels.map(p => {
    const addr = pixelDmxAddress(s, p.index);
    const channels = {};
    // default white at brightness; order defines channel mapping
    const values = { R:bri, G:bri, B:bri, W:bri };
    let offset = 0;
    for (const c of order) { channels[c] = { channel: addr.address + offset, value: values[c] }; offset++; }
    if (ch === 4) { channels.W = { channel: addr.address + offset, value: values.W }; offset++; }
    return { index:p.index, x:p.x, y:p.y, universe:addr.universe, address:addr.address, channels };
  });
}

function autoPatch() {
  // Automatic sequential patching: packs shapes in list order into universes, avoiding overlaps.
  // Keeps it simple/predictable for Resolume DMX fixtures.
  let cursorUni = 1;
  let cursorAddr = 1;
  for (const s of state.shapes) {
    if (!s.mapping || !s.mapping.enabled) continue;
    normalizeShape(s);
    const count = Math.max(1, Math.round(Number(s.mapping.count)||1));
    const ch = channelsPerPixel(s);
    const needed = count * ch;
    if (needed > 512) {
      // doesn't fit in a single universe; place at start of its own universe block
      s.dmx.universe = cursorUni;
      s.dmx.startAddress = 1;
      cursorUni += Math.ceil(needed / 512);
      cursorAddr = 1;
      continue;
    }
    if (cursorAddr + needed - 1 > 512) { cursorUni += 1; cursorAddr = 1; }
    s.dmx.universe = cursorUni;
    s.dmx.startAddress = cursorAddr;
    cursorAddr += needed;
    if (cursorAddr > 512) { cursorUni += 1; cursorAddr = 1; }
  }
  return computeOverlaps();
}

function computeOverlaps() {
  // return list of overlaps between shapes (same universe)
  const ranges = [];
  for (const s of state.shapes) {
    if (!s.mapping || !s.mapping.enabled) continue;
    const count = Math.max(1, Math.round(Number(s.mapping.count)||1));
    const ch = channelsPerPixel(s);
    const startAbs = (clamp(Math.round(s.dmx.universe||1),1,999)-1)*512 + (clamp(Math.round(s.dmx.startAddress||1),1,512)-1);
    const endAbs = startAbs + count*ch - 1;
    ranges.push({ id:s.id, name:s.name, startAbs, endAbs, uni:s.dmx.universe, start:s.dmx.startAddress, end: ((endAbs%512)+1) });
  }
  const overlaps = [];
  for (let i=0;i<ranges.length;i++){
    for (let j=i+1;j<ranges.length;j++){
      const a=ranges[i], b=ranges[j];
      if (a.startAbs <= b.endAbs && b.startAbs <= a.endAbs) overlaps.push({ a:a.name, b:b.name });
    }
  }
  return overlaps;
}
/* ================= drawing / view ================= */

function getCanvasPoint(e) {
  const rect = canvas.getBoundingClientRect();
  const sx = canvas.width / rect.width;
  const sy = canvas.height / rect.height;
  return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
}
function screenToWorld(pt) {
  return { x: (pt.x - state.pan.x) / state.zoom, y: (pt.y - state.pan.y) / state.zoom };
}
function worldToScreen(pt) {
  return { x: pt.x * state.zoom + state.pan.x, y: pt.y * state.zoom + state.pan.y };
}

function clearCanvas() {
  ctx.save();
  ctx.setTransform(1,0,0,1,0,0);
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.restore();
}

function draw() {
  if (!ctx) return;
  clearCanvas();
  ctx.save();
  ctx.translate(state.pan.x, state.pan.y);
  ctx.scale(state.zoom, state.zoom);

  // grid
  const grid = 50;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1 / state.zoom;
  ctx.beginPath();
  const topLeft = screenToWorld({x:0,y:0});
  const botRight = screenToWorld({x:canvas.width,y:canvas.height});
  const startX = Math.floor(topLeft.x / grid) * grid;
  const startY = Math.floor(topLeft.y / grid) * grid;
  for (let x=startX; x<=botRight.x; x+=grid){ ctx.moveTo(x, topLeft.y); ctx.lineTo(x, botRight.y); }
  for (let y=startY; y<=botRight.y; y+=grid){ ctx.moveTo(topLeft.x, y); ctx.lineTo(botRight.x, y); }
  ctx.stroke();

  // shapes
  for (const s of state.shapes) drawShape(s, s.id === state.selectedId);
  if (drawing && drawing.preview) drawShape(drawing.preview, false, true);

  ctx.restore();
}

function drawShape(s, selected, preview=false) {
  const color = preview ? '#f59e0b' : (selected ? '#38bdf8' : '#a78bfa');
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = preview ? 'rgba(245,158,11,0.08)' : (selected ? 'rgba(56,189,248,0.08)' : 'rgba(167,139,250,0.06)');
  ctx.lineWidth = 2 / state.zoom;

  if (s.type === 'rect') {
    const pts = shapeOutline(s);
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (s.type === 'circle') {
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI*2); ctx.fill(); ctx.stroke();
  } else if (s.type === 'line') {
    const p = shapeOutline(s);
    ctx.beginPath(); ctx.moveTo(p[0].x,p[0].y); ctx.lineTo(p[1].x,p[1].y); ctx.stroke();
  } else if (s.type === 'freehand') {
    const pts = shapeOutline(s);
    if (pts.length>0){ ctx.beginPath(); ctx.moveTo(pts[0].x,pts[0].y); for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x,pts[i].y); ctx.stroke(); }
    // control points when selected
    if (selected && !preview) {
      for (let i=0;i<s.points.length;i++){
        const p = rotatePoints([s.points[i]], s)[0];
        ctx.fillStyle = (i===0) ? '#22c55e' : '#e2e8f0';
        ctx.beginPath(); ctx.arc(p.x,p.y,4/state.zoom,0,Math.PI*2); ctx.fill();
      }
    }
  }

  // pixel markers
  if (s.mapping && s.mapping.enabled) {
    const pixels = computePixels(s);
    for (let i=0;i<pixels.length;i++){
      const p = pixels[i];
      ctx.fillStyle = (i===0) ? '#22c55e' : color;
      ctx.beginPath(); ctx.arc(p.x,p.y,(i===0?4:2.5)/state.zoom,0,Math.PI*2); ctx.fill();
      if (i===0) {
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 1.5/state.zoom;
        ctx.beginPath(); ctx.arc(p.x,p.y,7/state.zoom,0,Math.PI*2); ctx.stroke();
      }
    }
    // labels
    if (state.showLabels || state.showDmx) {
      const c = shapeCenter(s);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `${12/state.zoom}px system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      let label = s.name;
      if (state.showDmx) {
        const first = pixelDmxAddress(s,0);
        const count = Math.max(1, Math.round(Number(s.mapping.count)||1));
        const ch = channelsPerPixel(s);
        const last = pixelDmxAddress(s, count-1);
        label += ` | U${first.universe}:${first.address}-${last.address}+${ch-1} (${count}px ${s.dmx.rgbw?'RGBW':'RGB'})`;
      }
      if (state.showLabels) {
        ctx.fillText(label, c.x + 6/state.zoom, c.y + 6/state.zoom);
        // pixel 1 label
        if (pixels[0]) ctx.fillText('1', pixels[0].x + 8/state.zoom, pixels[0].y - 14/state.zoom);
      }
    }
  }

  // selection bbox handle hint
  if (selected && !preview) {
    const b = shapeBounds(s);
    if (b) {
      ctx.strokeStyle = 'rgba(56,189,248,0.5)';
      ctx.lineWidth = 1/state.zoom;
      ctx.setLineDash([4/state.zoom, 3/state.zoom]);
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.setLineDash([]);
    }
  }

  ctx.restore();
}

function shapeBounds(s) {
  const pts = shapeOutline(s);
  if (!pts.length) return null;
  const xs=pts.map(p=>p.x), ys=pts.map(p=>p.y);
  const minX=Math.min(...xs), maxX=Math.max(...xs), minY=Math.min(...ys), maxY=Math.max(...ys);
  return {x:minX,y:minY,w:maxX-minX,h:maxY-minY};
}
/* ================= interaction ================= */

function setTool(tool) {
  state.tool = tool;
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
  const stage = document.getElementById('stage');
  stage.style.cursor = tool === 'hand' ? 'grab' : (tool === 'select' ? 'default' : 'crosshair');
}

function onPointerDown(e) {
  const p = screenToWorld(getCanvasPoint(e));
  if (state.tool === 'hand' || e.button === 1) {
    panDrag = { start: getCanvasPoint(e), panX: state.pan.x, panY: state.pan.y };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (state.tool === 'select') {
    // control point hit for selected freehand
    const sel = getSelected();
    if (sel && sel.type === 'freehand') {
      for (let i=0;i<sel.points.length;i++){
        const rp = rotatePoints([sel.points[i]], sel)[0];
        if (Math.hypot(p.x-rp.x,p.y-rp.y) <= 8/state.zoom) {
          move = { kind:'point', shapeId: sel.id, index:i, start:p, orig: cloneShape(sel), moved:false };
          canvas.setPointerCapture(e.pointerId);
          return;
        }
      }
    }
    const hit = hitTest(p.x,p.y);
    if (hit) {
      state.selectedId = hit.id;
      move = { kind:'shape', shapeId: hit.id, start:p, orig: cloneShape(hit), moved:false };
      renderAll(); draw();
      canvas.setPointerCapture(e.pointerId);
    } else {
      state.selectedId = null;
      renderAll(); draw();
    }
    return;
  }
  // drawing tools
  if (state.tool === 'rect') {
    drawing = { tool:'rect', start:p, preview: { ...newShape('rect'), x:p.x, y:p.y, w:1, h:1, name:'' } };
  } else if (state.tool === 'circle') {
    drawing = { tool:'circle', start:p, preview: { ...newShape('circle'), x:p.x, y:p.y, r:1, name:'' } };
  } else if (state.tool === 'line') {
    drawing = { tool:'line', start:p, preview: { ...newShape('line'), x1:p.x, y1:p.y, x2:p.x, y2:p.y, name:'' } };
  } else if (state.tool === 'freehand') {
    drawing = { tool:'freehand', points:[p], preview: { ...newShape('freehand'), points:[p,{...p}], name:'' } };
  }
  canvas.setPointerCapture(e.pointerId);
}

function onPointerMove(e) {
  const p = screenToWorld(getCanvasPoint(e));
  if (panDrag) {
    const cur = getCanvasPoint(e);
    state.pan.x = panDrag.panX + (cur.x - panDrag.start.x);
    state.pan.y = panDrag.panY + (cur.y - panDrag.start.y);
    draw();
    return;
  }
  if (move) {
    const s = state.shapes.find(x=>x.id===move.shapeId);
    if (!s) return;
    if (!move.moved && Math.hypot(p.x-move.start.x,p.y-move.start.y) > 1) { move.moved = true; pushHistory(); }
    if (move.kind === 'shape') {
      const dx = p.x - move.start.x, dy = p.y - move.start.y;
      const o = move.orig;
      if (s.type==='rect'){ s.x=o.x+dx; s.y=o.y+dy; }
      else if (s.type==='circle'){ s.x=o.x+dx; s.y=o.y+dy; }
      else if (s.type==='line'){ s.x1=o.x1+dx; s.y1=o.y1+dy; s.x2=o.x2+dx; s.y2=o.y2+dy; }
      else if (s.type==='freehand'){ s.points = o.points.map(pt=>({x:pt.x+dx,y:pt.y+dy})); }
    } else if (move.kind === 'point') {
      // move a control point in local (unrotated) space
      const o = move.orig;
      const c = shapeCenter(o);
      const deg = -(Number(o.rotation)||0);
      const lp = rotatePoint(p, c.x, c.y, deg);
      s.points = o.points.map((pt,i)=> i===move.index ? {x:lp.x,y:lp.y} : {x:pt.x,y:pt.y});
    }
    draw();
    renderAllLive();
    return;
  }
  if (drawing) {
    if (drawing.tool === 'rect') {
      const x=Math.min(drawing.start.x,p.x), y=Math.min(drawing.start.y,p.y);
      const w=Math.abs(p.x-drawing.start.x), h=Math.abs(p.y-drawing.start.y);
      drawing.preview.x=x; drawing.preview.y=y; drawing.preview.w=Math.max(1,w); drawing.preview.h=Math.max(1,h);
    } else if (drawing.tool === 'circle') {
      drawing.preview.r = Math.max(1, Math.hypot(p.x-drawing.start.x, p.y-drawing.start.y));
    } else if (drawing.tool === 'line') {
      drawing.preview.x2=p.x; drawing.preview.y2=p.y;
    } else if (drawing.tool === 'freehand') {
      const last = drawing.points[drawing.points.length-1];
      if (Math.hypot(p.x-last.x,p.y-last.y) > 3) drawing.points.push(p);
      drawing.preview.points = drawing.points.length>1 ? drawing.points.slice() : [drawing.points[0], p];
    }
    draw();
  }
}

function onPointerUp(e) {
  const p = screenToWorld(getCanvasPoint(e));
  if (panDrag) { panDrag = null; return; }
  if (move) { if (move.moved) pushHistory(); move = null; draw(); renderAll(); return; }
  if (drawing) {
    let s = null;
    if (drawing.tool === 'rect') {
      const x=Math.min(drawing.start.x,p.x), y=Math.min(drawing.start.y,p.y);
      const w=Math.abs(p.x-drawing.start.x), h=Math.abs(p.y-drawing.start.y);
      if (w>2 && h>2) { s = newShape('rect'); s.x=x; s.y=y; s.w=w; s.h=h; }
    } else if (drawing.tool === 'circle') {
      const r=Math.hypot(p.x-drawing.start.x,p.y-drawing.start.y);
      if (r>2) { s=newShape('circle'); s.x=drawing.start.x; s.y=drawing.start.y; s.r=r; }
    } else if (drawing.tool === 'line') {
      if (Math.hypot(p.x-drawing.start.x,p.y-drawing.start.y)>2) { s=newShape('line'); s.x1=drawing.start.x; s.y1=drawing.start.y; s.x2=p.x; s.y2=p.y; }
    } else if (drawing.tool === 'freehand') {
      const pts = (drawing.points||[]).filter((pt,i,arr)=> i===0 || Math.hypot(pt.x-arr[i-1].x, pt.y-arr[i-1].y) > 2);
      if (pts.length > 1) { s=newShape('freehand'); s.points=pts; }
    }
    if (s) {
      normalizeShape(s);
      state.shapes.push(s);
      state.selectedId = s.id;
      pushHistory();
      renderAll();
    }
    drawing = null;
    draw();
  }
}

function onWheel(e) {
  e.preventDefault();
  const mouse = getCanvasPoint(e);
  const before = screenToWorld(mouse);
  const factor = e.deltaY < 0 ? 1.1 : 0.9;
  state.zoom = clamp(state.zoom * factor, 0.1, 10);
  const after = screenToWorld(mouse);
  // keep point under cursor stable
  state.pan.x += (after.x - before.x) * state.zoom;
  state.pan.y += (after.y - before.y) * state.zoom;
  // recompute precisely
  state.pan.x = mouse.x - before.x * state.zoom;
  state.pan.y = mouse.y - before.y * state.zoom;
  draw();
}
/* ================= UI / inspector ================= */

function renderAll() {
  renderShapeList();
  renderInspector();
}
function renderAllLive() {
  // light update while dragging (no history UI churn)
  renderInspectorValuesOnly();
}

function renderShapeList() {
  const el = document.getElementById('shapeList');
  if (!el) return;
  if (state.shapes.length === 0) { el.innerHTML = '<p class="muted">Nog geen vormen. Kies een tool en teken op het canvas.</p>'; return; }
  el.innerHTML = state.shapes.map(s => {
    const sel = s.id === state.selectedId ? 'selected' : '';
    const meta = (s.mapping&&s.mapping.enabled) ? `${Math.max(1,Math.round(s.mapping.count||1))} px` : 'uit';
    return `<button type="button" class="shape-item ${sel}" data-sel="${s.id}"><span>${escapeHtml(s.name)}</span><span class="meta">${escapeHtml(shapeLabel(s.type))} · ${meta}</span></button>`;
  }).join('');
  el.querySelectorAll('[data-sel]').forEach(btn => btn.onclick = () => { state.selectedId = btn.dataset.sel; renderAll(); draw(); });
}

function escapeHtml(str){ return String(str).replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c])); }

function renderInspector() {
  const sel = getSelected();
  const ed = document.getElementById('shapeEditor');
  const map = document.getElementById('mappingEditor');
  const dmx = document.getElementById('dmxEditor');
  if (!sel) {
    ed.innerHTML = '<p class="muted">Selecteer een vorm om te bewerken.</p>';
    map.innerHTML = '<p class="muted">Geen selectie.</p>';
    dmx.innerHTML = '<p class="muted">Geen selectie.</p>';
    return;
  }
  const o = sel;
  const rot = (o.rotation||0);
  let geom = '';
  if (o.type==='rect') {
    geom = numRow('X','prop-x',o.x) + numRow('Y','prop-y',o.y) + numRow('Breedte','prop-w',o.w) + numRow('Hoogte','prop-h',o.h) + numRow('Rotatie (°)','prop-rot',rot);
  } else if (o.type==='circle') {
    geom = numRow('Midden X','prop-x',o.x) + numRow('Midden Y','prop-y',o.y) + numRow('Straal','prop-r',o.r);
  } else if (o.type==='line') {
    geom = numRow('X1','prop-x1',o.x1)+numRow('Y1','prop-y1',o.y1)+numRow('X2','prop-x2',o.x2)+numRow('Y2','prop-y2',o.y2)+numRow('Rotatie (°)','prop-rot',rot);
  } else if (o.type==='freehand') {
    const pts = o.points.map((p,i)=>`<div class="field"><label>P${i+1}</label><span class="muted">${Math.round(p.x)}, ${Math.round(p.y)}</span><button type="button" class="small" data-rmpt="${i}">✕</button></div>`).join('');
    geom = `<div class="field"><label>Punten</label><span class="muted">${o.points.length}</span></div>${pts}<div class="field-row"><button type="button" id="addPointBtn" class="small">+ Punt</button></div><div class="muted" style="font-size:12px;margin-top:6px;">Tip: sleep een punt op het canvas om het te verplaatsen.</div>` + numRow('Rotatie (°)','prop-rot',rot);
  }
  ed.innerHTML = `
    <div class="field"><label>Naam</label><input type="text" id="prop-name" value="${escapeHtml(o.name)}"></div>
    <div class="field"><label>Type</label><input type="text" value="${escapeHtml(shapeLabel(o.type))}" disabled></div>
    ${geom}
    <div class="field-row" style="margin-top:8px;">
      <button type="button" id="dupBtn2" class="small">Dupliceren</button>
      <button type="button" id="delBtn2" class="small danger">Verwijderen</button>
    </div>`;

  const m = o.mapping;
  map.innerHTML = `
    <div class="field"><label>Mapping aan</label><input type="checkbox" id="map-enabled" ${m.enabled?'checked':''}></div>
    <div class="field"><label>Aantal pixels</label><input type="number" id="map-count" min="1" value="${m.count}"></div>
    ${o.type==='circle' ? `
      <div class="field"><label>Start hoek (°)</label><input type="number" id="map-startAngle" value="${m.startAngle}" step="1"></div>
      <div class="field"><label>Richting</label><select id="map-direction"><option value="cw" ${m.direction==='cw'?'selected':''}>Met de klok (CW)</option><option value="ccw" ${m.direction==='ccw'?'selected':''}>Tegen de klok (CCW)</option></select></div>
    ` : ''}
    ${o.type==='rect' ? `
      <div class="field"><label>Layout</label><select id="map-layout"><option value="perimeter" ${m.layout==='perimeter'?'selected':''}>Omtrek (perimeter)</option><option value="grid" ${m.layout==='grid'?'selected':''}>Grid (serpentine)</option></select></div>
    ` : ''}
    <div class="field"><label>Volgorde omkeren</label><input type="checkbox" id="map-reverse" ${m.reverse?'checked':''}></div>
    <div class="field"><label>Pixelafstand</label><input type="number" id="map-spacing" min="0" step="1" value="${m.spacing}" disabled title="Visuele indicatie; aantal pixels blijft leidend"></div>
    <p class="muted" style="font-size:11px;margin:6px 0 0;">Pixel 1 is groen gemarkeerd. Richting/reverse bepalen de fysieke volgorde.</p>
  `;

  const d = o.dmx;
  const ov = computeOverlaps();
  const ovText = ov.length ? `Overlap: ${ov.map(o=>o.a+' ↔ '+o.b).join(', ')}` : 'Geen overlap gedetecteerd.';
  mapOverlapInfo(ovText, ov.length>0);
  dmx.innerHTML = `
    <div class="field"><label>Universe</label><input type="number" id="dmx-universe" min="1" max="999" value="${d.universe}"></div>
    <div class="field"><label>Startadres</label><input type="number" id="dmx-start" min="1" max="512" value="${d.startAddress}"></div>
    <div class="field"><label>Kanaalmodus</label><select id="dmx-rgbw"><option value="rgb" ${!d.rgbw?'selected':''}>RGB (3 kanalen)</option><option value="rgbw" ${d.rgbw?'selected':''}>RGBW (4 kanalen)</option></select></div>
    <div class="field"><label>Kanaalvolgorde</label><select id="dmx-order">${['RGB','RBG','GRB','GBR','BRG','BGR'].map(o=>`<option value="${o}" ${d.channelOrder===o?'selected':''}>${o}</option>`).join('')}</select></div>
    <div class="field"><label>Brightness</label><input type="number" id="dmx-bri" min="0" max="255" value="${d.brightness}"></div>
    <div class="field-row" style="margin-top:8px;">
      <button type="button" id="autoPatchBtn" class="small">Auto-patch</button>
    </div>
    <div id="dmxInfo" class="muted" style="font-size:11px;margin-top:8px;line-height:1.5;"></div>
  `;

  bindInspector(sel);
  updateDmxInfo(sel);
}

function mapOverlapInfo(text, bad) {
  const el = document.getElementById('overlapInfo');
  if (el) { el.textContent = text; el.style.color = bad ? '#f87171' : '#94a3b8'; }
}

function numRow(label, id, value) {
  return `<div class="field"><label>${label}</label><input type="number" id="${id}" step="any" value="${roundNice(value)}"></div>`;
}
function roundNice(v){ const n=Number(v)||0; return Math.round(n*100)/100; }

function updateDmxInfo(sel) {
  const el = document.getElementById('dmxInfo');
  if (!el || !sel) return;
  const count = Math.max(1, Math.round(Number(sel.mapping.count)||1));
  const ch = channelsPerPixel(sel);
  const first = pixelDmxAddress(sel,0);
  const last = pixelDmxAddress(sel,count-1);
  const total = count*ch;
  const endAbs = (clamp(sel.dmx.universe,1,999)-1)*512 + (clamp(sel.dmx.startAddress,1,512)-1) + total;
  const endU = Math.floor((endAbs-1)/512)+1;
  const endA = ((endAbs-1)%512)+1;
  el.innerHTML = `Pixels: <b>${count}</b> · Kanalen/pixel: <b>${ch}</b> · Totaal: <b>${total}</b><br>`+
    `Bereik: U${first.universe}:${first.address} t/m U${endU}:${endA}<br>`+
    `Pixel 1: U${first.universe}:${first.address} (${sel.dmx.channelOrder}${sel.dmx.rgbw?'W':''})`;
  mapOverlapInfo((()=>{const ov=computeOverlaps(); return ov.length?`Overlap: ${ov.map(o=>o.a+' ↔ '+o.b).join(', ')}`:'Geen overlap.';})(), computeOverlaps().length>0);
}

function renderInspectorValuesOnly() {
  const sel = getSelected(); if (!sel) return;
  // update numeric fields that exist without re-rendering everything (keeps focus stable)
  const set = (id,val)=>{ const el=document.getElementById(id); if(el && document.activeElement!==el) el.value = roundNice(val); };
  set('prop-x', sel.x); set('prop-y', sel.y); set('prop-w', sel.w); set('prop-h', sel.h); set('prop-r', sel.r);
  set('prop-x1', sel.x1); set('prop-y1', sel.y1); set('prop-x2', sel.x2); set('prop-y2', sel.y2); set('prop-rot', sel.rotation||0);
  updateDmxInfo(sel);
}
function bindInspector(sel) {
  const on = (id, ev, fn)=>{ const el=document.getElementById(id); if(el) el.addEventListener(ev, fn); };
  const num = (id)=>{ const el=document.getElementById(id); return el ? Number(el.value) : null; };
  const str = (id)=>{ const el=document.getElementById(id); return el ? el.value : null; };
  const chk = (id)=>{ const el=document.getElementById(id); return el ? !!el.checked : false; };

  on('prop-name','input', ()=>{ sel.name = str('prop-name')||sel.name; pushHistory(); renderShapeList(); draw(); });
  const bindNum = (id, prop)=> on(id,'input', ()=>{ const v=num(id); if(v==null||Number.isNaN(v)) return; sel[prop]=v; if(prop==='w'||prop==='h') sel[prop]=Math.max(1,v); if(prop==='r') sel[prop]=Math.max(1,v); draw(); updateDmxInfo(sel); });
  bindNum('prop-x','x'); bindNum('prop-y','y'); bindNum('prop-w','w'); bindNum('prop-h','h'); bindNum('prop-r','r');
  bindNum('prop-x1','x1'); bindNum('prop-y1','y1'); bindNum('prop-x2','x2'); bindNum('prop-y2','y2');
  on('prop-rot','input', ()=>{ const v=num('prop-rot'); if(v==null) return; sel.rotation=v; draw(); updateDmxInfo(sel); });
  // commit on change for number drags/blur
  ['prop-name','prop-x','prop-y','prop-w','prop-h','prop-r','prop-x1','prop-y1','prop-x2','prop-y2','prop-rot'].forEach(id=>{
    on(id,'change', ()=>{ pushHistory(); renderShapeList(); });
  });

  on('dupBtn2','click', ()=> duplicateSelected());
  on('delBtn2','click', ()=> deleteSelected());

  // mapping
  on('map-enabled','change', ()=>{ sel.mapping.enabled = chk('map-enabled'); pushHistory(); renderAll(); draw(); });
  on('map-count','input', ()=>{ sel.mapping.count = Math.max(1, Math.round(num('map-count')||1)); draw(); renderShapeList(); updateDmxInfo(sel); });
  on('map-count','change', ()=>{ pushHistory(); renderAll(); });
  on('map-startAngle','input', ()=>{ sel.mapping.startAngle = num('map-startAngle')||0; draw(); updateDmxInfo(sel); });
  on('map-startAngle','change', ()=> pushHistory());
  on('map-direction','change', ()=>{ sel.mapping.direction = str('map-direction')||'cw'; pushHistory(); draw(); });
  on('map-layout','change', ()=>{ sel.mapping.layout = str('map-layout')||'perimeter'; pushHistory(); draw(); });
  on('map-reverse','change', ()=>{ sel.mapping.reverse = chk('map-reverse'); pushHistory(); draw(); });

  // dmx
  on('dmx-universe','input', ()=>{ sel.dmx.universe = clamp(Math.round(num('dmx-universe')||1),1,999); draw(); updateDmxInfo(sel); });
  on('dmx-start','input', ()=>{ sel.dmx.startAddress = clamp(Math.round(num('dmx-start')||1),1,512); draw(); updateDmxInfo(sel); });
  on('dmx-rgbw','change', ()=>{ sel.dmx.rgbw = str('dmx-rgbw')==='rgbw'; pushHistory(); draw(); updateDmxInfo(sel); });
  on('dmx-order','change', ()=>{ sel.dmx.channelOrder = str('dmx-order')||'RGB'; pushHistory(); updateDmxInfo(sel); });
  on('dmx-bri','input', ()=>{ sel.dmx.brightness = clamp(Math.round(num('dmx-bri')||0),0,255); draw(); updateDmxInfo(sel); });
  ['dmx-universe','dmx-start','dmx-bri'].forEach(id=> on(id,'change', ()=> pushHistory()));
  on('autoPatchBtn','click', ()=>{ const ov = autoPatch(); pushHistory(); renderAll(); draw(); mapOverlapInfo(ov.length?`Overlap: ${ov.map(o=>o.a+' ↔ '+o.b).join(', ')}`:'Geen overlap. Automatische patching toegepast.', ov.length>0); });

  // freehand points
  document.querySelectorAll('[data-rmpt]').forEach(btn=> btn.onclick = ()=>{ const i=Number(btn.dataset.rmpt); if(sel.points.length<=2) return; sel.points.splice(i,1); pushHistory(); renderAll(); draw(); });
  on('addPointBtn','click', ()=>{ if(sel.type!=='freehand') return; const pts=sel.points; const a=pts[pts.length-2], b=pts[pts.length-1]; const p={x:(a.x+b.x)/2 + 10, y:(a.y+b.y)/2 + 10}; pts.push(p); pushHistory(); renderAll(); draw(); });
}

/* ================= actions ================= */

function deleteSelected() {
  const sel = getSelected(); if(!sel) return;
  state.shapes = state.shapes.filter(s=>s.id!==sel.id);
  state.selectedId = null;
  pushHistory(); renderAll(); draw();
}
function duplicateSelected() {
  const sel = getSelected(); if(!sel) return;
  const copy = cloneShape(sel);
  copy.id = uid();
  copy.name = sel.name + ' kopie';
  // offset slightly
  if(copy.type==='rect'){ copy.x+=20; copy.y+=20; }
  else if(copy.type==='circle'){ copy.x+=20; copy.y+=20; }
  else if(copy.type==='line'){ copy.x1+=20; copy.y1+=20; copy.x2+=20; copy.y2+=20; }
  else if(copy.type==='freehand'){ copy.points = copy.points.map(p=>({x:p.x+20,y:p.y+20})); }
  const idx = state.shapes.findIndex(s=>s.id===sel.id);
  state.shapes.splice(idx+1,0,copy);
  state.selectedId = copy.id;
  pushHistory(); renderAll(); draw();
}
function renameSelected(name) {
  const sel=getSelected(); if(!sel) return; sel.name=name; pushHistory(); renderAll(); draw();
}
/* ================= save / load / export ================= */

function saveProject() {
  const payload = { version: 2, shapes: state.shapes };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  flashStatus('Project opgeslagen (lokaal).');
}
function loadProject() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) { flashStatus('Geen opgeslagen project gevonden.'); return; }
  try {
    const data = JSON.parse(raw);
    const shapes = Array.isArray(data) ? data : (data.shapes || []);
    state.shapes = shapes.map(normalizeShape);
    state.selectedId = null;
    pushHistory(); renderAll(); draw();
    flashStatus('Project geladen.');
  } catch(e) { flashStatus('Laden mislukt: ongeldig bestand.'); }
}

function download(name, content, type) {
  const blob = new Blob([content], {type});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function exportJSON() {
  const shapes = state.shapes.map(s => {
    const pixels = buildDmxMap(s);
    return {
      id: s.id, name: s.name, type: s.type, rotation: s.rotation||0,
      mapping: { ...s.mapping },
      dmx: { ...s.dmx, channelsPerPixel: channelsPerPixel(s) },
      pixels: pixels.map(p => ({
        index: p.index, x: roundNice(p.x), y: roundNice(p.y),
        universe: p.universe, dmxAddress: p.address, channels: p.channels
      }))
    };
  });
  const payload = {
    app: 'LED Pixel Mapper', version: '2.0.0', exportedAt: new Date().toISOString(),
    settings: { logicalWidth: LOGICAL_W, logicalHeight: LOGICAL_H },
    shapes
  };
  download('led-pixel-map.json', JSON.stringify(payload, null, 2), 'application/json');
  flashStatus('JSON geëxporteerd.');
}

function exportResolumePreset() {
  // IMPORTANT: This is a best-effort Lumiverse-style preset based on the known Resolume
  // Advanced Output structure. It exports one Lumiverse per used universe and one
  // LumiverseFixture per shape (pixels distributed as DMX points).
  // If the user's /tmp/Led Pixel.xml reference differs, this is the place to align.
  const usedUniverses = [...new Set(state.shapes.filter(s=>s.mapping&&s.mapping.enabled).map(s=>clamp(Math.round(s.dmx.universe||1),1,999)))].sort((a,b)=>a-b);
  const universes = (usedUniverses.length?usedUniverses:[1]);
  const lumiverses = universes.map(u => {
    const fixtures = state.shapes.filter(s=>s.mapping&&s.mapping.enabled && clamp(Math.round(s.dmx.universe||1),1,999)===u).map(s => {
      const count = Math.max(1, Math.round(s.mapping.count||1));
      const ch = channelsPerPixel(s);
      const start = clamp(Math.round(s.dmx.startAddress||1),1,512);
      // Build a simple pixel grid of points in local canvas coords (normalized 0..1 in composition space)
      // Resolume fixtures vary by type; we emit a generic DMX fixture block with channel info.
      const pixels = buildDmxMap(s);
      const dmxPoints = pixels.map(p => `              <DmxPoint index="${p.index}" x="${(p.x/LOGICAL_W).toFixed(6)}" y="${(p.y/LOGICAL_H).toFixed(6)}" universe="${p.universe}" address="${p.address}" />`).join('\n');
      return [
        `        <LumiverseFixture name="${escapeXml(s.name)}">`,
        `          <Params name="Params">`,
        `            <Param name="Name" T="STRING" value="${escapeXml(s.name)}"/>`,
        `            <Param name="Enabled" T="BOOL" value="1"/>`,
        `          </Params>`,
        `          <DmxFixture>`,
        `            <Params name="Params">`,
        `              <Param name="Amount" T="INT" value="${count}"/>`,
        `              <Param name="StartChannel" T="INT" value="${start}"/>`,
        `              <Param name="ChannelFormat" T="STRING" value="${s.dmx.rgbw?'RGBW':s.dmx.channelOrder}"/>`,
        `              <Param name="Brightness" T="INT" value="${clamp(Math.round(s.dmx.brightness||255),0,255)}"/>`,
        `            </Params>`,
        `            <Points>`,
        dmxPoints,
        `            </Points>`,
        `          </DmxFixture>`,
        `        </LumiverseFixture>`
      ].join('\n');
    }).join('\n');

    return [
      `    <Lumiverse name="Lumiverse ${u}">`,
      `      <Params name="Params">`,
      `        <Param name="Name" T="STRING" value="Lumiverse ${u}"/>`,
      `        <Param name="Enabled" T="BOOL" value="1"/>`,
      `        <Param name="Universe" T="INT" value="${u}"/>`,
      `        <Param name="BroadCastType" T="INT" value="0"/>`, // ArtNet typical
      `      </Params>`,
      `      <Fixtures>`,
      fixtures || '        <!-- geen fixtures -->',
      `      </Fixtures>`,
      `    </Lumiverse>`
    ].join('\n');
  }).join('\n');

  const xml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<XmlState name="ScreenSetup">',
    '  <versionInfo name="Resolume Arena" majorVersion="7" minorVersion="18" microVersion="0" revision="0"/>',
    '  <ScreenSetup name="ScreenSetup">',
    '    <Params name="Params"/>',
    `    <CurrentCompositionTextureSize width="${LOGICAL_W}" height="${LOGICAL_H}"/>`,
    '    <Lumiverses>',
    lumiverses,
    '    </Lumiverses>',
    '  </ScreenSetup>',
    '</XmlState>'
  ].join('\n');

  download('led-pixel-map-resolume.xml', xml, 'application/xml');
  flashStatus('Resolume preset geëxporteerd (let op: valideer tegen je eigen preset).');
}

function escapeXml(s){
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
}

let statusTimer = null;
function flashStatus(msg) {
  const el = document.getElementById('status'); if(!el) return;
  el.textContent = msg;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(()=>{ if(el.textContent===msg) el.textContent=''; }, 2500);
}
/* ================= setup ================= */

function resizeCanvas() {
  const stage = document.getElementById('stage');
  const rect = stage.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(100, Math.floor(rect.width * dpr));
  canvas.height = Math.max(100, Math.floor(rect.height * dpr));
  ctx.setTransform(1,0,0,1,0,0);
  draw();
}

function bindUI() {
  document.querySelectorAll('[data-tool]').forEach(btn => btn.addEventListener('click', () => setTool(btn.dataset.tool)));
  document.getElementById('exportBtn').onclick = exportJSON;
  document.getElementById('exportPresetBtn').onclick = exportResolumePreset;
  document.getElementById('clearBtn').onclick = () => { if(state.shapes.length && !confirm('Alles wissen?')) return; state.shapes=[]; state.selectedId=null; pushHistory(); renderAll(); draw(); };
  document.getElementById('undoBtn').onclick = undo;
  document.getElementById('redoBtn').onclick = redo;
  document.getElementById('dupBtn').onclick = duplicateSelected;
  document.getElementById('saveBtn').onclick = saveProject;
  document.getElementById('openBtn').onclick = loadProject;
  document.getElementById('zoomInBtn').onclick = () => { state.zoom = clamp(state.zoom*1.2,0.1,10); draw(); };
  document.getElementById('zoomOutBtn').onclick = () => { state.zoom = clamp(state.zoom/1.2,0.1,10); draw(); };
  document.getElementById('zoomResetBtn').onclick = () => { state.zoom=1; state.pan={x:0,y:0}; draw(); };
  document.getElementById('fitBtn').onclick = fitView;
  document.getElementById('toggleLabelsBtn').onclick = () => { state.showLabels = !state.showLabels; draw(); };
  document.getElementById('toggleDmxBtn').onclick = () => { state.showDmx = !state.showDmx; draw(); };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, {passive:false});

  window.addEventListener('keydown', (e) => {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); return; }
    if (typing) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); }
    if (e.key === 'v') setTool('select');
    if (e.key === 'h') setTool('hand');
    if (e.key === 'r') setTool('rect');
    if (e.key === 'c') setTool('circle');
    if (e.key === 'l') setTool('line');
    if (e.key === 'f') setTool('freehand');
  });

  window.addEventListener('resize', resizeCanvas);
}

function fitView() {
  if (state.shapes.length === 0) { state.zoom=1; state.pan={x:0,y:0}; draw(); return; }
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for (const s of state.shapes) {
    const b = shapeBounds(s); if(!b) continue;
    minX=Math.min(minX,b.x); minY=Math.min(minY,b.y); maxX=Math.max(maxX,b.x+b.w); maxY=Math.max(maxY,b.y+b.h);
  }
  if (!isFinite(minX)) return;
  const pad = 40;
  const w = Math.max(10, maxX-minX), h = Math.max(10, maxY-minY);
  const zx = (canvas.width - pad*2) / w;
  const zy = (canvas.height - pad*2) / h;
  state.zoom = clamp(Math.min(zx,zy), 0.1, 10);
  state.pan.x = (canvas.width - w*state.zoom)/2 - minX*state.zoom;
  state.pan.y = (canvas.height - h*state.zoom)/2 - minY*state.zoom;
  draw();
}

function setup() {
  canvas = document.getElementById('canvas');
  ctx = canvas.getContext('2d');
  bindUI();
  resizeCanvas();
  // start with a helpful sample? no; keep empty but ready.
  pushHistory();
  setTool('select');
  renderAll();
  draw();
}

setup();
