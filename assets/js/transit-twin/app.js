// Luxembourg Transit Twin: 3D scene and dashboard wiring
import * as THREE from '../../vendor/three/three.module.min.js';
import { OrbitControls } from '../../vendor/three/OrbitControls.js';
import * as S from './sim.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rand = rng(20200229); // the day fares were dropped
const pick = arr => arr[Math.floor(rand() * arr.length)];
const fmt = n => {
  n = Math.round(n);
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (Math.abs(n) >= 1e4) return Math.round(n / 1e3) + 'k';
  if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return String(n);
};
const fmtInt = n => Math.round(n).toLocaleString('en-US');
const STATUS_COLOR = { flow: '#2fa67a', busy: '#f2b134', crowded: '#f07c35', over: '#ef3340', none: '#9aa6b2' };
const pad = n => String(n).padStart(2, '0');

// ---------------------------------------------------------------- state
const state = {
  t: 7.0, playing: true, speedIdx: 0, previewIdx: 0, appliedIdx: 0, growth: 0,
  filter: 'all', tab: 'operations', view: '3d', hoverStop: null, visTime: 0,
};
const SPEEDS = [1, 3, 8];             // sim hours per real second = SPEEDS[i] / 1.1
const simCache = new Map();
function sim(idx, growth = state.growth) {
  const key = idx + '|' + growth;
  if (!simCache.has(key)) simCache.set(key, S.simulate(S.PLANS[idx], growth));
  return simCache.get(key);
}
const applied = () => sim(state.appliedIdx);
const at = (arr, t) => { const i = Math.min(Math.floor(t), S.HOURS - 1), j = Math.min(i + 1, S.HOURS - 1), k = t - Math.floor(t); return lerp(arr[i], arr[j], k); };

// ---------------------------------------------------------------- renderer
const host = $('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  $('nogl').style.display = 'grid';
  $('loader').classList.add('done');
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 5, 2400);
const HOME = { target: new THREE.Vector3(30, -2, 14), offset: new THREE.Vector3(-70, 150, 215) };
camera.position.copy(HOME.target).add(HOME.offset);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(HOME.target);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = 1.28;
controls.minDistance = 35;
controls.maxDistance = 620;
controls.autoRotateSpeed = 0.35;
controls.screenSpacePanning = false;

const hemi = new THREE.HemisphereLight(0xeaf2ff, 0x8d9a72, 1.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 1.8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -240, right: 240, top: 240, bottom: -240, near: 10, far: 800 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.4;
sun.target.position.set(30, 0, 20);
scene.add(sun, sun.target);
scene.fog = new THREE.Fog(0xdfe8ee, 420, 980);

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0, flatShading: true, ...extra });

// ---------------------------------------------------------------- geometry helpers
const v3 = ([x, z], y = 0) => new THREE.Vector3(x, y, z);
function offsetPath(pts, d) {
  if (!d) return pts;
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    return [p[0] - (dz / l) * d, p[1] + (dx / l) * d];
  });
}
function curveOf(pts, y = 0) {
  return new THREE.CatmullRomCurve3(pts.map(p => v3(p, y)), false, 'centripetal', 0.5);
}
function ribbon(curve, width, y, material, segs = 200) {
  const pts = curve.getSpacedPoints(segs);
  const pos = [], idx = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l * width / 2, nz = dx / l * width / 2;
    pos.push(pts[i].x + nx, y, pts[i].z + nz, pts[i].x - nx, y, pts[i].z - nz);
    if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  const m = new THREE.Mesh(g, material);
  m.receiveShadow = true;
  return m;
}

// Obstacle samples so buildings and trees keep clear of roads, rivers, stops
const blockers = [];  // [x, z, radius]
function blockCurve(curve, r, n = 160) { for (const p of curve.getSpacedPoints(n)) blockers.push([p.x, p.z, r]); }
function clear(x, z, r) {
  for (const [bx, bz, br] of blockers) { const dx = x - bx, dz = z - bz, rr = r + br; if (dx * dx + dz * dz < rr * rr) return false; }
  return true;
}
function box(w, h, d, color, x, y, z, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof color === 'string' ? mat(color) : color);
  m.position.set(x, y + h / 2, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m); return m;
}
const nightGlow = []; // materials that light up after dark
function glowMat(color) { const m = mat(color, { emissive: new THREE.Color('#ffd28a'), emissiveIntensity: 0 }); nightGlow.push(m); return m; }
const landmarks = []; // [x, y, z, title, subtitle]
function addLandmark(x, y, z, t, sub) { if (!landmarks.some(l => l[3] === t)) landmarks.push([x, y, z, t, sub]); }

// ---------------------------------------------------------------- terrain: a plateau cut by two gorges
// Luxembourg City's old town stands on a sandstone plateau; the Alzette and
// the Petrusse cut deep, wooded valleys around it. Heights live on a grid.
const alzette = curveOf([[34, -230], [30, -110], [32, -60], [26, -32], [24, -8], [26, 12], [36, 34], [42, 62], [36, 110], [44, 230]]);
const petrusse = curveOf([[-170, 30], [-80, 28], [-40, 22], [-14, 24], [10, 22], [26, 14]]);
const RIVERS = [
  { curve: alzette, depth: 9, floor: 7, top: 14 },
  { curve: petrusse, depth: 9, floor: 3.5, top: 10 },
];
const TX0 = -280, TX1 = 300, TZ0 = -250, TZ1 = 250, CELL = 2;
const NX = (TX1 - TX0) / CELL, NZ = (TZ1 - TZ0) / CELL;
const hgrid = new Float32Array((NX + 1) * (NZ + 1));
for (const r of RIVERS) {
  const L = r.curve.getLength();
  for (const p of r.curve.getSpacedPoints(Math.ceil(L / 0.7))) {
    const i0 = Math.max(0, Math.floor((p.x - r.top - TX0) / CELL)), i1 = Math.min(NX, Math.ceil((p.x + r.top - TX0) / CELL));
    const j0 = Math.max(0, Math.floor((p.z - r.top - TZ0) / CELL)), j1 = Math.min(NZ, Math.ceil((p.z + r.top - TZ0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(TX0 + i * CELL - p.x, TZ0 + j * CELL - p.z);
      if (d >= r.top) continue;
      const v = d <= r.floor ? -r.depth : -r.depth * (1 - smooth(r.floor, r.top, d));
      const k = j * (NX + 1) + i;
      if (v < hgrid[k]) hgrid[k] = v;
    }
  }
}
// roughen the cliffs a little so they read as rock, keep plateau and floor flat
for (let k = 0; k < hgrid.length; k++) { const h = hgrid[k]; if (h < -0.6 && h > -8.4) hgrid[k] = h + (rand() - 0.5) * 0.9; }
function heightAt(x, z) {
  const fx = (x - TX0) / CELL, fz = (z - TZ0) / CELL;
  if (fx < 0 || fz < 0 || fx >= NX || fz >= NZ) return 0;
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const k = j * (NX + 1) + i;
  return lerp(lerp(hgrid[k], hgrid[k + 1], u), lerp(hgrid[k + NX + 1], hgrid[k + NX + 2], u), v);
}
function flatAround(x, z, r, lo, hi) {
  for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) { const h = heightAt(x + dx, z + dz); if (h < lo || h > hi) return false; }
  return true;
}
{
  const pos = [], col = [];
  const PLATEAU = ['#c3d598', '#bfd291', '#c8d99f', '#bad08c'].map(c => new THREE.Color(c));
  const ROCK = ['#d7bf8f', '#ccb281', '#dfcaa0', '#c4a777'].map(c => new THREE.Color(c));
  const FLOOR = ['#8fb866', '#86b05e', '#97bf6e'].map(c => new THREE.Color(c));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const vtx = (i, j, out) => out.set(TX0 + i * CELL, hgrid[j * (NX + 1) + i], TZ0 + j * CELL);
  const tri = (p, q, r) => {
    e1.subVectors(q, p); e2.subVectors(r, p); n.crossVectors(e2, e1).normalize();
    const h = (p.y + q.y + r.y) / 3;
    let color;
    if (h > -0.35) color = pick(PLATEAU);
    else if (n.y < 0.86 || h > -8.2) color = pick(ROCK);
    else color = pick(FLOOR);
    for (const v of [p, q, r]) { pos.push(v.x, v.y, v.z); col.push(color.r, color.g, color.b); }
  };
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * (NX + 1) + i;
    vtx(i, j, a); vtx(i + 1, j, b); vtx(i, j + 1, c); tri(a, c, b);
    vtx(i + 1, j + 1, a); tri(b, c, a);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const terrain = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
  terrain.receiveShadow = true; terrain.castShadow = true;
  scene.add(terrain);
}

// flat countryside around the terrain tile: four strips, leaving the gorges open
{
  const gm = mat('#c3d598', { flatShading: false }), F = 900;
  for (const [x0, x1, z0, z1] of [[-F, F, -F, TZ0], [-F, F, TZ1, F], [-F, TX0, TZ0, TZ1], [TX1, F, TZ0, TZ1]]) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), gm);
    g.rotation.x = -Math.PI / 2; g.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); g.receiveShadow = true; scene.add(g);
  }
}

