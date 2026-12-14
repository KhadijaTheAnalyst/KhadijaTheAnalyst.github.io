// "Is the world really getting hotter?" - charts and interactions.
// Data: NASA GISTEMP v4 Land-Ocean Temperature Index, anomalies vs 1951-1980.

const $ = id => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const darkQuery = matchMedia('(prefers-color-scheme: dark)');

const data = await fetch('assets/data/nasa-gistemp.json').then(r => r.json());
const Y = data.years;
const N = Y.length;
const yi = y => Y.indexOf(y);
const fmt = (v, d = 2) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(d);
const mean = a => { const v = a.filter(x => x != null); return v.reduce((s, x) => s + x, 0) / v.length; };
const range = (arr, a, b) => arr.slice(yi(a), yi(b) + 1);
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// ------------------------------------------------------------ colour
// Diverging scale: blue - neutral grey (the 1951-80 average) - red, mixed in OKLab.
function toLab(hex) {
  const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const r = lin(parseInt(hex.slice(1, 3), 16)), g = lin(parseInt(hex.slice(3, 5), 16)), b = lin(parseInt(hex.slice(5, 7), 16));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function toHex([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const g = c => { c = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; return Math.round(Math.max(0, Math.min(1, c)) * 255).toString(16).padStart(2, '0'); };
  return '#' + g(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) + g(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) + g(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
}
const STOPS = {
  light: [[-0.9, '#1757ac'], [-0.4, '#84b9f3'], [0, '#e4e1db'], [0.4, '#f5a488'], [0.9, '#e0452d'], [1.5, '#8a1a12']],
  dark: [[-0.9, '#6aabf1'], [-0.4, '#2d5e99'], [0, '#3a3a3a'], [0.4, '#8c3a29'], [0.9, '#e2492f'], [1.5, '#ff9a80']],
};
let stops;
function setStops() { stops = (darkQuery.matches ? STOPS.dark : STOPS.light).map(([v, h]) => [v, toLab(h)]); }
setStops();
function color(v) {
  if (v == null) return 'transparent';
  if (v <= stops[0][0]) return toHex(stops[0][1]);
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [v0, a] = stops[i - 1], [v1, b] = stops[i], k = (v - v0) / (v1 - v0);
      return toHex(a.map((x, j) => x + (b[j] - x) * k));
    }
  }
  return toHex(stops[stops.length - 1][1]);
}

// ------------------------------------------------------------ helpers
function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function text(parent, x, y, str, attrs = {}) { const t = el('text', { x, y, ...attrs }, parent); t.textContent = str; return t; }
const tip = $('tip');
function showTip(e, html) {
  tip.innerHTML = html;
  const half = tip.offsetWidth / 2 + 8;
  const x = Math.min(Math.max(e.clientX, half), innerWidth - half);
  tip.style.left = x + 'px'; tip.style.top = e.clientY + 'px';
  tip.classList.add('show');
}
function hideTip() { tip.classList.remove('show'); }
const yearStep = px => px < 420 ? 40 : 20;
function sizeOf(svg, ratio, min, max) {
  const w = svg.clientWidth || svg.parentNode.clientWidth;
  const h = Math.max(min, Math.min(max, w * ratio));
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('height', h);
  svg.innerHTML = '';
  return [w, h];
}
const rolling = (arr, n = 10) => arr.map((_, i) => { const s = arr.slice(Math.max(0, i - n + 1), i + 1).filter(v => v != null); return i >= n - 1 && s.length >= n - 2 ? mean(s) : null; });
function linePath(xs, ys) {
  let d = '', pen = false;
  ys.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + xs[i].toFixed(1) + ',' + v.toFixed(1); pen = true; });
  return d;
}
function drawLine(path, animate, delay = 0, dur = 1600) {
  if (!animate || reduceMotion) return;
  const L = path.getTotalLength();
  path.style.strokeDasharray = L; path.style.strokeDashoffset = L;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    path.style.transition = `stroke-dashoffset ${dur}ms cubic-bezier(.4,.1,.2,1) ${delay}ms`;
    path.style.strokeDashoffset = 0;
  }));
}
// Precomputed facts
const annual = data.annual;
const top10 = Y.map((y, i) => ({ y, v: annual[i], partial: data.partial[i] })).filter(d => !d.partial).sort((a, b) => b.v - a.v).slice(0, 10);
const rankOfYear = {}; Y.map((y, i) => ({ y, v: annual[i], p: data.partial[i] })).filter(d => !d.p).sort((a, b) => b.v - a.v).forEach((d, i) => (rankOfYear[d.y] = i + 1));
const fullYears = Y.filter((_, i) => !data.partial[i]).length;
const monthRank = data.months.map(() => Array(12).fill(null));
for (let m = 0; m < 12; m++) {
  const order = Y.map((y, i) => ({ i, v: data.months[i][m] })).filter(d => d.v != null).sort((a, b) => b.v - a.v);
  order.forEach((d, r) => (monthRank[d.i][m] = { rank: r + 1, of: order.length }));
}
const lastIdx = data.lastMonth.split('-').map(Number);
$('lastMonth').textContent = `${MONTHS[lastIdx[1] - 1]} ${lastIdx[0]}`;

