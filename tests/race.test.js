import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTrack, poseAt, project } from '../public/js/shared/track.js';
import { TRACKS } from '../public/js/shared/tracks.js';
import { KARTS } from '../public/js/shared/karts.js';
import { STEP, createKart } from '../public/js/shared/kart.js';
import { COUNTDOWN, createRace, standings, stepRace } from '../public/js/shared/race.js';
import { ITEMS, createBoxes, itemWeights, pickItem, rocketWarning } from '../public/js/shared/items.js';

const tracks = TRACKS.map(buildTrack);
const track = buildTrack({ ...TRACKS[0], bank: 0, humps: [], points: TRACKS[0].points.map(([x, z]) => [x, z, 0]) });
const types = Object.keys(KARTS);
const bots = (level, n = 6) => Array.from({ length: n }, (_, i) => ({ name: `Bot ${i}`, level, kart: types[i % types.length] }));
const idle = { throttle: 0, brake: 0, steer: 0, use: false };

/** Race of parked humans, past the countdown, for testing items in isolation. */
function parked(n = 3) {
  const race = createRace(track, { drivers: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, human: true })), seed: 1, items: false });
  race.countdown = 0;
  stepRace(race, {});
  return race;
}
const place = (race, id, distance, lateral = 0) => {
  race.racers[id].kart = createKart(track, distance, lateral);
};
const run = (race, seconds, inputs = {}) => {
  const events = [];
  for (let i = 0; i < seconds / STEP; i++) {
    stepRace(race, inputs);
    events.push(...race.events.splice(0));
  }
  return events;
};
const give = (race, id, item) => {
  race.racers[id].item = item;
  race.racers[id].charges = ITEMS[item].charges;
};
const use = (race, id) => {
  stepRace(race, { [id]: { ...idle, use: true } });
  return race.events.splice(0);
};

test('nobody moves during the countdown', () => {
  const race = createRace(track, { drivers: bots('smart'), seed: 3 });
  const before = race.racers.map((r) => r.kart.x);
  const events = run(race, COUNTDOWN - 0.1);
  assert.deepEqual(race.racers.map((r) => r.kart.x), before);
  assert.deepEqual(events.map((e) => e.number), [2, 1]);
  assert.ok(run(race, 0.2).some((e) => e.type === 'go'));
});

for (const level of ['easy', 'smart']) {
  test(`${level} bots finish races on every track, use items and stay on the road`, () => {
    const used = {};
    let hits = 0;
    for (const on of tracks) {
      const times = [];
      const wins = {};
      let falls = 0;
      for (let seed = 1; seed <= 3; seed++) {
        const race = createRace(on, { drivers: bots(level), seed });
        for (let i = 0; i < 300 / STEP && !race.over; i++) {
          stepRace(race, {});
          for (const e of race.events.splice(0)) {
            if (e.type === 'use') used[e.item] = (used[e.item] ?? 0) + 1;
            if (e.type === 'hit') hits++;
            if (e.type === 'fall') falls++;
          }
          if (i % 30 === 0) {
            for (const r of race.racers) {
              assert.ok(Number.isFinite(r.kart.x + r.kart.y + r.kart.z + r.kart.vx));
              assert.ok(r.kart.fall > 0 || Math.abs(r.kart.road.lateral) < on.wallHalf + 0.5);
            }
          }
        }
        assert.ok(race.over, `${on.name} seed ${seed}: ${race.racers.map((r) => `${r.name} lap ${r.laps.lap}`).join(', ')}`);
        const order = standings(race);
        assert.deepEqual(order.map((r) => r.rank), [1, 2, 3, 4, 5, 6]);
        times.push(order[0].time, order[5].time);
        wins[order[0].type] = (wins[order[0].type] ?? 0) + 1;
      }
      console.log(`${level} ${on.name}: first..last ${times.map((t) => t.toFixed(0)).join(' ')}; falls ${falls}; winners ${JSON.stringify(wins)}`);
      assert.ok(falls < 14);
    }
    console.log(`${level}: hits ${hits}; used ${JSON.stringify(used)}`);
    for (const item of Object.keys(ITEMS)) assert.ok(used[item] > 0, `${item} was never used`);
    assert.ok(hits > 5);
  });
}

