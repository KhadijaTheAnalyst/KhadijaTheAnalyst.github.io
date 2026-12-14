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
const STATUS_COLOR = { flow: '#8fb36a', busy: '#e0b54a', crowded: '#e07b39', over: '#c23b2e', none: '#b9b0a5' };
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
const HOME = { target: new THREE.Vector3(34, 0, 18), offset: new THREE.Vector3(-30, 175, 230) };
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

const hemi = new THREE.HemisphereLight(0xfff6e5, 0x8a9a6a, 1.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 1.8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -230, right: 230, top: 230, bottom: -230, near: 10, far: 700 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.4;
sun.target.position.set(30, 0, 20);
scene.add(sun, sun.target);
scene.fog = new THREE.Fog(0xece6d8, 420, 980);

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
  g.computeVertexNormals();
  // normals can flip with winding; force up
  const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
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

// ---------------------------------------------------------------- ground and fields
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), mat('#cbd8a0', { flatShading: false }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

function rowTexture(base, stripe) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, 64, 64);
  x.fillStyle = stripe; for (let i = 0; i < 64; i += 8) x.fillRect(0, i, 64, 3);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const fieldMats = [
  mat('#b9cf7e'), mat('#cdd690'), mat('#a6c26b'), mat('#dccf8c'),
  new THREE.MeshStandardMaterial({ map: rowTexture('#a7c46a', '#8fae55'), roughness: 1 }),
  new THREE.MeshStandardMaterial({ map: rowTexture('#d8cb86', '#c4b46b'), roughness: 1 }),
  new THREE.MeshStandardMaterial({ map: rowTexture('#bcd27f', '#9fbb62'), roughness: 1 }),
];
const urban = [[0, -8, 40], [8, 50, 32], [66, -36, 46], [-34, 90, 28], [-12, -56, 26], [-64, 10, 26], [44, 92, 26],
  [-30, 40, 24], [100, -46, 20], [140, -20, 60], [30, 15, 20]];
function rural(x, z, pad = 0) { return urban.every(([ux, uz, r]) => Math.hypot(x - ux, z - uz) > r + pad); }

// ---------------------------------------------------------------- rivers and valleys
const alzette = curveOf([[34, -200], [30, -110], [32, -60], [26, -32], [24, -8], [26, 12], [36, 34], [42, 62], [36, 110], [44, 200]]);
const petrusse = curveOf([[-150, 30], [-80, 28], [-40, 22], [-14, 24], [10, 22], [26, 14]]);
const valleyMat = mat('#9fbd76', { flatShading: false });
const riverMat = new THREE.MeshStandardMaterial({ color: '#86b6c6', roughness: 0.35, metalness: 0.05 });
scene.add(ribbon(alzette, 26, 0.06, valleyMat, 260), ribbon(petrusse, 18, 0.07, valleyMat, 200));
scene.add(ribbon(alzette, 4.6, 0.16, riverMat, 260), ribbon(petrusse, 3, 0.17, riverMat, 200));
blockCurve(alzette, 4.5, 220); blockCurve(petrusse, 3.5, 160);

// fields in the countryside
for (let i = 0; i < 260; i++) {
  const x = (rand() - 0.5) * 760, z = (rand() - 0.5) * 640;
  if (!rural(x, z, 14)) continue;
  const w = 16 + rand() * 26, d = 12 + rand() * 22;
  const m = pick(fieldMats);
  const f = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
  if (m.map) { m.map.repeat.set(w / 14, d / 14); }
  f.rotation.x = -Math.PI / 2; f.rotation.z = (rand() - 0.5) * 0.5;
  f.position.set(x, 0.03 + rand() * 0.02, z);
  f.receiveShadow = true;
  scene.add(f);
}

