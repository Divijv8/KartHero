import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTrack, poseAt, project, safeSpeed, surface, within } from '../public/js/shared/track.js';
import { BURNOUT, STEP, TUNING, createKart, overheated, stepKart, resetKart } from '../public/js/shared/kart.js';
import { TEST_TRACK, TRACKS } from '../public/js/shared/tracks.js';
import { KARTS, applyKart, statBars } from '../public/js/shared/karts.js';
import { createLaps, stepLaps } from '../public/js/shared/laps.js';

const tracks = TRACKS.map(buildTrack);
const track = buildTrack({ ...TRACKS[0], bank: 0, humps: [], points: TRACKS[0].points.map(([x, z]) => [x, z, 0]) }); // a flat one, for plain physics
const idle = { throttle: 0, brake: 0, steer: 0 };
const run = (kart, input, seconds, on = track) => {
  for (let i = 0; i < seconds / STEP; i++) stepKart(kart, input, on);
};
const at = (distance, lateral = 0) => createKart(track, distance, lateral);

for (const t of tracks) {
  test(`${t.name}: corners fit the walls, roads only cross with clearance`, () => {
    const tightest = 1 / Math.max(...t.samples.map((p) => Math.abs(p.bend)));
    const steepest = Math.max(...t.samples.map((p) => Math.abs(p.slope)));
    const heights = t.samples.map((p) => p.y);
    console.log(`${t.name}: ${t.length.toFixed(0)} m, tightest radius ${tightest.toFixed(1)}, climb ${(Math.max(...heights) - Math.min(...heights)).toFixed(0)} m, steepest ${(steepest * 100).toFixed(0)}%`);
    assert.ok(tightest > t.wallHalf * 1.25, `tightest radius ${tightest}`);
    assert.ok(steepest < 0.3 && Math.max(...heights) - Math.min(...heights) > 5);
    for (let i = 0; i < t.count; i++) {
      for (let j = i + 1; j < t.count; j++) {
        if (Math.min(j - i, t.count - (j - i)) < 90) continue;
        const a = t.samples[i];
        const b = t.samples[j];
        const apart = Math.hypot(a.x - b.x, a.z - b.z);
        assert.ok(apart > t.wallHalf * 2 + 2 || Math.abs(a.y - b.y) > 9, `samples ${i} and ${j}: ${apart.toFixed(0)} apart, ${(a.y - b.y).toFixed(1)} high`);
      }
    }
    // The start needs a flat, straight grid.
    for (let d = -40; d < 12; d += 4) {
      const p = t.samples[(Math.round(d / t.step) + t.count) % t.count];
      assert.ok(Math.abs(p.slope) < 0.06 && Math.abs(p.bend) < 1 / 60, `grid at ${d}: slope ${p.slope}, bend ${p.bend}`);
    }
    // A boost pad is never far away.
    const pads = t.pads.map((p) => p.s).sort((x, y) => x - y);
    const gaps = pads.map((v, i) => (i + 1 < pads.length ? pads[i + 1] - v : 1 + pads[0] - v) * t.length);
    assert.ok(Math.max(...gaps) < 225, `longest gap between boost pads ${Math.max(...gaps).toFixed(0)} m`);
    for (const s of t.boxRows) for (const p of t.pads) assert.ok(Math.abs(s - p.s) * t.length > 8);
  });
}

test('project is the inverse of poseAt, and right is positive', () => {
  for (const d of [0.3, 50, 222.2, track.length - 1]) {
    const p = poseAt(track, d, 4);
    const r = project(track, p.x, p.z);
    assert.ok(Math.abs(r.distance - d) < 1.5);
    assert.ok(Math.abs(r.lateral - 4) < 0.2);
  }
  assert.ok(poseAt(track, 20, 5).x < -4, 'heading +z, right is -x');
});