const riverMat = new THREE.MeshStandardMaterial({ color: '#6fa9c4', roughness: 0.25, metalness: 0.1 });
scene.add(ribbon(alzette, 5, -8.7, riverMat, 320), ribbon(petrusse, 2.6, -8.68, riverMat, 220));
blockCurve(alzette, 3.6, 260); blockCurve(petrusse, 2.4, 180);

// fields in the countryside
function rowTexture(base, stripe) {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
  const x = cv.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, 64, 64);
  x.fillStyle = stripe; for (let i = 0; i < 64; i += 8) x.fillRect(0, i, 64, 3);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const fieldMats = [
  mat('#b5cf80'), mat('#cbd88f'), mat('#a3c26c'), mat('#dcd08a'),
  new THREE.MeshStandardMaterial({ map: rowTexture('#a7c46a', '#8fae55'), roughness: 1 }),
  new THREE.MeshStandardMaterial({ map: rowTexture('#dccd84', '#c7b467'), roughness: 1 }),
  new THREE.MeshStandardMaterial({ map: rowTexture('#bcd27f', '#9fbb62'), roughness: 1 }),
];
const urban = [[0, -8, 40], [8, 50, 32], [66, -36, 46], [-34, 90, 28], [-12, -56, 26], [-64, 10, 26], [64, 94, 26],
  [-30, 40, 24], [100, -46, 20], [150, -20, 62], [30, 15, 20]];
function rural(x, z, padd = 0) { return urban.every(([ux, uz, r]) => Math.hypot(x - ux, z - uz) > r + padd); }
for (let i = 0; i < 280; i++) {
  const x = (rand() - 0.5) * 780, z = (rand() - 0.5) * 660;
  if (!rural(x, z, 14)) continue;
  const w = 16 + rand() * 26, d = 12 + rand() * 22;
  if (!flatAround(x, z, Math.max(w, d) * 0.6, -0.05, 1)) continue;
  const m = pick(fieldMats);
  const f = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
  if (m.map) m.map.repeat.set(w / 14, d / 14);
  f.rotation.x = -Math.PI / 2; f.rotation.z = (rand() - 0.5) * 0.5;
  f.position.set(x, 0.03 + rand() * 0.02, z);
  f.receiveShadow = true;
  scene.add(f);
}

// ---------------------------------------------------------------- bridges
// Wherever a road runs out over a gorge, the deck stays at plateau level and
// a bridge is built under it. Pont Rouge is red, Pont Adolphe a stone arch,
// the rest are sandstone viaducts like the Passerelle.
const STONE = mat('#d8c9a8'), STONE_DARK = mat('#c2b08b'), RED = mat('#c8102e');
function bridgeStyle(x, z) {
  if (Math.hypot(x - 28, z + 17.5) < 18) return 'red';           // Pont Rouge
  if (Math.hypot(x - 4, z - 22) < 14) return 'arch';             // Pont Adolphe
  return 'viaduct';
}
function buildBridges(curve, width) {
  const L = curve.getLength(), n = Math.ceil(L / 1.2);
  const pts = curve.getSpacedPoints(n);
  let run = [];
  const flush = () => { if (run.length > 3) bridge(run, width); run = []; };
  for (const p of pts) { if (heightAt(p.x, p.z) < -1.0) run.push(p); else flush(); }
  flush();
}
function bridge(run, width) {
  const mid = run[Math.floor(run.length / 2)];
  const style = bridgeStyle(mid.x, mid.z);
  const deckMat = style === 'red' ? RED : STONE;
  // deck slabs
  for (let i = 0; i < run.length - 1; i++) {
    const a = run[i], b = run[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z) + 0.3, ry = Math.atan2(-(b.z - a.z), b.x - a.x);
    const s = box(len, style === 'red' ? 1.5 : 1.1, width + 1.2, deckMat, (a.x + b.x) / 2, style === 'red' ? -1.3 : -0.9, (a.z + b.z) / 2, ry);
    s.receiveShadow = true;
  }
  const first = run[0], last = run[run.length - 1];
  const span = Math.hypot(last.x - first.x, last.z - first.z);
  const ry = Math.atan2(-(last.z - first.z), last.x - first.x);
  const cx = (first.x + last.x) / 2, cz = (first.z + last.z) / 2;
  if (style === 'arch') {
    // one great stone arch, doubled side by side like the real bridge
    const R = span / 2 + 1;
    for (const side of [-1, 1]) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(R, 1.0, 6, 24, Math.PI), STONE_DARK);
      const ox = Math.sin(ry) * side * width * 0.3, oz = Math.cos(ry) * side * width * 0.3;
      arch.position.set(cx + ox, -9, cz + oz);
      arch.scale.set(1, 8.2 / R, 1);
      arch.rotation.y = ry;
      arch.castShadow = true; scene.add(arch);
    }
    addLandmark(cx, 1.5, cz, 'Pont Adolphe', 'Stone arch · 1903');
    return;
  }
  // piers, with small arches between them on the viaducts
  const step = style === 'red' ? 9 : 6;
  const piers = [];
  for (let d = step / 2; d < span; d += step) {
    const k = d / span;
    const x = lerp(first.x, last.x, k), z = lerp(first.z, last.z, k), h = heightAt(x, z);
    const top = style === 'red' ? -2 : -1.4;
    if (top - h < 1) continue;
    const pier = box(style === 'red' ? 0.9 : 1.6, top - h, style === 'red' ? width * 0.5 : width * 0.9, style === 'red' ? RED : STONE_DARK, x, h, z, ry);
    piers.push([x, z, h]);
    void pier;
  }
  if (style === 'viaduct') {
    for (let i = 0; i < piers.length - 1; i++) {
      const [x1, z1] = piers[i], [x2, z2] = piers[i + 1];
      const r = Math.hypot(x2 - x1, z2 - z1) / 2;
      const a = new THREE.Mesh(new THREE.TorusGeometry(r - 0.6, 0.55, 5, 12, Math.PI), STONE_DARK);
      a.position.set((x1 + x2) / 2, -1.4 - (r - 0.6), (z1 + z2) / 2); a.rotation.y = ry; a.scale.z = width * 0.9;
      a.castShadow = true; scene.add(a);
    }
  }
}

// ---------------------------------------------------------------- routes
const lineObjs = {};
const roadMat = mat('#e9e4d8', { flatShading: false });
const bridgeDone = new Set();
for (const line of S.LINES) {
  const raw = line.path.map(S.pointOf);
  const curve = curveOf(offsetPath(raw, line.offset), 0.6);
  const length = curve.getLength();
  const stripeMat = new THREE.MeshStandardMaterial({ color: line.color, roughness: 0.8, transparent: true, opacity: 0.95 });
  const w = line.mode === 'tram' ? 6.4 : 5.6;
  scene.add(ribbon(curve, w, 0.22, roadMat, 260), ribbon(curve, line.mode === 'tram' ? 1.4 : 0.9, 0.3, stripeMat, 260));
  buildBridges(curve, w);
  blockCurve(curve, 4.2, 180);
  lineObjs[line.id] = { line, curve, length, stripeMat, vehicles: [] };
}
void bridgeDone;
// a few plain streets for texture
for (const p of [[[-150, -20], [-66, 10], [-30, 40], [8, 50]], [[-12, -54], [-40, -110], [-60, -200]], [[134, -4], [220, 30]],
  [[64, 94], [90, 170]], [[-34, 92], [-80, 170]], [[62, -32], [70, -130]]]) {
  const c = curveOf(p, 0.2); scene.add(ribbon(c, 4.2, 0.2, roadMat, 140)); buildBridges(c, 4.2); blockCurve(c, 3.4, 100);
}