// ---------------------------------------------------------------- routes
const lineObjs = {};
const roadMat = mat('#ece3cf', { flatShading: false });
for (const line of S.LINES) {
  const raw = line.path.map(S.pointOf);
  const curve = curveOf(offsetPath(raw, line.offset), 0.6);
  const length = curve.getLength();
  const stripeMat = new THREE.MeshStandardMaterial({ color: line.color, roughness: 0.8, transparent: true, opacity: 0.9 });
  const road = ribbon(curve, line.mode === 'tram' ? 6.4 : 5.6, 0.22, roadMat, 240);
  const stripe = ribbon(curve, line.mode === 'tram' ? 1.4 : 0.9, 0.3, stripeMat, 240);
  scene.add(road, stripe);
  blockCurve(curve, 4.2, 180);
  lineObjs[line.id] = { line, curve, length, stripeMat, vehicles: [], bodyMat: null };
}
// a few plain streets for texture
for (const p of [[[-150, -20], [-66, 10], [-30, 40], [8, 50]], [[-12, -54], [-40, -110], [-60, -200]], [[134, -4], [220, 30]],
  [[44, 92], [80, 160]], [[-34, 92], [-80, 160]], [[62, -32], [70, -120]]]) {
  const c = curveOf(p, 0.2); scene.add(ribbon(c, 4.2, 0.2, roadMat, 120)); blockCurve(c, 3.4, 100);
}

// ---------------------------------------------------------------- landmarks
function box(w, h, d, color, x, y, z, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof color === 'string' ? mat(color) : color);
  m.position.set(x, y + h / 2, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m); return m;
}
const nightGlow = []; // materials that light up after dark
function glowMat(color) { const m = mat(color, { emissive: new THREE.Color('#ffc46b'), emissiveIntensity: 0 }); nightGlow.push(m); return m; }

// Pont Rouge (Grand Duchess Charlotte Bridge), red, over the Alzette
{
  const a = new THREE.Vector2(22, -15), b = new THREE.Vector2(38, -22);
  const mid = a.clone().add(b).multiplyScalar(0.5), dir = b.clone().sub(a);
  const ry = Math.atan2(-dir.y, dir.x);
  box(dir.length() + 4, 0.6, 7.5, '#c0392b', mid.x, 0.5, mid.y, ry);
  for (const s of [-1, 1]) for (const k of [-0.6, 0, 0.6]) {
    const px = mid.x + Math.cos(ry) * k * 9 + Math.sin(ry) * s * 3.6, pz = mid.y - Math.sin(ry) * k * 9 + Math.cos(ry) * s * 3.6;
    box(0.7, 1.5, 0.7, '#9e2b20', px, 0, pz, ry);
  }
  blockers.push([mid.x, mid.y, 10]);
}
// Pont Adolphe arch over the Petrusse
{
  const arch = new THREE.Mesh(new THREE.TorusGeometry(7, 1.1, 6, 18, Math.PI), mat('#d8ccb2'));
  arch.position.set(4, 0, 23); arch.rotation.y = Math.PI / 2 + 0.15; arch.scale.set(1, 0.55, 1);
  arch.castShadow = true; scene.add(arch);
  box(3, 0.6, 16, '#e2d7c1', 4, 3.6, 23, 0.15);
}
// Cathedral spires in the old town
for (const [x, z, h] of [[-8, -2, 13], [-5.5, -3, 11], [-8.5, 1.5, 10]]) {
  const sp = new THREE.Mesh(new THREE.ConeGeometry(1.1, h, 6), mat('#5c5650'));
  sp.position.set(x, h / 2 + 3, z); sp.castShadow = true; scene.add(sp);
  box(2.6, 3, 2.6, '#e8dcc5', x, 0, z);
  blockers.push([x, z, 3]);
}
// Philharmonie: white drum with columns
{
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 4.5, 24), mat('#f6f2ea'));
  drum.position.set(74, 2.25, -24); drum.castShadow = drum.receiveShadow = true; scene.add(drum);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 5.4, 5), mat('#ffffff'));
    c.position.set(74 + Math.cos(a) * 7, 2.7, -24 + Math.sin(a) * 7); c.castShadow = true; scene.add(c);
  }
  blockers.push([74, -24, 9]);
}
// Luxexpo hall
box(20, 4, 11, glowMat('#eef0ef'), 110, 0, -56, -0.25); blockers.push([110, -56, 13]);
// Gare: station hall + clock tower
box(16, 3.6, 6, glowMat('#ead9bc'), 6, 0, 54); box(3, 9, 3, '#d9c4a0', 0, 0, 54);
{ const r = new THREE.Mesh(new THREE.ConeGeometry(2.4, 3, 4), mat('#5d6a6f')); r.position.set(0, 10.5, 54); r.rotation.y = Math.PI / 4; scene.add(r); }
blockers.push([4, 54, 10]);
// Findel airport: runway, terminal, tower, a plane
const RW = { x: 168, z: -32, len: 120, ry: 0.32 };
{
  const rw = box(RW.len, 0.12, 9, '#7a7770', RW.x, 0.05, RW.z, RW.ry); rw.castShadow = false;
  for (let i = -5; i <= 5; i++) {
    const dx = Math.cos(RW.ry) * i * 10, dz = -Math.sin(RW.ry) * i * 10;
    box(4, 0.14, 0.5, '#f4f1ea', RW.x + dx, 0.06, RW.z + dz, RW.ry).castShadow = false;
  }
  for (let i = -6; i <= 6; i++) blockers.push([RW.x + Math.cos(RW.ry) * i * 10, RW.z - Math.sin(RW.ry) * i * 10, 9]);
  box(24, 4.5, 8, glowMat('#c9d6dc'), 146, 0, 10, 0.32); blockers.push([146, 10, 14]);
  const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 11, 8), mat('#e8e6e0')); tw.position.set(160, 5.5, 2); tw.castShadow = true; scene.add(tw);
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 1.6, 2, 8), mat('#6c8fa3')); cab.position.set(160, 12, 2); scene.add(cab);
  blockers.push([160, 2, 4]);
}
const plane = new THREE.Group();
{
  const white = mat('#f7f7f5'), blue = mat('#3d6f9c');
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.6, 9, 8), white); fus.rotation.z = Math.PI / 2;
  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.2, 10), white);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.2), blue); tail.position.set(-4, 1.1, 0);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.15, 4), white); stab.position.set(-4, 0.3, 0);
  for (const m of [fus, wing, tail, stab]) { m.castShadow = true; plane.add(m); }
  scene.add(plane);
}