test('reaches top speed, coasts down, brakes and reverses', () => {
  const k = at(0);
  run(k, { ...idle, throttle: 1 }, 2);
  assert.ok(k.speed > 20 && k.speed <= TUNING.maxSpeed + 0.01, `speed ${k.speed}`);
  const before = k.speed;
  run(k, idle, 0.5);
  assert.ok(k.speed < before);
  run(k, { ...idle, brake: 1 }, 1.2);
  assert.ok(k.speed < 0 && k.speed >= -TUNING.reverseSpeed, `speed ${k.speed}`);
});

test('steering right moves right', () => {
  const k = at(0);
  run(k, { ...idle, throttle: 1, steer: 0.3 }, 1);
  assert.ok(k.road.lateral > 0.3, `lateral ${k.road.lateral}`);
});

test('grass slows the kart', () => {
  const k = at(0, 9);
  run(k, { ...idle, throttle: 1 }, 2);
  assert.ok(k.offroad);
  assert.ok(k.speed <= TUNING.offroadSpeed + 0.5);
});

test('boost pad gives a boost', () => {
  const k = at(track.pads[0].s * track.length - 10);
  let peak = 0;
  for (let i = 0; i < 1.5 / STEP; i++) {
    stepKart(k, { ...idle, throttle: 1 }, track);
    peak = Math.max(peak, k.speed);
  }
  assert.ok(peak > TUNING.maxSpeed, `peak ${peak}`);
});

test('nothing escapes the walls or turns into NaN under random input', () => {
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const k = at(0);
  for (let i = 0; i < 600; i++) {
    run(k, {
      throttle: rand() > 0.2 ? 1 : 0, brake: rand() > 0.85 ? 1 : 0, steer: rand() * 2 - 1, handbrake: rand() > 0.75,
    }, 0.25);
    assert.ok(Number.isFinite(k.x + k.z + k.yaw + k.vx + k.vz));
    const p = project(track, k.x, k.z);
    assert.ok(Math.abs(p.lateral) <= track.wallHalf, `lateral ${p.lateral}`);
  }
  resetKart(k, track);
  assert.ok(Math.abs(k.road.lateral) < 0.2 && k.speed === 0);
});

test('a kart pushed into a wall head-on can drive away', () => {
  const k = at(20);
  k.yaw -= Math.PI / 2;
  run(k, { ...idle, throttle: 1, steer: -1 }, 2);
  const from = k.road.distance;
  run(k, { ...idle, throttle: 1 }, 2);
  assert.ok(Math.abs(k.road.distance - from) > 8, `moved ${k.road.distance - from}`);
});

test('hard cornering never gains free speed', () => {
  const open = { ...track, pads: [], wallHalf: 1e6, roadHalf: 1e6 };
  const k = createKart(open, 0);
  run(k, { ...idle, throttle: 1 }, 2, open);
  run(k, { ...idle, throttle: 1, steer: 1 }, 4, open);
  assert.ok(Math.hypot(k.vx, k.vz) <= TUNING.maxSpeed + 0.1);
  assert.ok(k.speed > TUNING.maxSpeed * 0.75, `speed ${k.speed}`);
});

/** Aims at a point ahead and brakes for bends. */
function autopilot(k, on, tuning = TUNING) {
  const reach = 8 + k.speed * 0.4;
  const look = poseAt(on, k.road.distance + reach);
  const want = Math.atan2(look.x - k.x, look.z - k.z);
  const err = -Math.atan2(Math.sin(want - k.yaw), Math.cos(want - k.yaw)); // + = right
  const turn = (2 * Math.sin(err) * Math.max(k.speed, 5)) / reach;
  const safe = safeSpeed(on, k.road.distance, tuning.steerRate * 0.93);
  return { throttle: k.speed > safe ? 0 : 1, brake: k.speed > safe + 1.5 ? 1 : 0, steer: Math.max(-1, Math.min(1, turn / tuning.steerRate)) };
}