// ---------------------------------------------------------------- landmarks
// Fortress walls on the cliff edge: the Bock and the Wenzel wall
function rimPoints(curve, zFrom, zTo, dirX, dirZ, axis) {
  const out = [];
  for (const p of curve.getSpacedPoints(400)) {
    const key = axis === 'z' ? p.z : p.x;
    if (key < zFrom || key > zTo) continue;
    let x = p.x, z = p.z, k = 0;
    while (heightAt(x, z) < -0.25 && k++ < 40) { x += dirX * 0.5; z += dirZ * 0.5; }
    out.push([x, z]);
  }
  const res = [out[0]];
  for (const q of out) { const l = res[res.length - 1]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 2.2) res.push(q); }
  return res;
}
const WALL = mat('#cdb98f'), WALL_TOP = mat('#bfa97c'), SLATE = mat('#46525e');
function wall(pts, towersEvery = 6) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
    const len = Math.hypot(x2 - x1, z2 - z1), ry = Math.atan2(-(z2 - z1), x2 - x1);
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2, base = Math.min(heightAt(cx, cz), 0) - 2.5;
    box(len + 0.2, 5 - base, 1.4, WALL, cx, base, cz, ry);
    if (i % 2 === 0) box(len * 0.45, 0.8, 1.5, WALL_TOP, cx, 5, cz, ry);
    blockers.push([cx, cz, 2.2]);
    if (i % towersEvery === 0) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.2, 8.5 - base, 10), WALL); t.position.set(x1, base + (8.5 - base) / 2, z1);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.4, 3.2, 10), SLATE); roof.position.set(x1, 8.5 + 1.6, z1);
      t.castShadow = roof.castShadow = true; scene.add(t, roof); blockers.push([x1, z1, 3]);
    }
  }
}
{
  const bock = rimPoints(alzette, -46, 8, -1, 0, 'z');
  wall(bock, 5);
  const m = bock[Math.floor(bock.length * 0.55)];
  landmarks.push([m[0], 10, m[1], 'Bock casemates', 'Fortress · UNESCO']);
  wall(rimPoints(petrusse, -34, 6, 0, -1, 'x'), 6);
}
// Gelle Fra: obelisk with the golden lady, Place de la Constitution
{
  const x = -10, z = 11;
  box(3.4, 1.6, 3.4, '#d8cbb0', x, 0, z);
  const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.95, 15, 4), mat('#e6dcc6')); ob.position.set(x, 1.6 + 7.5, z); ob.rotation.y = Math.PI / 4;
  const gold = new THREE.MeshStandardMaterial({ color: '#e6b422', metalness: 0.85, roughness: 0.25, emissive: new THREE.Color('#7a5200'), emissiveIntensity: 0.25, flatShading: true });
  const fig = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2, 6), gold); fig.position.set(x, 17.6, z);
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 0), gold); head.position.set(x, 18.8, z);
  const wreath = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.1, 4, 10), gold); wreath.position.set(x, 19.6, z);
  for (const o of [ob, fig, head, wreath]) { o.castShadow = true; scene.add(o); }
  blockers.push([x, z, 4]);
  landmarks.push([x, 21, z, 'Gëlle Fra', 'Monument of Remembrance']);
}
// Notre-Dame cathedral: three slender slate spires
for (const [x, z, h] of [[-8, -2, 14], [-5.5, -3.2, 11], [-8.6, 1.6, 10.5]]) {
  const sp = new THREE.Mesh(new THREE.ConeGeometry(1.05, h, 6), mat('#3e4a55'));
  sp.position.set(x, h / 2 + 4, z); sp.castShadow = true; scene.add(sp);
  box(2.8, 4, 2.8, '#eadfca', x, 0, z);
  blockers.push([x, z, 3]);
}
box(9, 5, 4, glowMat('#eadfca'), -6.5, 0, 3.2, 0.3);
// Philharmonie: white drum ringed by columns
{
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 4.5, 24), mat('#f6f6f2'));
  drum.position.set(74, 2.25, -22); drum.castShadow = drum.receiveShadow = true; scene.add(drum);
  for (let i = 0; i < 28; i++) {
    const ang = (i / 28) * Math.PI * 2;
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 5.6, 5), mat('#ffffff'));
    c.position.set(74 + Math.cos(ang) * 7, 2.8, -22 + Math.sin(ang) * 7); c.castShadow = true; scene.add(c);
  }
  blockers.push([74, -22, 9]);
  landmarks.push([74, 8, -22, 'Philharmonie', 'Kierchbierg']);
}
// Luxexpo hall
box(20, 4, 11, glowMat('#eef0ef'), 110, 0, -56, -0.25); blockers.push([110, -56, 13]);
// Gare: station hall + clock tower with slate cap
box(16, 3.6, 6, glowMat('#ecdcc0'), 6, 0, 54); box(3, 9, 3, '#e0cba6', 0, 0, 54);
{ const r = new THREE.Mesh(new THREE.ConeGeometry(2.4, 3.4, 4), SLATE); r.position.set(0, 10.7, 54); r.rotation.y = Math.PI / 4; r.castShadow = true; scene.add(r); }
blockers.push([4, 54, 10]);
// Findel airport: runway, terminal, tower, a plane
const RW = { x: 172, z: -34, len: 120, ry: 0.32 };
{
  const rw = box(RW.len, 0.12, 9, '#6f7479', RW.x, 0.05, RW.z, RW.ry); rw.castShadow = false;
  for (let i = -5; i <= 5; i++) {
    const dx = Math.cos(RW.ry) * i * 10, dz = -Math.sin(RW.ry) * i * 10;
    box(4, 0.14, 0.5, '#f4f6f8', RW.x + dx, 0.06, RW.z + dz, RW.ry).castShadow = false;
  }
  for (let i = -6; i <= 6; i++) blockers.push([RW.x + Math.cos(RW.ry) * i * 10, RW.z - Math.sin(RW.ry) * i * 10, 9]);
  box(24, 4.5, 8, glowMat('#cfdde4'), 150, 0, 12, 0.32); blockers.push([150, 12, 14]);
  const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 11, 8), mat('#eceef0')); tw.position.set(164, 5.5, 3); tw.castShadow = true; scene.add(tw);
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 1.6, 2, 8), mat('#5f8aa6')); cab.position.set(164, 12, 3); scene.add(cab);
  blockers.push([164, 3, 4]);
}
const plane = new THREE.Group();
{
  const white = mat('#f7f8f9'), tailM = mat('#00a3e0');
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.6, 9, 8), white); fus.rotation.z = Math.PI / 2;
  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.2, 10), white);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.2), tailM); tail.position.set(-4, 1.1, 0);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.15, 4), white); stab.position.set(-4, 0.3, 0);
  for (const m of [fus, wing, tail, stab]) { m.castShadow = true; plane.add(m); }
  scene.add(plane);
}
// valley quarters get a caption
landmarks.push([27, -6, 2, 'Gronn', 'Grund · lower town'], [29, -6, -46, 'Pafendall', 'Pfaffenthal']);

// ---------------------------------------------------------------- stops
const stopObjs = {};
const platformMat = mat('#f4f5f2');
for (const [key, st] of Object.entries(S.STOPS)) {
  const [x, z] = st.pos;
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.6, 0.5, 20), platformMat);
  plat.position.y = 0.45; plat.receiveShadow = plat.castShadow = true; g.add(plat);
  const ringMat = new THREE.MeshBasicMaterial({ color: '#2fa67a', transparent: true, opacity: 0.5, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(5, 6.2, 32), ringMat);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.4; g.add(ring);
  const pMat = mat('#2fa67a', { flatShading: false, emissive: new THREE.Color('#000'), roughness: 0.6 });
  const pillarGeo = new THREE.CylinderGeometry(1.5, 1.5, 1, 18); pillarGeo.translate(0, 0.5, 0);
  const pillar = new THREE.Mesh(pillarGeo, pMat); pillar.position.y = 0.7; pillar.castShadow = true; g.add(pillar);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 0.35, 18), mat('#ffffff', { flatShading: false }));
  g.add(cap);
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 18, 8), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = 8; hit.userData.stop = key; g.add(hit);
  scene.add(g);
  blockers.push([x, z, 7.5]);
  const label = document.createElement('div');
  label.className = 'slabel';
  label.innerHTML = `<i></i><span><b>${st.lb}</b>${st.lb !== st.name ? `<small>${st.name}</small>` : ''}</span>`;
  $('labels').appendChild(label);
  stopObjs[key] = { group: g, pillar, pMat, cap, ring, ringMat, hit, label, dot: label.querySelector('i'), h: 1 };
}
const hitMeshes = Object.values(stopObjs).map(o => o.hit);
const landmarkEls = landmarks.map(([x, y, z, t, sub]) => {
  const el = document.createElement('div'); el.className = 'llabel'; el.innerHTML = `${t}<small>${sub}</small>`;
  $('labels').appendChild(el); return { el, p: new THREE.Vector3(x, y, z) };
});

