// Luxembourg Transit Twin: simulation model
// An illustrative, deterministic hour-by-hour model of one week on a
// simplified Luxembourg City network. Nothing here is live data: demand and
// timetables are planning assumptions, sized against the public GTFS
// headline figures (daily departures more than doubled 2018 -> 2025).

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// Luxembourgish day names
export const DAY_LB = ['Méindeg', 'Dënschdeg', 'Mëttwoch', 'Donneschdeg', 'Freideg', 'Samschdeg', 'Sonndeg'];
export const DAY_LB_SHORT = ['Méi', 'Dën', 'Mët', 'Don', 'Fre', 'Sam', 'Son'];
export const HOURS = 168;

// Scene units: 1 unit is about 50 m. x grows east, z grows south.
// base = boardings in the weekday morning-peak hour.
export const STOPS = {
  luxexpo:      { name: 'Luxexpo',        lb: 'Luxexpo',       pos: [100, -46], base: 700 },
  kirchberg:    { name: 'Kirchberg',      lb: 'Kierchbierg',   pos: [62, -32],  base: 2300 },
  pontrouge:    { name: 'Pont Rouge',     lb: 'Rout Bréck',    pos: [44, -24],  base: 500 },
  hamilius:     { name: 'Hamilius',       lb: 'Hamilius',      pos: [0, -6],    base: 2900 },
  gare:         { name: 'Gare Centrale',  lb: 'Gare',          pos: [6, 46],    base: 3300 },
  clochedor:    { name: "Cloche d'Or",    lb: "Cloche d'Or",   pos: [-34, 92],  base: 1300 },
  findel:       { name: 'Findel Airport', lb: 'Findel',        pos: [134, -4],  base: 900 },
  merl:         { name: 'Merl',           lb: 'Merl',          pos: [-66, 10],  base: 650 },
  limpertsberg: { name: 'Limpertsberg',   lb: 'Lampertsbierg', pos: [-12, -54], base: 750 },
  howald:       { name: 'Howald',         lb: 'Houwald',       pos: [64, 94],   base: 600 },
};

// peak / off = headway in minutes. cap = passengers per vehicle.
// speed = scene units per minute (about 20 km/h tram, 17 km/h bus in town).
export const LINES = [
  { id: 'T1', name: 'Tram T1', mode: 'tram', color: '#00a3e0', cap: 420, peak: 6, off: 9, speed: 6.6, offset: 0,
    path: ['luxexpo', [84, -40], 'kirchberg', 'pontrouge', [18, -14], 'hamilius', [2, 22], 'gare', [-10, 68], 'clochedor'] },
  { id: '16', name: 'Bus 16 · Airport', mode: 'bus', color: '#7048a8', cap: 110, peak: 6, off: 12, speed: 5.6, offset: 3.2,
    path: ['gare', [2, 22], 'hamilius', [18, -14], 'pontrouge', 'kirchberg', [98, -14], 'findel'] },
  { id: '4', name: 'Bus 4 · Merl', mode: 'bus', color: '#d0467f', cap: 90, peak: 7, off: 12, speed: 5.6, offset: 0,
    path: ['merl', [-34, 4], 'hamilius', [-6, -30], 'limpertsberg'] },
  { id: '25', name: 'Bus 25 · Howald', mode: 'bus', color: '#16707f', cap: 100, peak: 5, off: 10, speed: 5.6, offset: -3.2,
    path: ['limpertsberg', [-6, -30], 'hamilius', [2, 22], 'gare', [40, 70], 'howald'] },
];

const MODE_WEIGHT = { tram: 3.2, bus: 1 };
const TURNOVER = 1.15;   // seats are re-used after riders get off mid-route
const GIVE_UP = 0.5;     // share of riders left behind who give up each hour

export const PLANS = [
  { id: 'base', name: 'Keep current plan', blurb: 'Today\'s timetable, unchanged.' },
  { id: 'tram', name: 'Tram every 4 min at peak', blurb: 'T1 peak headway 6 → 4 min, off-peak 9 → 7 min.',
    lines: { T1: { peak: 4, off: 7 } } },
  { id: 'airport', name: '+50% buses on line 16', blurb: 'Line 16 every 4 min at peak, 8 min off-peak.',
    lines: { '16': { peak: 4, off: 8 } } },
  { id: 'weekend', name: 'Double weekend service', blurb: 'Saturday and Sunday headways halved on every line.',
    weekend: 0.5 },
  { id: 'night', name: 'Add a night network', blurb: 'Every line runs every 30 min from 00:00 to 05:00.',
    night: 30 },
  { id: 'fares', name: 'Bring back fares', blurb: 'Counterfactual: pre-2020 fares, assumed −14% demand.',
    demand: 0.86 },
];