// ------------------------------------------------------------ 1. year bars + lifetime
const state = { birth: 1990, hemi: 'nh', seen: new Set() };
function renderBars(animate) {
  const svg = $('barChart');
  const [W, H] = sizeOf(svg, 0.36, 240, 380);
  const m = { l: 46, r: 12, t: 26, b: 28 };
  const lo = -0.65, hi = 1.45;
  const x = i => m.l + (i / N) * (W - m.l - m.r);
  const bw = (W - m.l - m.r) / N;
  const y = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
  for (const t of [-0.5, 0, 0.5, 1]) {
    el('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: t === 0 ? 'zero' : 'grid' }, svg);
    text(svg, m.l - 8, y(t) + 4, (t === 0 ? '0' : fmt(t, 1)) + '°', { 'text-anchor': 'end' });
  }
  for (let yr = 1880; yr <= 2020; yr += yearStep(W)) text(svg, x(yi(yr)) + bw / 2, H - 8, yr, { 'text-anchor': 'middle' });
  const bars = el('g', {}, svg);
  const B = yi(state.birth);
  annual.forEach((v, i) => {
    const top = Math.min(y(v), y(0)), h = Math.max(1, Math.abs(y(v) - y(0)));
    const r = el('rect', { x: x(i) + bw * 0.12, y: top, width: Math.max(1, bw * 0.76), height: h, rx: Math.min(2, bw / 3), fill: color(v) }, bars);
    r.style.opacity = i < B ? 0.22 : 1;
    r.style.transition = 'opacity .4s';
    if (animate && !reduceMotion) {
      r.style.transformBox = 'fill-box'; r.style.transformOrigin = v >= 0 ? 'center bottom' : 'center top';
      r.style.transform = 'scaleY(0)';
      requestAnimationFrame(() => requestAnimationFrame(() => {
        r.style.transition = `transform .7s cubic-bezier(.2,.8,.2,1) ${i * 9}ms, opacity .4s`;
        r.style.transform = 'scaleY(1)';
      }));
    }
  });
  svg._bars = bars;
  // ten-year average
  const avg = rolling(annual);
  const p = el('path', { d: linePath(annual.map((_, i) => x(i) + bw / 2), avg.map(v => (v == null ? null : y(v)))), fill: 'none', stroke: css('--text'), 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);
  drawLine(p, animate, N * 9 * 0.6, 1400);
  // annotations: hottest year, coldest year
  const hot = top10[0], hi_i = yi(hot.y);
  text(svg, x(hi_i) + bw / 2, y(hot.v) - 8, `${hot.y}: ${fmt(hot.v)}°C, the hottest year`, { 'text-anchor': 'end', class: 'lbl' });
  const minI = annual.indexOf(Math.min(...annual));
  text(svg, x(minI) + bw / 2, y(annual[minI]) + 16, `${Y[minI]}: ${fmt(annual[minI])}°C`, { 'text-anchor': 'middle', class: 'lbl2' });
  // birth marker
  const bx = x(B);
  const g = el('g', { id: 'birthMark' }, svg);
  el('line', { x1: bx, x2: bx, y1: m.t - 6, y2: H - m.b, stroke: css('--hot'), 'stroke-width': 1.5 }, g);
  text(g, bx + 6, m.t - 10, `You were born · ${state.birth}`, { class: 'lbl', style: `fill:${css('--hot')}` });
  // hover
  const hit = el('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent' }, svg);
  const hl = el('rect', { y: m.t, height: H - m.t - m.b, width: bw, fill: css('--text'), opacity: 0, 'pointer-events': 'none' }, svg);
  hit.addEventListener('mousemove', e => {
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(N - 1, Math.floor((e.clientX - r.left - m.l) / bw)));
    hl.setAttribute('x', x(i)); hl.setAttribute('opacity', 0.06);
    const v = annual[i];
    const rank = rankOfYear[Y[i]];
    showTip(e, `<b>${Y[i]}${data.partial[i] ? ' (Jan–Nov)' : ''}</b><br>${fmt(v)}°C ${v >= 0 ? 'warmer' : 'cooler'} than the 1951–80 average` +
      (rank && rank <= 10 ? `<br>#${rank} hottest year on record` : ''));
  });
  hit.addEventListener('mouseleave', () => { hideTip(); hl.setAttribute('opacity', 0); });
}
function updateLife() {
  const B = state.birth;
  $('birthOut').textContent = B;
  const born = mean(range(annual, Math.max(1880, B - 4), B + 5));
  const now = mean(range(annual, 2016, 2025));
  const d = now - born;
  $('lsWarm').textContent = fmt(d, 1) + '°C';
  $('lsWarm').style.color = d > 0 ? css('--hot') : css('--cool');
  const t = top10.filter(x => x.y >= B).length;
  $('lsTop').textContent = t;
  $('lsTopT').textContent = t === 10 ? 'of the 10 hottest years happened in your lifetime. All of them.' : 'of the 10 hottest years happened in your lifetime';
  const cool = Y.filter((y, i) => y >= B && annual[i] < 0).length;
  $('lsCool').textContent = cool;
  $('lsCoolT').textContent = cool === 0 ? 'years of your life were cooler than the 1951–1980 average. Not a single one.' : `year${cool === 1 ? '' : 's'} of your life ${cool === 1 ? 'was' : 'were'} cooler than the 1951–1980 average`;
  // dim bars before birth; move the marker
  const svg = $('barChart');
  if (svg._bars) {
    [...svg._bars.children].forEach((r, i) => (r.style.opacity = Y[i] < B ? 0.22 : 1));
    const mk = $('birthMark');
    if (mk) {
      const W = svg.viewBox.baseVal.width, m = { l: 46, r: 12 };
      const bx = m.l + (yi(B) / N) * (W - m.l - m.r);
      const [ln, tx] = mk.children;
      ln.setAttribute('x1', bx); ln.setAttribute('x2', bx);
      tx.setAttribute('x', bx > W - 180 ? bx - 6 : bx + 6);
      tx.setAttribute('text-anchor', bx > W - 180 ? 'end' : 'start');
      tx.textContent = `You were born · ${B}`;
    }
  }
}
$('birth').addEventListener('input', e => { state.birth = +e.target.value; updateLife(); });