// ---------------------------------------------------------------- buildings (instanced)
// Pastel façades under dark slate roofs in the old quarters; glass on Kirchberg.
const DISTRICTS = [
  { c: [0, -8], r: 26, n: 280, type: 'old' }, { c: [8, 48], r: 22, n: 170, type: 'mid' },
  { c: [66, -38], r: 32, n: 110, type: 'tower' }, { c: [-34, 88], r: 20, n: 80, type: 'office' },
  { c: [-12, -56], r: 20, n: 110, type: 'house' }, { c: [-64, 10], r: 20, n: 100, type: 'house' },
  { c: [64, 94], r: 18, n: 90, type: 'house' }, { c: [-30, 42], r: 16, n: 80, type: 'mid' },
  { c: [100, -40], r: 14, n: 30, type: 'office' },
  { c: [27, 2], r: 12, n: 60, type: 'old', valley: true }, { c: [29, -44], r: 12, n: 45, type: 'old', valley: true },
  { c: [38, 40], r: 10, n: 30, type: 'house', valley: true },
];
const PASTEL = ['#f3ead8', '#efe0bd', '#f0d6c8', '#d9e6d6', '#f3e6a9', '#f7f4ec', '#e9d4b5', '#dfe3ea'];
const SLATES = ['#46525e', '#3d4853', '#55616c', '#4b5560', '#5d6873'];
const TYPES = {
  old: { w: [2.2, 3.6], h: [2.8, 6], roof: [2, 3.2], walls: PASTEL, roofs: SLATES },
  house: { w: [2, 3], h: [1.8, 3], roof: [1.5, 2.2], walls: PASTEL, roofs: SLATES },
  mid: { w: [3, 5], h: [4, 9], walls: ['#ece4d6', '#e1d6c3', '#f2ece2', '#d6dde3', '#e8dcc4'] },
  tower: { w: [4, 8], h: [8, 28], walls: ['#a9bccb', '#c4d0d8', '#8fa6b8', '#e3e8eb', '#b7c7d1', '#f2f3f4'] },
  office: { w: [4, 7], h: [5, 14], walls: ['#d7dde0', '#c2ccd2', '#e8e6e0', '#ccd6da'] },
};
const placed = [];
const boxes = [], roofs = [];
for (const D of DISTRICTS) {
  const T = TYPES[D.type];
  let tries = 0, made = 0;
  while (made < D.n && tries++ < D.n * 14) {
    const ang = rand() * Math.PI * 2, r = Math.sqrt(rand()) * D.r;
    const x = D.c[0] + Math.cos(ang) * r, z = D.c[1] + Math.sin(ang) * r;
    const w = lerp(T.w[0], T.w[1], rand()), d = lerp(T.w[0], T.w[1], rand());
    const rad = Math.max(w, d) * 0.62;
    // plateau buildings need flat plateau; valley ones need the flat valley floor
    if (D.valley ? !flatAround(x, z, rad, -9.2, -8.4) : !flatAround(x, z, rad, -0.25, 1)) continue;
    if (!clear(x, z, rad)) continue;
    if (placed.some(([px, pz, pr]) => Math.hypot(px - x, pz - z) < pr + rad + 0.5)) continue;
    const k = 1 - r / D.r * 0.5;
    const h = lerp(T.h[0], T.h[1], rand() * k + (1 - k) * 0.1);
    const ry = (rand() - 0.5) * 0.5 + (D.type === 'tower' ? 0.3 : 0);
    const y = heightAt(x, z);
    placed.push([x, z, rad]);
    boxes.push({ x, z, y, w, d, h, ry, color: pick(T.walls) });
    if (T.roofs) roofs.push({ x, z, w: w * 1.04, d: d * 1.04, h: lerp(T.roof[0], T.roof[1], rand()), y: y + h, ry, color: pick(T.roofs) });
    made++;
  }
}
for (const [x, z, r] of placed) blockers.push([x, z, r]);
const buildingMat = glowMat('#ffffff');
function instanced(geo, material, items, place) {
  const im = new THREE.InstancedMesh(geo, material, items.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  items.forEach((it, i) => {
    place(it, p, s); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.ry || 0);
    m4.compose(p, q, s); im.setMatrixAt(i, m4); im.setColorAt(i, c.set(it.color));
  });
  im.castShadow = im.receiveShadow = true;
  scene.add(im);
  return im;
}
{
  const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0, 0.5, 0);
  instanced(bg, buildingMat, boxes, (it, p, s) => { p.set(it.x, it.y, it.z); s.set(it.w, it.h, it.d); });
  const rg = new THREE.ConeGeometry(0.72, 1, 4); rg.rotateY(Math.PI / 4); rg.translate(0, 0.5, 0);
  instanced(rg, mat('#ffffff'), roofs, (it, p, s) => { p.set(it.x, it.y, it.z); s.set(it.w, it.h, it.d); });
}

// ---------------------------------------------------------------- trees (instanced)
// The gorges are wooded, as they are in the real city.
{
  const trees = [];
  let tries = 0;
  while (trees.length < 1900 && tries++ < 40000) {
    const x = (rand() - 0.5) * 580, z = (rand() - 0.5) * 500;
    const h = heightAt(x, z);
    const inGorge = h < -0.6;
    const p = inGorge ? 0.95 : rural(x, z) ? 0.2 : 0.1;
    if (rand() > p) continue;
    const s = inGorge ? 1.5 + rand() * 1.5 : 1.2 + rand() * 1.2;
    if (!clear(x, z, s * 0.7)) continue;
    trees.push({ x, z, y: h, s, ry: rand() * 6, color: pick(inGorge ? ['#5e8a40', '#4f7d38', '#6f9a4a', '#3f6e33', '#78a052'] : ['#7fa65a', '#6f9a4a', '#8fb36a', '#5e8a40', '#9cbc6f']) });
  }
  const crown = new THREE.IcosahedronGeometry(1, 0); crown.translate(0, 1.9, 0);
  const trunk = new THREE.CylinderGeometry(0.18, 0.25, 1.3, 5); trunk.translate(0, 0.65, 0);
  instanced(crown, mat('#ffffff'), trees, (it, p, s) => { p.set(it.x, it.y, it.z); s.set(it.s, it.s * 1.05, it.s); });
  instanced(trunk, mat('#6b4f37'), trees.map(t => ({ ...t, color: '#6b4f37' })), (it, p, s) => { p.set(it.x, it.y, it.z); s.set(it.s, it.s, it.s); });
}

// ---------------------------------------------------------------- clouds
const clouds = [];
{
  const cm = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, transparent: true, opacity: 0, depthWrite: false });
  var cloudMat = cm;
  for (let i = 0; i < 11; i++) {
    const g = new THREE.Group();
    const n = 3 + Math.floor(rand() * 3);
    for (let k = 0; k < n; k++) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), cm);
      puff.scale.set(6 + rand() * 5, 3 + rand() * 2, 5 + rand() * 4);
      puff.position.set((k - n / 2) * 7 + rand() * 3, rand() * 2, (rand() - 0.5) * 6);
      puff.castShadow = true; g.add(puff);
    }
    g.position.set((rand() - 0.5) * 640, 118 + rand() * 22, (rand() - 0.5) * 480);
    g.userData.speed = 2 + rand() * 2.5;
    scene.add(g); clouds.push(g);
  }
}