function lap(on, type) {
  const tuning = Object.create(TUNING);
  applyKart(tuning, type);
  const k = createKart(on);
  const laps = createLaps();
  const seen = { hits: 0, falls: 0, air: 0, jump: 0, braked: 0, top: 0 };
  for (let i = 0; i < 200 / STEP && laps.lap < 3; i++) {
    const input = autopilot(k, on, tuning);
    stepKart(k, input, on, tuning);
    if (k.hit > 4) seen.hits++;
    if (k.rescued) seen.falls++;
    if (k.air) seen.air += STEP;
    if (input.brake) seen.braked += STEP;
    seen.jump = Math.max(seen.jump, k.y - k.road.y);
    seen.top = Math.max(seen.top, k.speed);
    assert.ok(Number.isFinite(k.x + k.y + k.z + k.vy));
    stepLaps(laps, k.road.distance, on.length, STEP);
  }
  assert.equal(laps.lap, 3, `stuck on lap ${laps.lap}, ${k.road.distance} of ${on.length}`);
  return { best: laps.best, ...seen };
}

for (const t of tracks) {
  test(`${t.name}: every kart can lap it cleanly, and they are close in pace`, () => {
    const results = Object.keys(KARTS).map((type) => [type, lap(t, type)]);
    console.log(`${t.name}: ${results.map(([k, r]) => `${k} ${r.best.toFixed(2)}`).join(', ')}; air ${results[0][1].air.toFixed(1)} s, highest jump ${results[0][1].jump.toFixed(1)} m, braking ${results[0][1].braked.toFixed(1)} s`);
    for (const [type, r] of results) {
      assert.equal(r.falls, 0, `${type} fell`);
      assert.ok(r.hits < 3, `${type} hit walls ${r.hits} times`);
      assert.ok(r.best > 15 && r.best < 60);
    }
    const times = results.map(([, r]) => r.best);
    assert.ok(Math.max(...times) / Math.min(...times) < 1.06, 'no kart is hopeless or unbeatable');
  });
}

test('kart stats do what they say', () => {
  const launch = (type) => {
    const tuning = Object.create(TUNING);
    applyKart(tuning, type);
    const k = at(0);
    for (let i = 0; i < 0.8 / STEP; i++) stepKart(k, { ...idle, throttle: 1 }, track, tuning);
    return { early: k.speed, top: tuning.maxSpeed, turn: tuning.steerRate, boost: tuning.boostSpeed };
  };
  const [comet, zipper, javelin, rhino] = Object.keys(KARTS).map(launch);
  assert.ok(zipper.early > comet.early && comet.early > javelin.early);
  assert.ok(javelin.top > rhino.top && rhino.top > comet.top && comet.top > zipper.top);
  assert.ok(zipper.turn > comet.turn && comet.turn > javelin.turn);
  assert.ok(javelin.top > zipper.top * 1.15, 'top speeds are clearly apart');
  assert.ok(zipper.boost > comet.boost && comet.boost > rhino.boost && rhino.boost > javelin.boost);
  for (const key of Object.keys(KARTS)) for (const v of Object.values(statBars(key))) assert.ok(v > 0 && v <= 1);
});

/** A straight-ish loop with one hill profile, to test slopes. */
const hilly = (heights) => buildTrack({
  roadHalf: 8, wallHalf: 12, bank: 0, boostPads: [], boxRows: [],
  points: [[0, 0], [0, 100], [0, 200], [0, 300], [-60, 360], [-120, 300], [-120, 200], [-120, 100], [-120, 0], [-60, -60]].map(([x, z], i) => [x, z, heights[i] ?? 0]),
});

test('climbing is slower and descending faster than the flat', () => {
  const speedOn = (heights) => {
    const t = hilly(heights);
    const k = createKart(t, 90);
    for (let i = 0; i < 2.6 / STEP; i++) stepKart(k, { ...idle, throttle: 1 }, t);
    return k.speed;
  };
  const flat = speedOn([]);
  const up = speedOn([0, 0, 12, 24, 24, 12]);
  const down = speedOn([24, 24, 12, 0, 0, 12]);
  assert.ok(up < flat - 1.5 && down > flat + 1.5, `up ${up}, flat ${flat}, down ${down}`);
});