test('a burnout on the grid pays off at the start, without moving early', () => {
  const start = (hold) => {
    const race = createRace(track, { drivers: [{ name: 'P', human: true }], seed: 1, items: false });
    const k = race.racers[0].kart;
    const from = [k.x, k.z];
    const launches = [];
    for (let t = 0; t < COUNTDOWN + 1; t += STEP) {
      const input = { ...idle, throttle: 1, handbrake: race.countdown > 0 && race.countdown < hold };
      stepRace(race, { 0: input });
      launches.push(...race.events.splice(0).filter((e) => e.type === 'launch'));
      if (race.countdown > 0) assert.deepEqual([k.x, k.z], from);
    }
    return { speed: k.speed, launches: launches.length };
  };
  const plain = start(0);
  const good = start(1.5);
  const hot = start(2.9);
  assert.equal(good.launches, 1);
  assert.ok(good.speed > plain.speed * 1.2, `${good.speed} against ${plain.speed}`);
  assert.equal(hot.launches, 0);
  assert.equal(plain.launches, 0);
});

test('the same seed gives the same race', () => {
  const result = () => {
    const race = createRace(track, { drivers: bots('smart'), seed: 99, laps: 1 });
    run(race, 45);
    return race.racers.map((r) => [r.time, r.rank]);
  };
  assert.deepEqual(result(), result());
});

test('item chances: leaders get no rockets, last place gets more help', () => {
  assert.equal(itemWeights(0).rocket, 0);
  assert.ok(itemWeights(1).triple > itemWeights(0).triple);
  assert.ok(itemWeights(1).mine < itemWeights(0).mine);
  for (let i = 0; i < 1000; i++) assert.notEqual(pickItem(0, Math.random), 'rocket');
});

test('boxes sit on the road, clear of the boost pads', () => {
  const boxes = createBoxes(track);
  assert.equal(boxes.length, track.boxRows.length * 4);
  for (const b of boxes) {
    assert.ok(Math.abs(b.lateral) < track.roadHalf);
    for (const p of track.pads) assert.ok(Math.abs(b.distance - p.s * track.length) > 8);
  }
});

test('driving through a box rolls an item, then the box comes back', () => {
  const race = createRace(track, { drivers: [{ name: 'P', human: true }], seed: 5 });
  race.countdown = 0;
  const box = race.boxes[0];
  place(race, 0, box.distance, box.lateral);
  run(race, 0.1);
  assert.ok(race.racers[0].rolling > 0);
  assert.ok(box.wait > 4);
  run(race, 1.2);
  assert.ok(race.racers[0].item in ITEMS);
  place(race, 0, box.distance + 40);
  run(race, 5);
  assert.equal(box.wait, 0);
});

test('rocket chases and hits the racer one place ahead', () => {
  const race = parked(3);
  place(race, 0, 300, 4);
  place(race, 1, 240, -4);
  place(race, 2, 180, 0);
  for (const r of race.racers) r.laps.lap = 1;
  run(race, 0.05);
  // Sectors were skipped by teleporting, so set the order by hand.
  race.racers.forEach((r, i) => (r.rank = i + 1));
  give(race, 2, 'rocket');
  race.racers[2].kart.spin = 0;
  use(race, 2);
  assert.equal(race.objects[0].target, 1);
  assert.ok(rocketWarning(race, race.racers[1]) > 40);
  assert.equal(rocketWarning(race, race.racers[0]), null);
  const events = run(race, 2);
  const hit = events.filter((e) => e.type === 'hit');
  assert.deepEqual(hit.map((e) => [e.racer, e.cause, e.by]), [[1, 'rocket', 2]]);
  assert.equal(race.objects.length, 0);
});

test('shield blocks one hit', () => {
  const race = parked(2);
  place(race, 0, 200);
  place(race, 1, 206);
  give(race, 0, 'shield');
  use(race, 0);
  give(race, 1, 'pulse');
  const first = use(race, 1);
  assert.ok(first.some((e) => e.type === 'blocked' && e.racer === 0));
  assert.equal(race.racers[0].kart.spin, 0);
  run(race, 1);
  give(race, 1, 'pulse');
  assert.ok(use(race, 1).some((e) => e.type === 'hit' && e.racer === 0));
  assert.ok(race.racers[0].kart.spin > 0);
});

test('mine spares its owner at first, then hits whoever drives over it', () => {
  const race = parked(2);
  place(race, 0, 200);
  place(race, 1, 120);
  give(race, 0, 'mine');
  use(race, 0);
  const mine = race.objects[0];
  run(race, 0.5);
  assert.equal(race.racers[0].kart.spin, 0);
  place(race, 0, 260);
  run(race, 1);
  race.racers[1].kart = createKart(track, mine.distance, mine.lateral);
  const events = run(race, 0.1);
  assert.ok(events.some((e) => e.type === 'hit' && e.racer === 1 && e.cause === 'mine'));
  assert.ok(events.some((e) => e.type === 'explode'));
  assert.equal(race.objects.length, 0);
});