// ---------------------------------------------------------------- stops
const stopObjs = {};
const platformMat = mat('#f4efe5');
for (const [key, st] of Object.entries(S.STOPS)) {
  const [x, z] = st.pos;
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.6, 0.5, 20), platformMat);
  plat.position.y = 0.45; plat.receiveShadow = plat.castShadow = true; g.add(plat);
  const ringMat = new THREE.MeshBasicMaterial({ color: '#8fb36a', transparent: true, opacity: 0.5, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(5, 6.2, 32), ringMat);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.4; g.add(ring);
  const pMat = mat('#8fb36a', { flatShading: false, emissive: new THREE.Color('#000'), roughness: 0.6 });
  const pillarGeo = new THREE.CylinderGeometry(1.5, 1.5, 1, 18); pillarGeo.translate(0, 0.5, 0);
  const pillar = new THREE.Mesh(pillarGeo, pMat); pillar.position.y = 0.7; pillar.castShadow = true; g.add(pillar);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 0.35, 18), mat('#fffaf0', { flatShading: false }));
  g.add(cap);
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 18, 8), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = 8; hit.userData.stop = key; g.add(hit);
  scene.add(g);
  blockers.push([x, z, 7.5]);
  const label = document.createElement('div');
  label.className = 'slabel'; label.innerHTML = `<i></i>${st.name}`;
  $('labels').appendChild(label);
  stopObjs[key] = { group: g, pillar, pMat, cap, ring, ringMat, hit, label, dot: label.querySelector('i'), h: 1 };
}
const hitMeshes = Object.values(stopObjs).map(o => o.hit);