// ------------------------------------------------------------ 2. seasons
function seasonSeries(h) {
  const s = data[h];
  // Northern winter = Dec-Feb, summer = Jun-Aug; flipped in the south
  return h === 'nh'
    ? { winter: s.djf, summer: s.jja, wName: 'Winter (Dec–Feb)', sName: 'Summer (Jun–Aug)' }
    : { winter: s.jja, summer: s.djf, wName: 'Winter (Jun–Aug)', sName: 'Summer (Dec–Feb)' };
}
function renderSeasons(animate) {
  const svg = $('seasonChart');
  const [W, H] = sizeOf(svg, 0.36, 300, 380);
  const m = { l: W < 480 ? 38 : 46, r: W < 480 ? 86 : 120, t: 16, b: 28 };
  const S = seasonSeries(state.hemi);
  const all = [...S.winter, ...S.summer].filter(v => v != null);
  const lo = Math.floor(Math.min(...all) * 2) / 2, hi = Math.ceil(Math.max(...all) * 2) / 2;
  const x = i => m.l + (i / (N - 1)) * (W - m.l - m.r);
  const y = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
  for (let t = lo; t <= hi + 1e-9; t += 0.5) {
    el('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: Math.abs(t) < 1e-9 ? 'zero' : 'grid' }, svg);
    text(svg, m.l - 8, y(t) + 4, (Math.abs(t) < 1e-9 ? '0' : fmt(t, 1)) + '°', { 'text-anchor': 'end' });
  }
  for (let yr = 1880; yr <= 2020; yr += yearStep(W - m.l - m.r)) text(svg, x(yi(yr)), H - 8, yr, { 'text-anchor': 'middle' });
  const cW = css('--winter'), cS = css('--summer');
  const dots = el('g', {}, svg);
  for (const [arr, c] of [[S.winter, cW], [S.summer, cS]]) arr.forEach((v, i) => {
    if (v == null) return;
    const d = el('circle', { cx: x(i), cy: y(v), r: W < 600 ? 1.8 : 2.4, fill: c, opacity: 0.32 }, dots);
    if (animate && !reduceMotion) { d.style.opacity = 0; d.style.transition = `opacity .4s ${i * 8}ms`; requestAnimationFrame(() => requestAnimationFrame(() => (d.style.opacity = 0.32))); }
  });
  const rw = rolling(S.winter), rs = rolling(S.summer);
  const xs = Y.map((_, i) => x(i));
  for (const [r, c, delay] of [[rw, cW, 200], [rs, cS, 400]]) {
    const p = el('path', { d: linePath(xs, r.map(v => (v == null ? null : y(v)))), fill: 'none', stroke: c, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
    drawLine(p, animate, delay, 1800);
  }
  // direct labels at the line ends, nudged apart if they collide
  const lastW = rw.filter(v => v != null).at(-1), lastS = rs.filter(v => v != null).at(-1);
  let yw = y(lastW), ys = y(lastS);
  if (Math.abs(yw - ys) < 34) { const mid = (yw + ys) / 2; if (yw < ys) { yw = mid - 17; ys = mid + 17; } else { yw = mid + 17; ys = mid - 17; } }
  const lx = W - m.r + 10;
  for (const [yy, name, v, c] of [[yw, 'Winters', lastW, cW], [ys, 'Summers', lastS, cS]]) {
    const t = text(svg, lx, yy - 2, name, { class: 'lbl' }); t.style.fill = c;
    text(svg, lx, yy + 13, `${fmt(v, 1)}°C now`, { class: 'lbl2' });
  }
  // crosshair
  const cross = el('line', { y1: m.t, y2: H - m.b, stroke: css('--text-3'), 'stroke-width': 1, opacity: 0 }, svg);
  const hit = el('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent' }, svg);
  hit.addEventListener('mousemove', e => {
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(N - 1, Math.round(((e.clientX - r.left - m.l) / (W - m.l - m.r)) * (N - 1))));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('opacity', 0.6);
    const w = S.winter[i], s = S.summer[i];
    showTip(e, `<b>${Y[i]}</b><br><span style="color:${cW}">●</span> ${S.wName}: ${w == null ? 'n/a' : fmt(w) + '°C'}<br><span style="color:${cS}">●</span> ${S.sName}: ${s == null ? 'n/a' : fmt(s) + '°C'}`);
  });
  hit.addEventListener('mouseleave', () => { hideTip(); cross.setAttribute('opacity', 0); });

  // takeaways from the data
  const dW = mean(range(S.winter, 2016, 2025)) - mean(range(S.winter, 1951, 1980));
  const dS = mean(range(S.summer, 2016, 2025)) - mean(range(S.summer, 1951, 1980));
  const recent = Y.map((yr, i) => ({ yr, v: S.winter[i] })).filter(d => d.yr >= 2010 && d.v != null).sort((a, b) => a.v - b.v)[0];
  const sixties = mean(range(S.winter, 1960, 1969));
  const hemi = state.hemi === 'nh' ? 'northern' : 'southern';
  const faster = dW > dS ? 'Winters have warmed even more than summers. In the data, "colder winters" is a myth.' : 'Winters have warmed too, a little less than summers here.';
  $('takeaways').innerHTML = `
    <div class="s"><b>Summers: ${fmt(dS, 1)}°C</b>The last ten ${hemi} summers were ${dS.toFixed(1)}°C warmer than summers in 1951–1980.</div>
    <div class="w"><b>Winters: ${fmt(dW, 1)}°C</b>${faster}</div>
    <div><b>Cold winters still happen</b>${recent.v > sixties
      ? `But even the coldest ${hemi} winter since 2010 (${recent.yr}) was warmer than the average winter of the 1960s.`
      : `The coldest ${hemi} winter since 2010 (${recent.yr}) was about as cold as a typical 1960s winter, but such winters are now rare.`}</div>`;
}
document.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => {
  state.hemi = b.dataset.h;
  document.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x === b));
  renderSeasons(true);
}));