test('oil spins out a moving kart and is used up', () => {
  const race = parked(2);
  place(race, 0, 260);
  give(race, 0, 'oil');
  use(race, 0);
  place(race, 0, 420);
  place(race, 1, race.objects[0].distance - 9, race.objects[0].lateral);
  const events = run(race, 3, { 1: { ...idle, throttle: 1 } });
  assert.ok(events.some((e) => e.type === 'hit' && e.racer === 1 && e.cause === 'oil'));
  assert.equal(race.objects.length, 0);
});

test('a spinning kart loses control, recovers, and cannot be hit again straight away', () => {
  const race = parked(2);
  place(race, 0, 200);
  place(race, 1, 206);
  give(race, 1, 'pulse');
  use(race, 1);
  run(race, 0.5, { 0: { ...idle, throttle: 1 } });
  assert.ok(Math.abs(race.racers[0].kart.speed) < 1);
  run(race, 0.8);
  assert.equal(race.racers[0].kart.spin, 0);
  give(race, 1, 'pulse');
  use(race, 1);
  assert.equal(race.racers[0].kart.spin, 0, 'still safe');
  run(race, 1, { 0: { ...idle, throttle: 1 } });
  assert.ok(race.racers[0].kart.speed > 10);
});

test('triple nitro has three uses', () => {
  const race = parked(1);
  give(race, 0, 'triple');
  for (let i = 0; i < 3; i++) {
    assert.equal(race.racers[0].item, 'triple');
    use(race, 0);
  }
  assert.equal(race.racers[0].item, null);
});

test('a second box fills the spare slot; swapping and using the hand brings the spare up', () => {
  const race = createRace(track, { drivers: [{ name: 'P', human: true }], seed: 5 });
  race.countdown = 0;
  give(race, 0, 'shield');
  const box = race.boxes[0];
  place(race, 0, box.distance, box.lateral);
  run(race, 1.3);
  const me = race.racers[0];
  assert.equal(me.item, 'shield');
  assert.ok(me.spare in ITEMS, 'the roll went to the spare slot');
  me.spare = 'triple';
  me.spareCharges = 3;

  // Both slots full: another box gives nothing.
  place(race, 0, race.boxes[4].distance, race.boxes[4].lateral);
  run(race, 0.1);
  assert.equal(me.rolling, 0);

  stepRace(race, { 0: { ...idle, swap: true } });
  assert.ok(race.events.splice(0).some((e) => e.type === 'swap'));
  assert.equal(me.item, 'triple');
  assert.equal(me.spare, 'shield');

  for (let i = 0; i < 3; i++) use(race, 0);
  assert.equal(me.item, 'shield', 'the spare moved up once the hand was spent');
  assert.equal(me.spare, null);
  assert.equal(me.charges, 1);
});

test('karts that touch push apart', () => {
  const race = parked(2);
  const p = poseAt(track, 200);
  place(race, 0, 200);
  place(race, 1, 201);
  race.racers[0].kart.vx = p.tx * 20;
  race.racers[0].kart.vz = p.tz * 20;
  run(race, 0.2);
  const [a, b] = race.racers.map((r) => r.kart);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2);
  assert.ok(b.speed > 5);
});

test('a heavy kart shoves a light one further', () => {
  const race = createRace(track, { drivers: [{ name: 'A', human: true, kart: 'rhino' }, { name: 'B', human: true, kart: 'zipper' }], seed: 1, items: false });
  race.countdown = 0;
  stepRace(race, {});
  place(race, 0, 200);
  place(race, 1, 201.5);
  const [a, b] = race.racers.map((r) => r.kart);
  const before = [[a.x, a.z], [b.x, b.z]];
  stepRace(race, {});
  const moved = [a, b].map((k, i) => Math.hypot(k.x - before[i][0], k.z - before[i][1]));
  assert.ok(moved[1] > moved[0] * 2, moved.join());
});

test('reversing over the line does not gain positions', () => {
  const race = parked(2);
  place(race, 0, 5);
  place(race, 1, 20);
  run(race, 0.1);
  race.racers[0].laps = { ...race.racers[0].laps, lap: 1, sector: 0 };
  race.racers[1].laps = { ...race.racers[1].laps, lap: 1, sector: 0 };
  place(race, 0, -6);
  run(race, 0.05);
  assert.equal(race.racers[0].rank, 2);
});