test('a parked kart does not roll away on a slope', () => {
  const t = hilly([0, 0, 12, 24, 24, 12]);
  const k = createKart(t, 150);
  for (let i = 0; i < 2 / STEP; i++) stepKart(k, idle, t);
  assert.ok(Math.abs(k.speed) < 0.1);
});

test('a sharp crest launches a fast kart, a slow one stays down, and both land on the road', () => {
  const t = hilly([0, 0, 30, 0]);
  const crest = (speed) => {
    const k = createKart(t, 185);
    k.vz = speed;
    let air = 0;
    let landed = 0;
    for (let i = 0; i < 2.5 / STEP; i++) {
      stepKart(k, { ...idle, throttle: speed > 20 ? 1 : 0 }, t);
      if (k.air) air += STEP;
      landed = Math.max(landed, k.landed);
      assert.ok(k.y >= surface(t, k.road.distance, k.road.lateral).y - 0.01);
    }
    return { air, landed };
  };
  const fast = crest(55);
  assert.ok(fast.air > 0.3 && fast.landed > 1, JSON.stringify(fast));
  assert.equal(crest(12).air, 0);
});

test('open edges: drive off, fall, and get put back on the road', () => {
  const t = buildTrack({ ...TRACKS.find((d) => d.id === 'sky'), open: [[0, 1]] });
  const k = createKart(t, 30);
  let rescued = 0;
  let lowest = Infinity;
  const started = k.y;
  for (let i = 0; i < 5 / STEP; i++) {
    stepKart(k, { ...idle, throttle: rescued ? 0 : 1, steer: rescued ? 0 : 1 }, t);
    lowest = Math.min(lowest, k.y);
    if (k.rescued) rescued++;
  }
  assert.equal(rescued, 1);
  assert.ok(lowest < started - 10);
  assert.ok(Math.abs(k.road.lateral) < 1 && k.fall === 0 && Math.abs(k.y - k.road.y) < 0.01);
});

test('where the road crosses itself, karts stay on their own level', () => {
  const t = tracks.find((d) => d.id === 'sky');
  for (let d = 0; d < t.length; d += 5) {
    const k = createKart(t, d);
    assert.ok(Math.abs(((k.road.distance - d + t.length * 1.5) % t.length) - t.length / 2) < 1.5, `at ${d}`);
  }
});

const smoke = { throttle: 1, brake: 0, steer: 0, handbrake: true };
const go = { throttle: 1, brake: 0, steer: 0, handbrake: false };

test('burnout: the kart stays put, and letting go launches it harder than a plain start', () => {
  const plain = at(0);
  run(plain, go, 0.6);
  const k = at(0);
  const from = [k.x, k.z];
  run(k, smoke, 1.6);
  assert.ok(k.burning && k.burnout > 1.5);
  assert.ok(Math.hypot(k.x - from[0], k.z - from[1]) < 0.1 && Math.abs(k.speed) < 0.1);
  stepKart(k, go, track);
  assert.ok(k.launched > 0.9 && k.boost > 0.5 && !k.burning && k.burnout === 0);
  run(k, go, 0.6);
  assert.ok(k.speed > plain.speed * 1.5, `${k.speed} against ${plain.speed}`);
});

test('burnout: too short, too long, or letting go of the throttle pays nothing', () => {
  for (const [seconds, release] of [[BURNOUT.ready - 0.2, go], [BURNOUT.hot + 0.3, go], [1.5, idle]]) {
    const k = at(0);
    run(k, smoke, seconds);
    assert.equal(overheated(k), seconds > BURNOUT.hot);
    stepKart(k, release, track);
    assert.equal(k.boost, 0, `after ${seconds} s`);
    assert.equal(k.burnout, 0);
  }
});