// ---------------------------------------------------------------- vehicles
function bitrev(i, bits) { let r = 0; for (let b = 0; b < bits; b++) { r = (r << 1) | (i & 1); i >>= 1; } return r; }
const SLOT_BITS = 6, SLOTS = 1 << SLOT_BITS;
const windowMat = mat('#24323f', { roughness: 0.3, emissive: new THREE.Color('#ffd58a'), emissiveIntensity: 0 });
nightGlow.push(windowMat);
for (const lo of Object.values(lineObjs)) {
  const { line } = lo;
  const tram = line.mode === 'tram';
  // trams: white with a coloured skirt; buses: coloured with a white roof
  lo.bodyMat = mat(tram ? '#f5f7f8' : line.color, { transparent: true, opacity: 1 });
  lo.roofMat = mat(tram ? line.color : '#f5f7f8', { transparent: true, opacity: 1 });
  const maxVeh = Math.max(...S.PLANS.map((_, i) => Math.max(...sim(i, 0.3).lines[line.id].vehicles)));
  const n = Math.min(SLOTS, maxVeh + 1);
  const L = tram ? 4.6 : 4.2;
  const cars = tram ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const v = { phase: bitrev(i, SLOT_BITS) / SLOTS, scale: 0, cars: [] };
    for (let c = 0; c < cars; c++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(L, 1.45, 1.75), lo.bodyMat); body.position.y = 1.05;
      const win = new THREE.Mesh(new THREE.BoxGeometry(L * 0.92, 0.5, 1.8), windowMat); win.position.y = 1.35;
      const accent = tram
        ? new THREE.Mesh(new THREE.BoxGeometry(L * 1.0, 0.35, 1.8), lo.roofMat)
        : new THREE.Mesh(new THREE.BoxGeometry(L * 0.96, 0.25, 1.6), lo.roofMat);
      accent.position.y = tram ? 0.55 : 1.9;
      for (const m of [body, win, accent]) { m.castShadow = true; g.add(m); }
      if (tram) { const pan = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.15), mat('#3e4a55')); pan.position.y = 2.0; g.add(pan); }
      g.visible = false; scene.add(g); v.cars.push(g);
    }
    lo.vehicles.push(v);
  }
  lo.carLen = L + 0.35;
}
const tmpP = new THREE.Vector3(), tmpT = new THREE.Vector3();
function placeCar(g, lo, u) {
  const s = u < 0.5 ? u * 2 : 2 - u * 2;
  const dir = u < 0.5 ? 1 : -1;
  const ss = clamp(s, 0.0005, 0.9995);
  lo.curve.getPointAt(ss, tmpP); lo.curve.getTangentAt(ss, tmpT);
  const side = 1.05 * dir;
  g.position.set(tmpP.x - tmpT.z * side, 0.25, tmpP.z + tmpT.x * side);
  g.rotation.y = Math.atan2(-tmpT.z * dir, tmpT.x * dir);
}


// ---------------------------------------------------------------- UI: chips, line bars, gauges, hour bars
const chips = $('chips');
chips.innerHTML = `<button data-f="all" class="on">All lines</button>` +
  S.LINES.map(l => `<button data-f="${l.id}"><i style="background:${l.color}">${l.id}</i>${l.name.split(' · ')[1] || 'Tram'}</button>`).join('');
chips.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setFilter(b.dataset.f); });

$('lineBars').innerHTML = S.LINES.map(l => `<div class="lbar" data-l="${l.id}"><div class="row"><b><i style="background:${l.color}">${l.id}</i>${l.name.split(' · ')[1] || 'Tram'}</b><span>–</span></div><div class="track"><div></div></div></div>`).join('');
$('hourBars').innerHTML = Array.from({ length: 24 }, () => '<div></div>').join('');
const GAUGES = ['gare', 'hamilius', 'kirchberg', 'findel'];
const C = 2 * Math.PI * 22;
$('gauges').innerHTML = GAUGES.map(k => `<button data-s="${k}"><svg viewBox="0 0 58 58"><circle cx="29" cy="29" r="22" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="5"/><circle class="arc" cx="29" cy="29" r="22" fill="none" stroke="#2fa67a" stroke-width="5" stroke-linecap="butt" stroke-dasharray="0 ${C}" transform="rotate(-90 29 29)"/><text x="29" y="33" text-anchor="middle" font-size="12" font-weight="600" fill="#f6efe4" font-family="Barlow Semi Condensed">0%</text></svg><div class="gl">${S.STOPS[k].lb}</div><div class="gs">–</div></button>`).join('');
$('gauges').addEventListener('click', e => { const b = e.target.closest('button'); if (b) flyToStop(b.dataset.s); });

// ---------------------------------------------------------------- timeline strip
const strip = $('stripCanvas');
function drawStrip() {
  const w = strip.clientWidth, dpr = Math.min(devicePixelRatio, 2);
  strip.width = w * dpr; strip.height = 16 * dpr;
  const x = strip.getContext('2d'); x.scale(dpr, dpr);
  const s = applied();
  const lf = state.filter === 'all' ? s.network.lf : s.lines[state.filter].lf;
  const cw = w / S.HOURS;
  for (let t = 0; t < S.HOURS; t++) {
    x.fillStyle = STATUS_COLOR[S.loadStatus(lf[t]).key];
    x.globalAlpha = lf[t] >= 8 ? 0.35 : 0.95;
    x.fillRect(t * cw, 0, Math.ceil(cw) + 0.5, 16);
  }
  x.globalAlpha = 1; x.fillStyle = 'rgba(19,32,45,.95)';
  for (let d = 1; d < 7; d++) x.fillRect(d * 24 * cw - 1, 0, 2, 16);
}
let dragging = false;
const stripWrap = $('strip');
function scrubFrom(e) { const r = strip.getBoundingClientRect(); setTime(clamp((e.clientX - r.left) / r.width, 0, 0.9999) * S.HOURS); }
stripWrap.addEventListener('pointerdown', e => { dragging = true; stripWrap.setPointerCapture(e.pointerId); scrubFrom(e); });
stripWrap.addEventListener('pointermove', e => { if (dragging) scrubFrom(e); });
stripWrap.addEventListener('pointerup', () => { dragging = false; });

// ---------------------------------------------------------------- controls wiring
function setTime(t) { state.t = clamp(t, 0, S.HOURS - 0.001); $('timeRange').value = state.t; }
function setPlaying(p) {
  state.playing = p;
  const icon = p ? '<svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="1" width="3" height="10"/><rect x="7" y="1" width="3" height="10"/></svg>'
    : '<svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor"><path d="M2 1l9 5-9 5z"/></svg>';
  $('playBtn2').innerHTML = icon;
  $('playBtn').innerHTML = icon + `<span>${p ? 'Pause' : 'Play the week'}</span>`;
}
$('playBtn').onclick = $('playBtn2').onclick = () => { if (!state.playing && state.t > S.HOURS - 0.05) setTime(0); setPlaying(!state.playing); };
$('restartBtn').onclick = () => { setTime(0); setPlaying(true); };
$('timeRange').oninput = e => { state.t = +e.target.value; };
$('speedBtn').onclick = () => { state.speedIdx = (state.speedIdx + 1) % SPEEDS.length; $('speedBtn').textContent = SPEEDS[state.speedIdx] + '×'; };
$('resetView').onclick = () => { setView('3d'); flyTo(HOME.target, HOME.target.clone().add(HOME.offset)); };
window.addEventListener('keydown', e => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); $('playBtn2').click(); } });

$('planPrev').onclick = () => setPreview((state.previewIdx + S.PLANS.length - 1) % S.PLANS.length);
$('planNext').onclick = () => setPreview((state.previewIdx + 1) % S.PLANS.length);
$('growDown').onclick = () => setGrowth(Math.max(0, +(state.growth - 0.05).toFixed(2)));
$('growUp').onclick = () => setGrowth(Math.min(0.3, +(state.growth + 0.05).toFixed(2)));
$('applyBtn').onclick = () => { state.appliedIdx = state.previewIdx; onPlanChange(); if (window.goatcounter?.count) window.goatcounter.count({ path: 'twin-apply-' + S.PLANS[state.appliedIdx].id, title: 'Transit twin: apply plan', event: true }); };
function setPreview(i) { state.previewIdx = i; renderDecision(); }
function setGrowth(g) { state.growth = g; onPlanChange(); }
function onPlanChange() { renderDecision(); drawStrip(); renderAnalytics(); }
function setFilter(f) {
  state.filter = f;
  chips.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.f === f));
  for (const lo of Object.values(lineObjs)) {
    const on = f === 'all' || f === lo.line.id;
    lo.bodyMat.opacity = lo.roofMat.opacity = on ? 1 : 0.12;
    lo.stripeMat.opacity = on ? 0.9 : 0.15;
  }
  for (const [k, o] of Object.entries(stopObjs)) {
    const on = f === 'all' || S.STOP_LINES[k].includes(f);
    o.group.visible = true; o.pMat.opacity = on ? 1 : 0.2; o.pMat.transparent = !on; o.label.style.opacity = on ? 1 : 0.25;
  }
  drawStrip(); renderAnalytics();
}