// Derived geometry ---------------------------------------------------------
export function pointOf(p) { return typeof p === 'string' ? STOPS[p].pos : p; }

for (const line of LINES) {
  line.stops = line.path.filter(p => typeof p === 'string');
  const pts = line.path.map(pointOf);
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  line.length = len;
  line.roundTripMin = (2 * len) / line.speed + 8; // + layover at both ends
}

export const STOP_LINES = {};
for (const key of Object.keys(STOPS)) STOP_LINES[key] = LINES.filter(l => l.stops.includes(key)).map(l => l.id);

// share of each stop's riders that use each line
const SHARE = {};
for (const [key, ids] of Object.entries(STOP_LINES)) {
  const ls = LINES.filter(l => ids.includes(l.id));
  const tot = ls.reduce((a, l) => a + MODE_WEIGHT[l.mode], 0);
  SHARE[key] = Object.fromEntries(ls.map(l => [l.id, MODE_WEIGHT[l.mode] / tot]));
}
export { SHARE };

// Demand shape --------------------------------------------------------------
const g = (x, mu, s) => Math.exp(-0.5 * ((x - mu) / s) ** 2);

export function demandShape(d, h) {
  const x = h + 0.5;
  if (d < 5) {
    if (h < 5) return d === 0 ? 0.02 : 0.03;
    let v = 0.1 + 1.0 * g(x, 8, 1.1) + 0.82 * g(x, 17.6, 1.4) + 0.36 * g(x, 12.8, 2.2) + 0.12 * g(x, 21, 1.8);
    if (d === 4) v += 0.12 * g(x, 21.5, 2);
    return v;
  }
  if (d === 5) {
    if (h < 5) return 0.09; // Friday night out
    return 0.08 + 0.52 * g(x, 14.5, 3.4) + 0.18 * g(x, 21.5, 1.8);
  }
  if (h < 5) return 0.07;
  return 0.05 + 0.34 * g(x, 14.5, 3.6);
}

// small, repeatable texture so the week doesn't look machine-made
function wobble(i, j) {
  const s = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
  return 1 + ((s - Math.floor(s)) - 0.5) * 0.12;
}

export function isPeak(d, h) { return d < 5 && ((h >= 6 && h < 9) || (h >= 16 && h < 19)); }

export function headway(line, d, h, plan) {
  const m = (plan.lines && plan.lines[line.id]) || {};
  const peak = m.peak ?? line.peak, off = m.off ?? line.off;
  let hw = null;
  if (d < 5) {
    if (isPeak(d, h)) hw = peak;
    else if (h >= 9 && h < 21) hw = off;
    else if (h === 5 || h >= 21) hw = off * 2;
  } else if (d === 5) {
    if (h >= 6) hw = off * 1.5;
  } else if (h >= 7 && h < 23) {
    hw = off * 2;
  }
  if (hw && d >= 5 && plan.weekend) hw *= plan.weekend;
  if (!hw && plan.night && h < 5) hw = plan.night;
  return hw;
}

export function periodLabel(d, h) {
  if (h < 5) return 'Night';
  if (d >= 5) return d === 5 ? 'Saturday' : 'Sunday';
  if (isPeak(d, h)) return h < 12 ? 'AM peak' : 'PM peak';
  if (h >= 21) return 'Evening';
  return 'Off-peak';
}