// ---------------------------------------------------------------- buildings (instanced)
const DISTRICTS = [
  { c: [0, -8], r: 26, n: 260, type: 'old' }, { c: [8, 48], r: 22, n: 170, type: 'mid' },
  { c: [66, -38], r: 32, n: 120, type: 'tower' }, { c: [-34, 88], r: 20, n: 80, type: 'office' },
  { c: [-12, -56], r: 20, n: 110, type: 'house' }, { c: [-64, 10], r: 20, n: 100, type: 'house' },
  { c: [44, 92], r: 18, n: 90, type: 'house' }, { c: [-30, 40], r: 18, n: 90, type: 'mid' },
  { c: [30, 14], r: 9, n: 40, type: 'old' }, { c: [100, -40], r: 14, n: 30, type: 'office' },
];
const TYPES = {
  old: { w: [2.2, 3.6], h: [2.6, 5.5], roof: [1.4, 2.4], walls: ['#f1e6d2', '#e9dcc4', '#f5efe3', '#e6d2b5', '#efe0c8'], roofs: ['#8e4b3a', '#6d5f58', '#9a5a44', '#5e5a5a', '#7b4a3a'] },
  house: { w: [2, 3], h: [1.8, 3], roof: [1.2, 1.8], walls: ['#f4ece0', '#ece2d0', '#f7f3ea', '#e8d7bd'], roofs: ['#9a5a44', '#7b6a62', '#8e4b3a', '#5f6468'] },
  mid: { w: [3, 5], h: [4, 9], walls: ['#e8dcc8', '#d9cbb4', '#efe5d6', '#cbbfae', '#e3d3bb'] },
  tower: { w: [4, 8], h: [8, 28], walls: ['#a9bccb', '#c4d0d8', '#8fa6b8', '#dfe5e8', '#b7c7d1'] },
  office: { w: [4, 7], h: [5, 14], walls: ['#d7dde0', '#c2ccd2', '#e8e2d8', '#ccd6da'] },
};
const placed = [];
const boxes = [], roofs = [];
for (const D of DISTRICTS) {
  const T = TYPES[D.type];
  let tries = 0, made = 0;
  while (made < D.n && tries++ < D.n * 12) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * D.r;
    const x = D.c[0] + Math.cos(a) * r, z = D.c[1] + Math.sin(a) * r;
    const w = lerp(T.w[0], T.w[1], rand()), d = lerp(T.w[0], T.w[1], rand());
    const rad = Math.max(w, d) * 0.62;
    if (!clear(x, z, rad)) continue;
    if (placed.some(([px, pz, pr]) => Math.hypot(px - x, pz - z) < pr + rad + 0.5)) continue;
    // taller toward district centre
    const k = 1 - r / D.r * 0.5;
    const h = lerp(T.h[0], T.h[1], rand() * k + (1 - k) * 0.1);
    const ry = (rand() - 0.5) * 0.5 + (D.type === 'tower' ? 0.3 : 0);
    placed.push([x, z, rad]);
    boxes.push({ x, z, w, d, h, ry, color: pick(T.walls) });
    if (T.roofs) roofs.push({ x, z, w: w * 1.02, d: d * 1.02, h: lerp(T.roof[0], T.roof[1], rand()), y: h, ry, color: pick(T.roofs) });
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
  instanced(bg, buildingMat, boxes, (it, p, s) => { p.set(it.x, 0, it.z); s.set(it.w, it.h, it.d); });
  const rg = new THREE.ConeGeometry(0.72, 1, 4); rg.rotateY(Math.PI / 4); rg.translate(0, 0.5, 0);
  instanced(rg, mat('#ffffff'), roofs, (it, p, s) => { p.set(it.x, it.y, it.z); s.set(it.w, it.h, it.d); });
}

