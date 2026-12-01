// Track geometry with no rendering: the browser, tests and (later) server and bots share it.
//
// Conventions: y is up, heading is (sin yaw, cos yaw), and positive "lateral" is to
// the RIGHT of the racing direction. Distances are measured on the flat (x, z) plan;
// height, slope (rise per metre forward) and bank (rise per metre right) come on top.

const SAMPLE_SPACING = 1;

export function buildTrack(def) {
  if (def.straight) return buildStraight(def);
  const dense = [];
  const n = def.points.length;
  for (let i = 0; i < n; i++) {
    const p = [-1, 0, 1, 2].map((k) => def.points[(i + k + n) % n].map((v, axis) => v * (axis < 2 ? (def.scale ?? 1) : 1)));
    for (let k = 0; k < 64; k++) dense.push([0, 1, 2].map((axis) => catmullRom(p.map((q) => q[axis]), k / 64)));
  }

  // Resample at equal distances so index and distance are interchangeable.
  const cumulative = [0];
  for (let i = 0; i < dense.length; i++) {
    const a = dense[i];
    const b = dense[(i + 1) % dense.length];
    cumulative.push(cumulative[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cumulative[dense.length];
  const count = Math.round(length / SAMPLE_SPACING);
  const step = length / count;
  const samples = [];
  for (let i = 0, j = 0; i < count; i++) {
    const d = i * step;
    while (cumulative[j + 1] < d) j++;
    const t = (d - cumulative[j]) / (cumulative[j + 1] - cumulative[j]);
    const a = dense[j];
    const b = dense[(j + 1) % dense.length];
    samples.push({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, y: a[2] + (b[2] - a[2]) * t, tx: 0, tz: 0 });
  }
  samples.forEach((p, i) => {
    const a = samples[(i - 1 + count) % count];
    const b = samples[(i + 1) % count];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    p.tx = (b.x - a.x) / len;
    p.tz = (b.z - a.z) / len;
  });

  // Smooth the heights, then work out slope, bend (+ = right, 1/radius) and bank.
  const around = (i) => samples[(i + count * 2) % count];
  const smooth = (pick, reach) => samples.map((_, i) => {
    let sum = 0;
    for (let k = -reach; k <= reach; k++) sum += pick(around(i + k));
    return sum / (reach * 2 + 1);
  });
  smooth((s) => s.y, 7).forEach((y, i) => (samples[i].y = y));
  for (const hump of def.humps ?? []) {
    samples.forEach((s, i) => {
      const off = ((i * step - hump.s * length + length * 1.5) % length) - length / 2;
      if (Math.abs(off) < hump.length / 2) s.y += (hump.height / 2) * (1 + Math.cos((off / hump.length) * Math.PI * 2));
    });
  }
  samples.forEach((s, i) => {
    const a = around(i - 3);
    const b = around(i + 3);
    s.slope = (b.y - a.y) / (6 * step);
    s.bend = Math.asin(Math.max(-1, Math.min(1, a.tx * b.tz - a.tz * b.tx))) / (6 * step);
  });
  smooth((s) => s.slope, 4).forEach((v, i) => (samples[i].slope = v));
  smooth((s) => s.bend, 4).forEach((v, i) => (samples[i].bend = v));
  smooth((s) => s.bend, 14).forEach((v, i) => (samples[i].bank = Math.max(-0.2, Math.min(0.2, -v * (def.bank ?? 0)))));

  const track = { ...def, samples, count, step, length };
  track.pads = def.boostPads.map((pad) => ({
    ...pad, ...poseAt(track, pad.s * length, pad.lateral), halfWidth: 2, halfLength: 2.5,
  }));
  return track;
}

/** A flat road along +z whose end joins its start (the kart is carried back; see kart.js). */
function buildStraight(def) {
  const length = def.straight;
  const count = Math.round(length / SAMPLE_SPACING);
  const step = length / count;
  const at = (i) => ({ x: 0, y: 0, z: i * step, tx: 0, tz: 1, slope: 0, bend: 0, bank: 0 });
  const track = { ...def, samples: Array.from({ length: count }, (_, i) => at(i)), count, step, length, end: at(count) };
  track.pads = def.boostPads.map((pad) => ({
    ...pad, ...poseAt(track, pad.s * length, pad.lateral), halfWidth: 2, halfLength: 2.5,
  }));
  return track;
}

/** The sample after i: round to the start on a loop, the far end on a straight. */
export const nextSample = (track, i) => track.samples[i + 1] ?? track.end ?? track.samples[0];

function catmullRom([a, b, c, d], t) {
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
}

/** Position and heading at a distance along the lap (any distance; it wraps). */
export function poseAt(track, distance, lateral = 0) {
  const f = (((distance / track.step) % track.count) + track.count) % track.count;
  const i = Math.floor(f) % track.count;
  const a = track.samples[i];
  const b = nextSample(track, i);
  const t = f - Math.floor(f);
  let tx = a.tx + (b.tx - a.tx) * t;
  let tz = a.tz + (b.tz - a.tz) * t;
  const len = Math.hypot(tx, tz);
  tx /= len;
  tz /= len;
  return {
    x: a.x + (b.x - a.x) * t - tz * lateral,
    z: a.z + (b.z - a.z) * t + tx * lateral,
    tx, tz, yaw: Math.atan2(tx, tz),
    ...surface(track, distance, lateral),
  };
}

/** Height, slope and bank of the road surface. */
export function surface(track, distance, lateral) {
  const f = (((distance / track.step) % track.count) + track.count) % track.count;
  const a = track.samples[Math.floor(f) % track.count];
  const b = nextSample(track, Math.floor(f) % track.count);
  const t = f - Math.floor(f);
  const bank = a.bank + (b.bank - a.bank) * t;
  return { y: a.y + (b.y - a.y) * t + lateral * bank, slope: a.slope + (b.slope - a.slope) * t, bank };
}

/** Is a distance inside one of the track's fraction ranges (track.open, track.tunnel)? */
export function within(track, ranges, distance) {
  if (!ranges) return false;
  const s = (((distance / track.length) % 1) + 1) % 1;
  return ranges.some(([a, b]) => s >= a && s <= b);
}

/**
 * The fastest speed from which every bend ahead can still be made.
 * steerRate: the kart's turn rate. decel: how hard the driver is willing to brake.
 */
export function safeSpeed(track, distance, steerRate, decel = 26) {
  let safe = Infinity;
  for (let d = 0; d <= 80; d += 4) {
    const s = track.samples[Math.floor((((distance + d) / track.step) % track.count) + track.count) % track.count];
    const corner = steerRate / Math.max(Math.abs(s.bend), 1e-4);
    safe = Math.min(safe, Math.sqrt(corner * corner + 2 * decel * d));
  }
  return safe;
}

/**
 * Nearest point on the centre line. Pass the previous result's index as `hint` to search
 * only nearby, which is fast and never snaps to a neighbouring piece of road.
 */
export function project(track, x, z, hint = -1) {
  const { samples, count } = track;
  const reach = hint < 0 ? Math.ceil(count / 2) : 20;
  const start = Math.max(0, hint);
  let index = start;
  let best = Infinity;
  for (let k = -reach; k <= reach; k++) {
    const i = (start + k + count) % count;
    const d = (samples[i].x - x) ** 2 + (samples[i].z - z) ** 2;
    if (d < best) {
      best = d;
      index = i;
    }
  }
  const p = samples[index];
  const dx = x - p.x;
  const dz = z - p.z;
  const along = dx * p.tx + dz * p.tz;
  const distance = (index * track.step + along + track.length) % track.length;
  return { index, distance, lateral: -dx * p.tz + dz * p.tx, tx: p.tx, tz: p.tz };
}