// Simulation ------------------------------------------------------------------
// Returns hourly arrays per line plus week totals. Deterministic, so the
// timeline can be scrubbed freely.
export function simulate(plan, growth = 0) {
  const dScale = (plan.demand ?? 1) * (1 + growth);
  const L = {};
  const tot = { demand: 0, served: 0, lost: 0, waitMinTimesRiders: 0, crowdedHours: 0, serviceHours: 0,
    vehicleHours: 0, cost: 0, departures: 0 };
  const network = { demand: new Float32Array(HOURS), cap: new Float32Array(HOURS), served: new Float32Array(HOURS),
    lost: new Float32Array(HOURS), vehicles: new Float32Array(HOURS), trams: new Float32Array(HOURS),
    departures: new Float32Array(HOURS) };

  for (const line of LINES) {
    const a = {
      demand: new Float32Array(HOURS), cap: new Float32Array(HOURS), served: new Float32Array(HOURS),
      lost: new Float32Array(HOURS), queue: new Float32Array(HOURS), lf: new Float32Array(HOURS),
      wait: new Float32Array(HOURS), vehicles: new Float32Array(HOURS), headway: new Float32Array(HOURS),
    };
    let carry = 0;
    for (let t = 0; t < HOURS; t++) {
      const d = Math.floor(t / 24), h = t % 24;
      let dem = 0;
      for (const s of line.stops) dem += STOPS[s].base * SHARE[s][line.id] * wobble(t, s.length);
      dem *= demandShape(d, h) * dScale;
      const hw = headway(line, d, h, plan);
      const n = hw ? 60 / hw : 0;                 // departures per hour, each direction
      const cap = n * 2 * line.cap * TURNOVER;
      const want = dem + carry;
      const served = Math.min(want, cap);
      const over = want - served;
      const lost = n ? over * GIVE_UP : dem;      // no service: everyone is lost
      carry = n ? over - lost : 0;
      const vehicles = n ? Math.ceil((n * line.roundTripMin) / 60) : 0;
      const wait = n ? hw / 2 + Math.min(30, (carry / Math.max(cap, 1)) * 60) : 0;

      a.demand[t] = dem; a.cap[t] = cap; a.served[t] = served; a.lost[t] = lost; a.queue[t] = carry;
      a.lf[t] = cap ? want / cap : (dem > 0 ? 9 : 0); a.wait[t] = wait; a.vehicles[t] = vehicles; a.headway[t] = hw || 0;

      network.demand[t] += dem; network.cap[t] += cap; network.served[t] += served; network.lost[t] += lost;
      network.vehicles[t] += vehicles; network.departures[t] += n * 2;
      if (line.mode === 'tram') network.trams[t] += vehicles;

      tot.demand += dem; tot.served += served; tot.lost += lost; tot.departures += n * 2;
      tot.waitMinTimesRiders += wait * served;
      if (n) { tot.serviceHours++; if (a.lf[t] > 0.85) tot.crowdedHours++; }
      tot.vehicleHours += vehicles;
      tot.cost += vehicles * (line.mode === 'tram' ? 230 : 105);
    }
    L[line.id] = a;
  }

  // cumulative series for the "to date" counters
  const cum = { served: new Float32Array(HOURS + 1), lost: new Float32Array(HOURS + 1) };
  for (let t = 0; t < HOURS; t++) {
    cum.served[t + 1] = cum.served[t] + network.served[t];
    cum.lost[t + 1] = cum.lost[t] + network.lost[t];
  }
  network.lf = network.demand.map((v, t) => (network.cap[t] ? v / network.cap[t] : (v > 0 ? 9 : 0)));

  const avgWait = tot.waitMinTimesRiders / Math.max(tot.served, 1);
  // measured against the riders who would travel with free fares, so a plan
  // that scares riders away is not rewarded for the emptier vehicles
  const potential = tot.demand / (plan.demand ?? 1);
  const servedRate = tot.served / Math.max(potential, 1);
  const waitScore = Math.max(0, Math.min(1, 1 - (avgWait - 2.5) / 12));
  const comfort = 1 - tot.crowdedHours / Math.max(tot.serviceHours, 1);
  const score = 100 * (0.55 * servedRate + 0.25 * waitScore + 0.2 * comfort);

  return { plan, growth, lines: L, network, cum, totals: { ...tot, avgWait, servedRate, comfort, score,
    co2: co2Tonnes(tot.served), carTrips: tot.served * CAR_SHARE } };
}

// Riders who would otherwise drive: 0.45 of trips, avg 5.5 km, 0.17 kg CO2 per car-km
export const CAR_SHARE = 0.45;
export function co2Tonnes(trips) { return (trips * CAR_SHARE * 5.5 * 0.17) / 1000; }

// Riders standing at a stop right now (for the 3D pillars and tooltips).
export function stopCrowd(sim, key, t) {
  let v = 0;
  for (const id of STOP_LINES[key]) {
    const a = sim.lines[id];
    const share = SHARE[key][id] * STOPS[key].base / lineBase(id);
    const waitH = (a.headway[t] ? a.wait[t] : 20) / 60;
    v += share * (a.demand[t] * Math.min(waitH, 0.5) + a.queue[t]);
  }
  return v;
}
const _lb = {};
function lineBase(id) {
  if (_lb[id]) return _lb[id];
  const line = LINES.find(l => l.id === id);
  return (_lb[id] = line.stops.reduce((a, s) => a + STOPS[s].base * SHARE[s][id], 0));
}

// Load at a station = ridership-weighted load factor of the lines that serve it
export function stationLoad(sim, key, t) {
  let w = 0, v = 0;
  for (const id of STOP_LINES[key]) {
    const s = SHARE[key][id];
    w += s; v += s * Math.min(sim.lines[id].lf[t], 2);
  }
  return w ? v / w : 0;
}

export function loadStatus(lf) {
  if (lf >= 8) return { key: 'none', label: 'no service' };
  if (lf > 1) return { key: 'over', label: 'overflowing' };
  if (lf > 0.85) return { key: 'crowded', label: 'crowded' };
  if (lf > 0.6) return { key: 'busy', label: 'busy' };
  return { key: 'flow', label: 'flowing' };
}