// ---------------------------------------------------------------- trees (instanced)
{
  const trees = [];
  const nearRiver = (x, z) => {
    let best = 1e9;
    for (const c of [alzette, petrusse]) for (const p of c.getSpacedPoints(80)) best = Math.min(best, Math.hypot(p.x - x, p.z - z));
    return best;
  };
  let tries = 0;
  while (trees.length < 1500 && tries++ < 30000) {
    const x = (rand() - 0.5) * 560, z = (rand() - 0.5) * 480;
    const dr = nearRiver(x, z);
    const inValley = dr < 14;
    const p = inValley ? 0.9 : rural(x, z) ? 0.22 : 0.12;
    if (rand() > p) continue;
    const s = inValley ? 1.6 + rand() * 1.4 : 1.2 + rand() * 1.2;
    if (!clear(x, z, s * 0.8)) continue;
    trees.push({ x, z, s, ry: rand() * 6, color: pick(['#7fa65a', '#6f9a4a', '#8fb36a', '#5e8a40', '#9cbc6f', '#78a052']) });
  }
  const crown = new THREE.IcosahedronGeometry(1, 0); crown.translate(0, 1.9, 0);
  const trunk = new THREE.CylinderGeometry(0.18, 0.25, 1.3, 5); trunk.translate(0, 0.65, 0);
  instanced(crown, mat('#ffffff'), trees, (it, p, s) => { p.set(it.x, 0, it.z); s.set(it.s, it.s * 1.05, it.s); });
  instanced(trunk, mat('#7a5a3e'), trees.map(t => ({ ...t, color: '#7a5a3e' })), (it, p, s) => { p.set(it.x, 0, it.z); s.set(it.s, it.s, it.s); });
}

// ---------------------------------------------------------------- vehicles
function bitrev(i, bits) { let r = 0; for (let b = 0; b < bits; b++) { r = (r << 1) | (i & 1); i >>= 1; } return r; }
const SLOT_BITS = 6, SLOTS = 1 << SLOT_BITS;
const windowMat = mat('#33424d', { roughness: 0.3, emissive: new THREE.Color('#ffd58a'), emissiveIntensity: 0 });
nightGlow.push(windowMat);
for (const lo of Object.values(lineObjs)) {
  const { line } = lo;
  lo.bodyMat = mat(line.color, { transparent: true, opacity: 1 });
  lo.roofMat = mat('#f7f3ec', { transparent: true, opacity: 1 });
  const maxVeh = Math.max(...S.PLANS.map((_, i) => Math.max(...sim(i, 0.3).lines[line.id].vehicles)));
  const n = Math.min(SLOTS, maxVeh + 1);
  const L = line.mode === 'tram' ? 4.6 : 4.2;
  const cars = line.mode === 'tram' ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const v = { phase: bitrev(i, SLOT_BITS) / SLOTS, scale: 0, cars: [] };
    for (let c = 0; c < cars; c++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(L, 1.45, 1.75), lo.bodyMat); body.position.y = 1.05;
      const win = new THREE.Mesh(new THREE.BoxGeometry(L * 0.92, 0.5, 1.8), windowMat); win.position.y = 1.35;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(L * 0.96, 0.25, 1.6), lo.roofMat); roof.position.y = 1.9;
      for (const m of [body, win, roof]) { m.castShadow = true; g.add(m); }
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
  S.LINES.map(l => `<button data-f="${l.id}"><i style="background:${l.color}"></i>${l.name}</button>`).join('');
chips.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setFilter(b.dataset.f); });