// ------------------------------------------------------------ 3. top ten + this year
function renderTop(animate) {
  const svg = $('topChart');
  const W = svg.clientWidth || 400, row = 30, H = row * 10 + 6;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('height', H); svg.innerHTML = '';
  const l = 56, r = 70, max = top10[0].v;
  top10.forEach((d, i) => {
    const yy = i * row + 4, w = (d.v / max) * (W - l - r);
    text(svg, l - 12, yy + 17, d.y, { 'text-anchor': 'end', class: 'lbl' });
    const b = el('rect', { x: l, y: yy + 4, width: w, height: row - 12, rx: 4, fill: color(d.v) }, svg);
    const v = text(svg, l + w + 8, yy + 17, `${fmt(d.v)}°C`, { class: 'lbl2' });
    if (animate && !reduceMotion) {
      b.style.transformBox = 'fill-box'; b.style.transformOrigin = 'left center'; b.style.transform = 'scaleX(0)';
      v.style.opacity = 0;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        b.style.transition = `transform .9s cubic-bezier(.2,.8,.2,1) ${i * 90}ms`; b.style.transform = 'scaleX(1)';
        v.style.transition = `opacity .4s ${i * 90 + 600}ms`; v.style.opacity = 1;
      }));
    }
    const hit = el('rect', { x: 0, y: yy, width: W, height: row, fill: 'transparent' }, svg);
    hit.addEventListener('mousemove', e => showTip(e, `<b>#${i + 1}: ${d.y}</b><br>${fmt(d.v)}°C warmer than the 1951–80 average`));
    hit.addEventListener('mouseleave', hideTip);
  });
}
function renderMonths() {
  const i = N - 1, y = Y[i];
  const tiles = [];
  let records = 0;
  data.months[i].forEach((v, m) => {
    if (v == null) return;
    const r = monthRank[i][m];
    if (r.rank === 1) records++;
    tiles.push(`<div class="month ${r.rank === 1 ? 'rec' : ''}"><div class="m">${MONTHS[m].slice(0, 3)}</div><div class="v">${fmt(v)}°</div><div class="r">${r.rank === 1 ? 'Hottest ever' : `#${r.rank} of ${r.of}`}</div></div>`);
  });
  $('months').innerHTML = tiles.join('');
  $('yearSub').textContent = `${records} month${records === 1 ? '' : 's'} of ${y} ${records === 1 ? 'was' : 'were'} the hottest ever recorded for ${records === 1 ? 'that month' : 'those months'}. Each tile ranks the month against the same month in every year since 1880.`;
}

// ------------------------------------------------------------ 4. heatmap
function renderHeat(animate) {
  const svg = $('heatmap');
  const W = svg.clientWidth || 900;
  const l = 30, r = 4, t = 4, b = 24;
  const cw = (W - l - r) / N, ch = Math.max(9, Math.min(18, cw * 1.7));
  const H = t + ch * 12 + b;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('height', H); svg.innerHTML = '';
  ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'].forEach((s, m) => { if (m % 2 === 0 || ch > 12) text(svg, l - 8, t + m * ch + ch * 0.72, s, { 'text-anchor': 'end' }); });
  for (let yr = 1880; yr <= 2020; yr += yearStep(W)) text(svg, l + yi(yr) * cw, H - 6, yr);
  const cols = [];
  for (let i = 0; i < N; i++) {
    const g = el('g', {}, svg);
    for (let m = 0; m < 12; m++) {
      const v = data.months[i][m];
      if (v == null) continue;
      el('rect', { x: l + i * cw, y: t + m * ch, width: cw + 0.4, height: ch + 0.4, fill: color(v) }, g);
    }
    if (animate && !reduceMotion) { g.style.opacity = 0; g.style.transition = `opacity .5s ${i * 12}ms`; cols.push(g); }
  }
  if (cols.length) requestAnimationFrame(() => requestAnimationFrame(() => cols.forEach(g => (g.style.opacity = 1))));
  const sel = el('rect', { width: cw + 2, height: ch + 2, fill: 'none', stroke: css('--text'), 'stroke-width': 1.5, opacity: 0, 'pointer-events': 'none' }, svg);
  const hit = el('rect', { x: l, y: t, width: W - l - r, height: ch * 12, fill: 'transparent' }, svg);
  hit.addEventListener('mousemove', e => {
    const rc = svg.getBoundingClientRect(), sx = W / rc.width;
    const i = Math.floor(((e.clientX - rc.left) * sx - l) / cw), m = Math.floor(((e.clientY - rc.top) * sx - t) / ch);
    if (i < 0 || i >= N || m < 0 || m > 11 || data.months[i][m] == null) { hideTip(); sel.setAttribute('opacity', 0); return; }
    sel.setAttribute('x', l + i * cw - 1); sel.setAttribute('y', t + m * ch - 1); sel.setAttribute('opacity', 1);
    const v = data.months[i][m], rk = monthRank[i][m];
    const story = rk.rank === 1 ? `the hottest ${MONTHS[m]} ever recorded` : rk.rank <= 10 ? `#${rk.rank} hottest ${MONTHS[m]} of ${rk.of}` : rk.rank > rk.of - 10 ? `one of the 10 coldest ${MONTHS[m]}s` : `#${rk.rank} of ${rk.of} ${MONTHS[m]}s`;
    showTip(e, `<b>${MONTHS[m]} ${Y[i]}</b>: ${fmt(v)}°C<br>${story}`);
  });
  hit.addEventListener('mouseleave', () => { hideTip(); sel.setAttribute('opacity', 0); });
  // colour scale legend
  const stopsCss = []; for (let v = -0.9; v <= 1.5001; v += 0.15) stopsCss.push(color(v));
  $('scale').style.background = `linear-gradient(90deg, ${stopsCss.join(',')})`;
}

// ------------------------------------------------------------ table view
{
  const rows = Y.map((y, i) => `<tr><td>${y}${data.partial[i] ? '*' : ''}</td><td>${fmt(annual[i])}</td><td>${data.nh.djf[i] == null ? '–' : fmt(data.nh.djf[i])}</td><td>${data.nh.jja[i] == null ? '–' : fmt(data.nh.jja[i])}</td><td>${data.sh.jja[i] == null ? '–' : fmt(data.sh.jja[i])}</td><td>${data.sh.djf[i] == null ? '–' : fmt(data.sh.djf[i])}</td></tr>`).reverse();
  $('dataTable').innerHTML = `<thead><tr><th>Year</th><th>World, year</th><th>North winter</th><th>North summer</th><th>South winter</th><th>South summer</th></tr></thead><tbody>${rows.join('')}</tbody>`;
}

// ------------------------------------------------------------ count-ups
function countUp(node) {
  const target = +node.dataset.count, dec = +node.dataset.dec || 0, pre = node.dataset.prefix || '';
  const from = target > 1000 ? 1880 : 0;
  if (reduceMotion) return;
  const t0 = performance.now(), dur = 1400;
  const step = now => {
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    node.textContent = pre + (from + (target - from) * e).toFixed(dec);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ------------------------------------------------------------ reveal + render
const charts = { barChart: renderBars, seasonChart: renderSeasons, topChart: renderTop, heatmap: renderHeat };
function renderAll(animateNew) {
  for (const [id, fn] of Object.entries(charts)) if (state.seen.has(id)) fn(false); else if (!animateNew) fn(false);
  updateLife();
}
renderMonths();
// draw everything once in its final state so the page is complete without JS animation
for (const fn of Object.values(charts)) fn(false);
updateLife();
const io = new IntersectionObserver(entries => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.classList.add('in');
    e.target.querySelectorAll('[data-count]').forEach(countUp);
    e.target.querySelectorAll('svg.chart').forEach(svg => {
      if (state.seen.has(svg.id) || !charts[svg.id]) return;
      state.seen.add(svg.id);
      charts[svg.id](true);
      if (svg.id === 'barChart') updateLife();
    });
    io.unobserve(e.target);
  }
}, { threshold: 0.18 });
document.querySelectorAll('.reveal').forEach(n => io.observe(n));
let rt;
addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => renderAll(false), 150); });
darkQuery.addEventListener('change', () => { setStops(); renderAll(false); });
window.__climate = { state, renderAll };