// tabs
const PANELS = { overview: ['overview', 'back'], operations: ['left', 'decision', 'progress', 'stations', 'chips', 'legend'], analytics: ['left', 'chips', 'legend', 'analytics'] };
const ALL_PANELS = ['overview', 'back', 'left', 'decision', 'progress', 'stations', 'chips', 'legend', 'analytics'];
function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  for (const id of ALL_PANELS) $(id).classList.toggle('hidden', !PANELS[tab].includes(id));
  controls.autoRotate = tab === 'overview';
  if (tab === 'overview') flyTo(HOME.target, HOME.target.clone().add(new THREE.Vector3(-150, 210, 260)));
  if (tab === 'analytics') renderAnalytics();
  if (tab === 'operations') requestAnimationFrame(drawStrip);
}
document.querySelectorAll('#tabs button').forEach(b => (b.onclick = () => setTab(b.dataset.tab)));
document.querySelectorAll('[data-goto]').forEach(b => (b.onclick = () => setTab(b.dataset.goto)));

// view controls
let flight = null;
function flyTo(target, pos, dur = 1.3) {
  flight = { t: 0, dur, fromT: controls.target.clone(), toT: target.clone(), fromP: camera.position.clone(), toP: pos.clone() };
}
function flyToStop(key) {
  const [x, z] = S.STOPS[key].pos;
  const tgt = new THREE.Vector3(x, 0, z);
  const pos = state.view === 'top' ? tgt.clone().add(new THREE.Vector3(0, 140, 0.1)) : tgt.clone().add(new THREE.Vector3(-22, 58, 72));
  controls.autoRotate = false;
  flyTo(tgt, pos);
  document.querySelectorAll('#gauges button').forEach(b => b.classList.toggle('on', b.dataset.s === key));
}
function setView(v) {
  state.view = v;
  $('v3d').classList.toggle('on', v === '3d'); $('vTop').classList.toggle('on', v === 'top');
  const tgt = controls.target.clone();
  if (v === 'top') { controls.maxPolarAngle = 0.0001; flyTo(tgt, tgt.clone().add(new THREE.Vector3(0, 420, 0.1))); }
  else { controls.maxPolarAngle = 1.28; flyTo(tgt, tgt.clone().add(HOME.offset)); }
}
$('v3d').onclick = () => setView('3d');
$('vTop').onclick = () => setView('top');
function zoom(f) { const off = camera.position.clone().sub(controls.target).multiplyScalar(f); if (off.length() < controls.minDistance || off.length() > controls.maxDistance) return; flyTo(controls.target, controls.target.clone().add(off), 0.5); }
$('zIn').onclick = () => zoom(0.75);
$('zOut').onclick = () => zoom(1.33);
controls.addEventListener('start', () => { flight = null; if (state.tab !== 'overview') controls.autoRotate = false; });

// hover + click on stops
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
let lastPointer = null, downAt = null;
renderer.domElement.addEventListener('pointermove', e => { lastPointer = e; });
renderer.domElement.addEventListener('pointerleave', () => { lastPointer = null; state.hoverStop = null; $('tip').classList.remove('show'); });
renderer.domElement.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', e => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  const k = pickStop(e); if (k) flyToStop(k);
});
function pickStop(e) {
  const r = renderer.domElement.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(hitMeshes, false)[0];
  return hit ? hit.object.userData.stop : null;
}

// ---------------------------------------------------------------- render: panels
function renderDecision() {
  const p = S.PLANS[state.previewIdx];
  const s = sim(state.previewIdx), base = applied();
  $('planName').textContent = p.name;
  $('planBlurb').textContent = p.blurb;
  $('growVal').textContent = '+' + Math.round(state.growth * 100) + '%';
  const T = s.totals, B = base.totals;
  $('scoreVal').textContent = T.score.toFixed(1);
  const d = T.score - B.score;
  const dp = $('scoreDelta');
  dp.textContent = (d >= 0 ? '+' : '') + d.toFixed(1) + ' pts';
  dp.className = 'pill ' + (Math.abs(d) < 0.05 ? 'dim' : d > 0 ? 'green' : 'red');
  const dc = T.cost - B.cost;
  const crowdPct = Math.round((1 - T.comfort) * 100);
  $('scoreFacts').innerHTML = `<b>${fmt(T.served)}</b> trips · <b>${fmt(T.lost)}</b> left behind<br>avg wait <b>${T.avgWait.toFixed(1)} min</b> · crowded <b>${crowdPct}%</b> of service hours<br>running cost <b>€${fmt(T.cost)}</b>/week` +
    (Math.abs(dc) > 500 ? ` <span style="color:${dc > 0 ? 'var(--rust)' : '#4c7330'}">(${dc > 0 ? '+' : '−'}€${fmt(Math.abs(dc))})</span>` : '');
  const same = state.previewIdx === state.appliedIdx;
  $('applyBtn').disabled = same;
  $('applyBtn').textContent = same ? 'Plan applied ✓' : 'Apply this plan';
  $('progTitle').textContent = 'Week so far · ' + S.PLANS[state.appliedIdx].name.toLowerCase();
  $('progPill').textContent = fmtInt(base.totals.departures / 7) + ' departures/day';
}

let lastHourKey = '';
function renderPanels() {
  const s = applied(), t = state.t, ti = Math.floor(t), d = Math.floor(t / 24), h = t % 24, hi = Math.floor(h);
  const f = state.filter;
  const src = f === 'all' ? s.network : s.lines[f];
  const dem = at(src.demand, t), cap = at(src.cap, t);
  const lineName = f === 'all' ? 'the network' : S.LINES.find(l => l.id === f).name;
  $('loadTitle').textContent = 'Riders on ' + lineName;
  $('loadHour').textContent = `${S.DAY_LB_SHORT[d]} ${pad(hi)}:${pad(Math.floor((h % 1) * 60))}`;
  $('ridersNow').innerHTML = `${fmtInt(dem)}<small>/hour</small>`;
  const lf = cap ? dem / cap : dem > 0 ? 9 : 0;
  const st = S.loadStatus(lf);
  const cp = $('capPill');
  cp.textContent = cap ? `${Math.round(lf * 100)}% of seats` : 'no service';
  cp.className = 'pill ' + (st.key === 'over' || st.key === 'none' ? 'red' : st.key === 'flow' ? 'green' : '');

  // hour bars for today
  const bars = $('hourBars').children;
  for (let k = 0; k < 24; k++) {
    const tt = d * 24 + k;
    const l = src.cap[tt] ? src.demand[tt] / src.cap[tt] : src.demand[tt] > 0 ? 9 : 0;
    const b = bars[k];
    b.style.height = (l >= 8 ? 8 : clamp(l / 1.3, 0.06, 1) * 100) + '%';
    b.style.background = STATUS_COLOR[S.loadStatus(l).key];
    b.className = k === hi ? 'now' : '';
    b.title = `${pad(k)}:00 · ${l >= 8 ? 'no service' : Math.round(l * 100) + '% of seats'}`;
  }

  const veh = f === 'all' ? at(s.network.vehicles, t) : at(s.lines[f].vehicles, t);
  $('vehNow').textContent = Math.round(veh);
  $('tramNow').textContent = f === 'all' ? `${Math.round(at(s.network.trams, t))} trams · ${Math.round(veh - at(s.network.trams, t))} buses` : `every ${s.lines[f].headway[ti] || '–'} min`;
  let waiting = 0;
  for (const k of Object.keys(S.STOPS)) if (f === 'all' || S.STOP_LINES[k].includes(f)) waiting += stopCrowdAt(k, t);
  $('waitNow').textContent = fmtInt(waiting);
  let wsum = 0, wden = 0;
  for (const l of S.LINES) if (f === 'all' || f === l.id) { const a = s.lines[l.id]; if (a.headway[ti]) { wsum += a.wait[ti] * a.demand[ti]; wden += a.demand[ti]; } }
  $('waitMin').textContent = wden ? `avg wait ${(wsum / wden).toFixed(1)} min` : 'no service now';

  for (const el of $('lineBars').children) {
    const a = s.lines[el.dataset.l];
    const l = at(a.lf, t);
    const ls = S.loadStatus(l >= 8 ? 9 : l);
    el.querySelector('span').textContent = l >= 8 ? 'no service' : `${Math.round(l * 100)}% · ${ls.label}`;
    const bar = el.querySelector('.track div');
    bar.style.width = (l >= 8 ? 0 : clamp(l / 1.5, 0.02, 1) * 100) + '%';
    bar.style.background = STATUS_COLOR[ls.key];
    el.style.opacity = f === 'all' || f === el.dataset.l ? 1 : 0.4;
  }

  $('clockDay').textContent = S.DAY_LB[d];
  $('clockEn').textContent = S.DAY_LONG[d];
  const period = S.periodLabel(d, hi);
  $('periodPill').textContent = period;
  $('timeText').innerHTML = `${S.DAY_LB[d]} ${pad(hi)}:${pad(Math.floor((h % 1) * 60))} <span>· ${period.toLowerCase()}</span>`;
  if (!dragging && document.activeElement !== $('timeRange')) $('timeRange').value = t;

  // week counters
  const served = lerp(s.cum.served[ti], s.cum.served[ti + 1], t - ti);
  const lost = lerp(s.cum.lost[ti], s.cum.lost[ti + 1], t - ti);
  $('sTrips').textContent = fmtInt(served);
  $('sLost').textContent = fmtInt(lost);
  $('sCo2').innerHTML = `${fmtInt(S.co2Tonnes(served))}<small>t</small>`;
  $('sCars').textContent = fmtInt(served * S.CAR_SHARE);
  $('stripThumb').style.left = (t / S.HOURS) * 100 + '%';

  // gauges
  document.querySelectorAll('#gauges button').forEach(b => {
    const k = b.dataset.s, l = stationLoadAt(k, t);
    const ls = anyService(k, ti) ? S.loadStatus(l) : { key: 'none' };
    const arc = b.querySelector('.arc');
    arc.setAttribute('stroke-dasharray', `${ls.key === 'none' ? C : clamp(l / 1.5, 0, 1) * C} ${C}`);
    arc.setAttribute('stroke', STATUS_COLOR[ls.key]);
    b.querySelector('text').textContent = l >= 1.99 && !anyService(k, ti) ? '–' : Math.round(l * 100) + '%';
    b.querySelector('.gs').textContent = `${fmtInt(stopCrowdAt(k, t))} waiting`;
  });

  const hourKey = d + '|' + state.appliedIdx + '|' + state.growth + '|' + state.filter;
  if (hourKey !== lastHourKey && state.tab === 'analytics') { lastHourKey = hourKey; renderAnalytics(); }
}
function anyService(k, ti) { return S.STOP_LINES[k].some(id => applied().lines[id].headway[ti]); }
function stopCrowdAt(k, t) { const s = applied(), i = Math.min(Math.floor(t), S.HOURS - 1), j = Math.min(i + 1, S.HOURS - 1); return lerp(S.stopCrowd(s, k, i), S.stopCrowd(s, k, j), t - Math.floor(t)); }
function stationLoadAt(k, t) { const s = applied(), i = Math.min(Math.floor(t), S.HOURS - 1), j = Math.min(i + 1, S.HOURS - 1); return lerp(S.stationLoad(s, k, i), S.stationLoad(s, k, j), t - Math.floor(t)); }