$('lineBars').innerHTML = S.LINES.map(l => `<div class="lbar" data-l="${l.id}"><div class="row"><b><i style="background:${l.color}"></i>${l.name}</b><span>–</span></div><div class="track"><div></div></div></div>`).join('');
$('hourBars').innerHTML = Array.from({ length: 24 }, () => '<div></div>').join('');
const GAUGES = ['gare', 'hamilius', 'kirchberg', 'findel'];
const C = 2 * Math.PI * 22;
$('gauges').innerHTML = GAUGES.map(k => `<button data-s="${k}"><svg viewBox="0 0 58 58"><circle cx="29" cy="29" r="22" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="5"/><circle class="arc" cx="29" cy="29" r="22" fill="none" stroke="#8fb36a" stroke-width="5" stroke-linecap="round" stroke-dasharray="0 ${C}" transform="rotate(-90 29 29)"/><text x="29" y="33" text-anchor="middle" font-size="12" font-weight="600" fill="#f6efe4" font-family="DM Sans">0%</text></svg><div class="gl">${S.STOPS[k].name.replace(' Airport', '').replace(' Centrale', '')}</div><div class="gs">–</div></button>`).join('');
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
  x.globalAlpha = 1; x.fillStyle = 'rgba(40,33,28,.9)';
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
  $('loadHour').textContent = `${S.DAY_NAMES[d]} ${pad(hi)}:${pad(Math.floor((h % 1) * 60))}`;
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

  $('clockDay').textContent = S.DAY_LONG[d];
  const period = S.periodLabel(d, hi);
  $('periodPill').textContent = period;
  $('timeText').innerHTML = `${S.DAY_NAMES[d]} ${pad(hi)}:${pad(Math.floor((h % 1) * 60))} <span>· ${period.toLowerCase()}</span>`;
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
  $('chartTitle').textContent = `Riders vs seats, ${S.DAY_LONG[d]}`;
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
    svg += `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(0,0,0,.07)"/><text x="${padL - 5}" y="${y(v) + 3}" font-size="9" text-anchor="end" fill="#a1968a" font-family="DM Sans">${fmt(v)}</text>`;
  }
  let capPath = '';
  for (let k = 0; k < 24; k++) {
    const tt = d * 24 + k, x0 = padL + k * bw;
    svg += `<rect x="${x0 + 1.5}" y="${y(src.demand[tt])}" width="${bw - 3}" height="${y(0) - y(src.demand[tt])}" rx="2.5" fill="#e0a33a" opacity=".85"/>`;
    if (src.lost[tt] > 1) svg += `<rect x="${x0 + 1.5}" y="${y(src.lost[tt])}" width="${bw - 3}" height="${y(0) - y(src.lost[tt])}" rx="2.5" fill="#c23b2e"/>`;
    capPath += `${k ? 'L' : 'M'}${x0},${y(src.cap[tt])} L${x0 + bw},${y(src.cap[tt])} `;
    if (k % 3 === 0) svg += `<text x="${x0 + bw / 2}" y="${H - 6}" font-size="9" text-anchor="middle" fill="#a1968a" font-family="JetBrains Mono">${pad(k)}</text>`;
  }
  svg += `<path d="${capPath}" fill="none" stroke="#2a2420" stroke-width="2"/>`;
  const nowX = padL + (state.t % 24) * bw;
  svg += `<line x1="${nowX}" x2="${nowX}" y1="${padT}" y2="${H - padB}" stroke="#2a2420" stroke-dasharray="3 3" opacity=".5"/>`;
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
const bgDay = new THREE.Color('#ece6d8'), bgDusk = new THREE.Color('#f0c9a2'), bgNight = new THREE.Color('#1d2536');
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
  hemi.color.set(day > 0.5 ? '#fff6e5' : '#b9c6ff');
  sun.intensity = 0.12 + 1.9 * day;
  sun.color.set('#fff0d8').lerp(new THREE.Color('#ffb070'), dusk * 0.6);
  const ang = Math.PI * clamp((h - 5) / 16, 0, 1);
  sun.position.set(30 - Math.cos(ang) * 220, 60 + Math.sin(ang) * 220, 150);
  for (const m of nightGlow) m.emissiveIntensity = (1 - day) * (m === windowMat ? 0.9 : 0.09);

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
    o.label.style.transform = `translate(${(proj.x * 0.5 + 0.5) * w}px, ${(-proj.y * 0.5 + 0.5) * h}px) translate(-50%, -100%)`;
    o.label.style.left = '0px'; o.label.style.top = '0px';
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
  tip.innerHTML = `<h4>${S.STOPS[k].name}</h4><div class="tl">${lines.map(x => `<span style="background:${x.color}">${x.id}</span>`).join('')}</div>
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
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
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
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- boot
setPlaying(true);
setFilter('all');
renderDecision();
setTab(new URLSearchParams(location.search).get('tab') || 'operations');
resize();
renderPanels();
requestAnimationFrame(frame);
window.__twin = { state, setTime, setTab, setPlaying, setPreview, setFilter, flyToStop };