test('burnout: steering makes it spin on the spot, with no wall or road trouble', () => {
  const k = at(100);
  const from = [k.x, k.z];
  const yaw = k.yaw;
  run(k, { ...smoke, steer: 1 }, 3);
  assert.ok(yaw - k.yaw > 4, `turned ${yaw - k.yaw}`);
  assert.ok(Math.hypot(k.x - from[0], k.z - from[1]) < 2.2);
  const wall = at(100, 10.5);
  run(wall, { ...smoke, steer: -1 }, 3);
  assert.ok(Math.abs(wall.road.lateral) < track.wallHalf);
});

test('burnout works on a hill without rolling away', () => {
  const t = tracks.find((d) => d.id === 'frost');
  const k = createKart(t, t.length * 0.25);
  const from = [k.x, k.z];
  for (let i = 0; i < 2 / STEP; i++) stepKart(k, smoke, t);
  assert.ok(Math.hypot(k.x - from[0], k.z - from[1]) < 0.1 && Math.abs(k.y - k.road.y) < 0.01);
});

test('handbrake on the move: stops much sooner than coasting, slides, and gives no boost', () => {
  const roll = (input, seconds) => {
    const k = at(0);
    run(k, { ...idle, throttle: 1 }, 1.2);
    run(k, input, seconds);
    return k;
  };
  const coast = roll(idle, 1);
  const braked = roll({ ...idle, handbrake: true }, 1);
  assert.ok(braked.speed < coast.speed - 8 && braked.speed >= 0, `${braked.speed} against ${coast.speed}`);
  const turning = { ...idle, handbrake: true, steer: 1 };
  const slide = roll(turning, 0.5);
  const normal = roll({ ...turning, handbrake: false }, 0.5);
  const sideways = (k) => Math.abs(-k.vx * Math.cos(k.yaw) + k.vz * Math.sin(k.yaw));
  assert.ok(slide.skidding && sideways(slide) > sideways(normal) * 1.5, `${sideways(slide)} against ${sideways(normal)}`);
  assert.equal(slide.boost, 0);
  const stopped = roll({ ...idle, handbrake: true }, 4);
  assert.ok(Math.abs(stopped.speed) < 0.1, 'holds still');
});

test('test straight: flat, holds top speed, and joins its ends without a break', () => {
  const t = buildTrack(TEST_TRACK);
  const k = createKart(t);
  const laps = createLaps();
  let wraps = 0;
  let slowest = Infinity;
  for (let i = 0; i < 160 / STEP; i++) {
    const before = { z: k.z, d: k.road.distance };
    stepKart(k, { ...idle, throttle: 1 }, t);
    stepLaps(laps, k.road.distance, t.length, STEP);
    if (Math.abs(k.z - before.z) > 100) wraps++;
    const moved = (k.road.distance - before.d + t.length * 1.5) % t.length - t.length / 2;
    assert.ok(moved >= 0 && moved < 1, `moved ${moved}`);
    assert.ok(Math.abs(k.x) < 1e-6 && k.z >= 0 && k.z < t.length && !k.air && k.hit === 0);
    if (i > 5 / STEP) slowest = Math.min(slowest, k.speed);
  }
  assert.ok(wraps >= 2 && laps.lap >= 2, `${wraps} wraps, lap ${laps.lap}`);
  assert.ok(slowest > TUNING.maxSpeed - 0.1, `slowest ${slowest}`);
  // Backwards over the join, and the walls, work too.
  const back = createKart(t, 4);
  run(back, { ...idle, brake: 1 }, 2, t);
  assert.ok(back.z > t.length / 2 && back.speed < -5);
  run(back, { ...idle, throttle: 1, steer: 1 }, 6, t);
  assert.ok(Math.abs(back.road.lateral) <= t.wallHalf && Number.isFinite(back.z));
});

test('reversing over the line does not count laps', () => {
  const laps = createLaps();
  const L = 600;
  for (const d of [599, 1, 599, 1, 599, 1]) stepLaps(laps, d, L, 0.1);
  assert.equal(laps.lap, 1);
  for (let d = 1; d < 600; d += 5) stepLaps(laps, d, L, 0.1);
  stepLaps(laps, 1, L, 0.1);
  assert.equal(laps.lap, 2);
});