function renderAnalytics() {
  if (state.tab !== 'analytics') return;
  const s = applied(), d = Math.floor(state.t / 24), f = state.filter;
  const src = f === 'all' ? s.network : s.lines[f];
  const name = f === 'all' ? 'every line combined' : S.LINES.find(l => l.id === f).name;
  $('chartTitle').textContent = `Riders vs seats · ${S.DAY_LB[d]} (${S.DAY_LONG[d]})`;
  $('chartSub').textContent = `${name[0].toUpperCase() + name.slice(1)}, hour by hour, under "${S.PLANS[state.appliedIdx].name.toLowerCase()}".`;
  const W = 520, H = 200, padL = 34, padB = 20, padT = 8;
  let max = 1;
  for (let k = 0; k < 24; k++) max = Math.max(max, src.demand[d * 24 + k], src.cap[d * 24 + k]);
  max *= 1.08;
  const y = v => padT + (H - padB - padT) * (1 - v / max);
  const bw = (W - padL - 6) / 24;
  let svg = '';
  for (let g = 0; g <= 4; g++) {
    const v = (max / 4) * g;
    svg += `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(0,0,0,.07)"/><text x="${padL - 5}" y="${y(v) + 3}" font-size="9" text-anchor="end" fill="#8b99a8" font-family="Barlow">${fmt(v)}</text>`;
  }
  let capPath = '';
  for (let k = 0; k < 24; k++) {
    const tt = d * 24 + k, x0 = padL + k * bw;
    svg += `<rect x="${x0 + 1.5}" y="${y(src.demand[tt])}" width="${bw - 3}" height="${y(0) - y(src.demand[tt])}" rx="1.5" fill="#00a3e0" opacity=".85"/>`;
    if (src.lost[tt] > 1) svg += `<rect x="${x0 + 1.5}" y="${y(src.lost[tt])}" width="${bw - 3}" height="${y(0) - y(src.lost[tt])}" rx="1.5" fill="#ef3340"/>`;
    capPath += `${k ? 'L' : 'M'}${x0},${y(src.cap[tt])} L${x0 + bw},${y(src.cap[tt])} `;
    if (k % 3 === 0) svg += `<text x="${x0 + bw / 2}" y="${H - 6}" font-size="9" text-anchor="middle" fill="#8b99a8" font-family="JetBrains Mono">${pad(k)}</text>`;
  }
  svg += `<path d="${capPath}" fill="none" stroke="#13202d" stroke-width="2"/>`;
  const nowX = padL + (state.t % 24) * bw;
  svg += `<line x1="${nowX}" x2="${nowX}" y1="${padT}" y2="${H - padB}" stroke="#13202d" stroke-dasharray="3 3" opacity=".5"/>`;
  $('chart').innerHTML = svg;

  // plan comparison
  const sims = S.PLANS.map((_, i) => sim(i));
  const base = sims[0].totals;
  const best = sims.reduce((b, x, i) => (x.totals.score > sims[b].totals.score ? i : b), 0);
  $('tableSub').textContent = `One week each, at +${Math.round(state.growth * 100)}% demand growth. Green row = best score. Click a row to load it into the decision panel.`;
  let html = '<tr><th>Decision</th><th>Score</th><th>Trips</th><th>Left behind</th><th>Avg wait</th><th>Cost/wk</th><th>€ per extra trip</th></tr>';
  sims.forEach((x, i) => {
    const T = x.totals;
    const dTrips = T.served - base.served, dCost = T.cost - base.cost;
    let per = '–';
    if (i && dTrips > 100 && dCost > 0) per = '€' + (dCost / dTrips).toFixed(2);
    else if (i && dTrips < 0) per = `<span class="down">${fmt(dTrips)} trips</span>`;
    const ds = T.score - base.score;
    html += `<tr data-i="${i}" class="${i === best ? 'best' : ''} ${i === state.appliedIdx ? 'cur' : ''}" style="cursor:pointer"><td>${S.PLANS[i].name}${i === state.appliedIdx ? ' ·  applied' : ''}</td><td>${T.score.toFixed(1)} ${i ? `<span class="${ds >= 0 ? 'up' : 'down'}">${ds >= 0 ? '+' : ''}${ds.toFixed(1)}</span>` : ''}</td><td>${fmt(T.served)}</td><td>${fmt(T.lost)}</td><td>${T.avgWait.toFixed(1)}m</td><td>€${fmt(T.cost)}</td><td>${per}</td></tr>`;
  });
  $('planTable').innerHTML = html;
}
$('planTable').addEventListener('click', e => { const r = e.target.closest('tr[data-i]'); if (r) { setPreview(+r.dataset.i); setTab('operations'); } });

// ---------------------------------------------------------------- render: 3D frame
const bgDay = new THREE.Color('#dfe8ee'), bgDusk = new THREE.Color('#f2c4a6'), bgNight = new THREE.Color('#142033');
const bg = new THREE.Color();
const proj = new THREE.Vector3();
function updateWorld(dt) {
  const s = applied(), t = state.t, h = t % 24;
  // daylight
  const sunUp = Math.sin(Math.PI * (h - 5.5) / 15);
  const day = smooth(-0.12, 0.35, sunUp);
  const dusk = 4 * day * (1 - day);
  bg.copy(bgNight).lerp(bgDay, day).lerp(bgDusk, dusk * 0.45);
  scene.background = bg; scene.fog.color.copy(bg);
  hemi.intensity = 0.35 + 0.85 * day;
  hemi.color.set(day > 0.5 ? '#eaf2ff' : '#a9b9ff');
  sun.intensity = 0.12 + 1.9 * day;
  sun.color.set('#fff0d8').lerp(new THREE.Color('#ffb070'), dusk * 0.6);
  const ang = Math.PI * clamp((h - 5) / 16, 0, 1);
  sun.position.set(30 - Math.cos(ang) * 220, 60 + Math.sin(ang) * 220, 150);
  for (const m of nightGlow) m.emissiveIntensity = (1 - day) * (m === windowMat ? 0.9 : 0.09);
  for (const c of clouds) {
    c.position.x += dt * c.userData.speed * (state.playing ? 1 + 0.3 * SPEEDS[state.speedIdx] : 1);
    if (c.position.x > 340) c.position.x = -340;
  }
  // clouds always cast drifting shadows; they are only drawn in the wide overview
  cloudMat.opacity = lerp(cloudMat.opacity, state.tab === 'overview' && state.view === '3d' ? 0.8 : 0, clamp(dt * 2, 0, 1));
  cloudMat.color.set(day > 0.3 ? '#ffffff' : '#6d7a8c');

  // stops
  for (const [k, o] of Object.entries(stopObjs)) {
    const crowd = stopCrowdAt(k, t);
    const target = 0.4 + Math.sqrt(crowd) * 0.42;
    o.h = lerp(o.h, Math.min(target, 22), clamp(dt * 3, 0, 1));
    o.pillar.scale.y = o.h;
    o.cap.position.y = 0.7 + o.h + 0.17;
    const l = stationLoadAt(k, t);
    const ls = anyService(k, Math.floor(t)) ? S.loadStatus(l) : { key: 'none' };
    o.pMat.color.set(STATUS_COLOR[ls.key]);
    o.pMat.emissive.set(STATUS_COLOR[ls.key]); o.pMat.emissiveIntensity = (1 - day) * 0.5;
    o.ringMat.color.set(STATUS_COLOR[ls.key]);
    const pulse = ls.key === 'over' ? 0.5 + 0.35 * Math.sin(state.visTime * 5) : 0.45;
    o.ringMat.opacity = pulse;
    o.ring.scale.setScalar(ls.key === 'over' ? 1 + 0.12 * Math.sin(state.visTime * 5) : 1);
    o.dot.style.background = STATUS_COLOR[ls.key];
  }

  // vehicles
  for (const lo of Object.values(lineObjs)) {
    const a = s.lines[lo.line.id];
    const want = Math.round(at(a.vehicles, t));
    const loopSec = lo.line.roundTripMin * 0.6;
    const base = state.visTime / loopSec;
    lo.vehicles.forEach((v, i) => {
      const target = i < want ? 1 : 0;
      v.scale = lerp(v.scale, target, clamp(dt * 3, 0, 1));
      const vis = v.scale > 0.02;
      const u = (base + v.phase) % 1;
      v.cars.forEach((g, c) => {
        g.visible = vis;
        if (!vis) return;
        // trailing cars sit one car-length behind along the route
        const back = (c * lo.carLen) / (2 * lo.length);
        placeCar(g, lo, (u - back + 1) % 1);
        g.scale.setScalar(v.scale);
      });
    });
  }

  // plane: rolls and takes off every ~30 s
  const pp = (state.visTime % 30) / 30;
  if (pp < 0.45) {
    const k = pp / 0.45;
    const along = -RW.len / 2 + k * RW.len * 1.6;
    const lift = k > 0.45 ? Math.pow((k - 0.45) * 2.2, 2) * 26 : 0;
    plane.visible = true;
    plane.position.set(RW.x + Math.cos(RW.ry) * along, 1 + lift, RW.z - Math.sin(RW.ry) * along);
    plane.rotation.set(0, RW.ry, k > 0.45 ? 0.16 : 0);
  } else plane.visible = false;
}

function updateLabels() {
  const w = host.clientWidth, h = host.clientHeight;
  for (const [k, o] of Object.entries(stopObjs)) {
    proj.set(o.group.position.x, o.cap.position.y + 2.5, o.group.position.z).project(camera);
    const behind = proj.z > 1;
    o.label.style.display = behind ? 'none' : '';
    o.label.style.transform = `translate(${(proj.x * 0.5 + 0.5) * w}px, ${(-proj.y * 0.5 + 0.5) * h - 6}px) translate(-50%, -100%)`;
  }
  const near = camera.position.distanceTo(controls.target) < 190;
  for (const lm of landmarkEls) {
    proj.copy(lm.p).project(camera);
    lm.el.style.display = proj.z > 1 ? 'none' : '';
    lm.el.style.opacity = near && state.tab === 'operations' ? 1 : 0;
    lm.el.style.transform = `translate(${(proj.x * 0.5 + 0.5) * w}px, ${(-proj.y * 0.5 + 0.5) * h}px) translate(-50%, -100%)`;
  }
}

function updateTip() {
  const tip = $('tip');
  if (!lastPointer) return;
  const k = pickStop(lastPointer);
  renderer.domElement.style.cursor = k ? 'pointer' : '';
  if (!k) { tip.classList.remove('show'); return; }
  const s = applied(), t = state.t, ti = Math.floor(t);
  const crowd = stopCrowdAt(k, t), l = stationLoadAt(k, t);
  const lines = S.STOP_LINES[k].map(id => S.LINES.find(x => x.id === id));
  const hw = lines.map(x => s.lines[x.id].headway[ti]).filter(Boolean);
  const next = hw.length ? Math.min(...hw) : null;
  tip.innerHTML = `<h4>${S.STOPS[k].lb}${S.STOPS[k].lb !== S.STOPS[k].name ? `<small>${S.STOPS[k].name}</small>` : ''}</h4><div class="tl">${lines.map(x => `<span style="background:${x.color}">${x.id}</span>`).join('')}</div>
    <div class="tg"><div><b>${fmtInt(crowd)}</b><span>waiting</span></div><div><b>${anyService(k, ti) ? Math.round(l * 100) + '%' : '–'}</b><span>seat load</span></div><div><b>${next ? next + 'm' : '–'}</b><span>best headway</span></div></div>
    <div class="muted" style="margin-top:8px">${anyService(k, ti) ? S.loadStatus(l).label[0].toUpperCase() + S.loadStatus(l).label.slice(1) : 'No service at this hour'} · click to fly here</div>`;
  const x = Math.min(lastPointer.clientX + 16, innerWidth - 256), y = Math.min(lastPointer.clientY + 16, innerHeight - 150);
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
  tip.classList.add('show');
}

// ---------------------------------------------------------------- loop
function resize() {
  const w = host.clientWidth, h = host.clientHeight;
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = w + 'px'; renderer.domElement.style.height = h + 'px';
  camera.aspect = w / h;
  camera.fov = w < 700 ? 45 : 32;
  camera.updateProjectionMatrix();
  drawStrip();
}
window.addEventListener('resize', resize);

const clock = new THREE.Clock();
let panelAcc = 0, first = true;
let manual = false; // frame-by-frame capture mode (used to record videos)
function frame(fixedDt) {
  const dt = typeof fixedDt === 'number' ? fixedDt : Math.min(clock.getDelta(), 0.1);
  if (state.playing) {
    state.t += dt * SPEEDS[state.speedIdx] / 1.1;
    if (state.t >= S.HOURS - 0.001) { state.t = S.HOURS - 0.001; setPlaying(false); }
  }
  state.visTime += dt * (state.playing ? 1 + 0.35 * SPEEDS[state.speedIdx] : 1);
  if (flight) {
    flight.t += dt / flight.dur;
    const k = ease(clamp(flight.t, 0, 1));
    controls.target.lerpVectors(flight.fromT, flight.toT, k);
    camera.position.lerpVectors(flight.fromP, flight.toP, k);
    if (flight.t >= 1) flight = null;
  }
  controls.update();
  updateWorld(dt);
  renderer.render(scene, camera);
  updateLabels();
  panelAcc += dt;
  if (panelAcc > 0.1) { panelAcc = 0; renderPanels(); updateTip(); }
  if (first) { first = false; $('loader').classList.add('done'); }
  if (!manual) requestAnimationFrame(() => frame());
}

// ---------------------------------------------------------------- boot
setPlaying(true);
setFilter('all');
renderDecision();
setTab(new URLSearchParams(location.search).get('tab') || 'operations');
resize();
renderPanels();
requestAnimationFrame(() => frame());
window.__twin = { state, setTime, setTab, setPlaying, setPreview, setFilter, flyToStop,
  manual: () => { manual = true; }, tick: dt => frame(dt) };
