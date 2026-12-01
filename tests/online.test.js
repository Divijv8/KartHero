import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RaceSession, LEAD_IN } from '../src/session.js';
import { STEP, TUNING, createKart, stepKart } from '../public/js/shared/kart.js';
import { applyKart } from '../public/js/shared/karts.js';
import { ITEMS } from '../public/js/shared/items.js';
import { createRace, stepRace } from '../public/js/shared/race.js';
import { poseAt, safeSpeed } from '../public/js/shared/track.js';
import { SEND_MS, packKart, packObject, unpackKart, unpackObject } from '../public/js/shared/wire.js';

const people = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, kart: ['comet', 'zipper', 'javelin', 'rhino'][i % 4], flag: 'fox' }));
const start = (n, bots = 'none', trackId = 'meadow') => new RaceSession({ trackId, players: people(n), bots, seed: 5, now: 0 });

/** A stand-in for a browser: drives its own kart and reports it 20 times a second. */
class Browser {
  constructor(session, id) {
    Object.assign(this, { session, id });
    this.racer = session.seats.get(id).racer.id;
    this.kart = { ...createKart(session.track), ...structuredClone(session.race.racers[this.racer].kart) };
    this.tuning = Object.create(TUNING);
    applyKart(this.tuning, session.race.racers[this.racer].type);
    this.corrections = 0;
  }
  drive(seconds) {
    if (this.session.race.countdown > 0) return;
    const { track } = this.session;
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      const k = this.kart;
      const reach = 8 + k.speed * 0.4;
      const look = poseAt(track, k.road.distance + reach);
      const want = Math.atan2(look.x - k.x, look.z - k.z);
      const err = -Math.atan2(Math.sin(want - k.yaw), Math.cos(want - k.yaw));
      const turn = (2 * Math.sin(err) * Math.max(k.speed, 5)) / reach;
      const safe = safeSpeed(track, k.road.distance, this.tuning.steerRate * 0.93);
      stepKart(k, { throttle: k.speed > safe ? 0 : 1, brake: k.speed > safe + 1.5 ? 1 : 0, steer: Math.max(-1, Math.min(1, turn / this.tuning.steerRate)) }, track, this.tuning);
    }
  }
  report(now) {
    const fix = this.session.report(this.id, now + 12345, packKart(this.kart), now);
    if (!fix) return;
    this.corrections++;
    Object.assign(this.kart, createKart(this.session.track), unpackKart(fix.k));
    const road = this.session.race.racers[this.racer].kart.road;
    this.kart.road = { ...road };
    this.kart.speed = 0;
  }
}

/** Runs time forward. `online` picks who is connected at a moment. */
function play(session, browsers, until, { online = () => true, onSnapshot = () => {} } = {}) {
  let now = session.last;
  while (now < until && !session.over) {
    now += SEND_MS;
    for (const b of browsers) {
      if (!online(b, now)) continue;
      b.drive(SEND_MS / 1000);
      b.report(now);
    }
    session.tick(now);
    onSnapshot(session.snapshot(now), now);
  }
  return now;
}

test('karts and objects survive the trip over the wire', () => {
  const k = createKart(start(1).track, 100, 2);
  Object.assign(k, { vx: 12.345, vz: -3.2, vy: 1, steer: -0.4, air: true, boost: 1, skidding: true, yaw: k.yaw + 20 });
  const u = unpackKart(JSON.parse(JSON.stringify(packKart(k))));
  assert.ok(Math.abs(u.x - k.x) < 0.01 && Math.abs(u.vx - 12.345) < 0.01);
  assert.ok(Math.abs(Math.sin(u.yaw) - Math.sin(k.yaw)) < 0.01);
  assert.deepEqual([u.on.air, u.on.boost, u.on.skidding, u.on.fall, u.on.burning], [true, true, true, false, false]);
  for (const bad of [null, [], [1, 2], Array(9).fill('1'), Array(9).fill(NaN), [...Array(8).fill(1), 1e9], Array(9).fill(1e9), [...Array(8).fill(1), 1.5]]) {
    assert.equal(unpackKart(JSON.parse(JSON.stringify(bad))), null);
  }
  const o = { id: 3, kind: 'mine', owner: 1, target: null, x: 1, y: 2, z: 3, yaw: 0.5, slope: 0.1, bank: 0, distance: 9, lateral: 2, age: 1 };
  assert.deepEqual(unpackObject(packObject(o)), o);
});

test('two players and bots finish a whole race on every map, with no false corrections', () => {
  for (const trackId of ['meadow', 'frost', 'sky', 'canyon', 'neon']) {
    const session = start(2, 'smart', trackId);
    const browsers = people(2).map((p) => new Browser(session, p.id));
    let biggest = 0;
    let total = 0;
    let count = 0;
    const began = performance.now();
    const end = play(session, browsers, 300_000, {
      onSnapshot: (s) => {
        const size = JSON.stringify(s).length;
        biggest = Math.max(biggest, size);
        total += size;
        count++;
      },
    });
    const cpu = (performance.now() - began) / (end / 1000);
    assert.ok(session.over, `${trackId} never ended`);
    const rows = session.results();
    console.log(`${trackId}: ended ${(end / 1000).toFixed(0)} s; corrections ${browsers.map((b) => b.corrections)}; snapshot avg ${(total / count).toFixed(0)} max ${biggest} bytes; ${cpu.toFixed(1)} ms CPU per second (both browsers included)`);
    assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3, 4, 5, 6]);
    for (const b of browsers) {
      assert.equal(b.corrections, 0);
      assert.ok(rows.find((r) => r.id === b.racer).time > 40);
    }
    assert.ok(biggest < 4000);
  }
});

test('items work for players: pods, use, hits and shields', () => {
  const session = start(2);
  const [a, b] = people(2).map((p) => new Browser(session, p.id));
  play(session, [], LEAD_IN * 1000 + 100);
  const seat = session.seats.get('p0').racer;
  const other = session.seats.get('p1').racer;
  a.report(session.last);
  b.report(session.last);
  session.use('p0'); // nothing to use
  assert.equal(session.snapshot(session.last).e, undefined);
  seat.item = 'pulse';
  seat.charges = ITEMS.pulse.charges;
  session.use('p0');
  const { e } = session.snapshot(session.last);
  assert.deepEqual(e.map((x) => x.type), ['use', 'pulse', 'hit']);
  const hit = e.find((x) => x.type === 'hit');
  assert.equal(hit.racer, other.id);
  assert.ok(hit.seconds > 0.5, 'tells the browser how long to spin');
  assert.equal(seat.item, null);
  // The timers run down on the server even though it doesn't simulate the kart.
  for (let t = 0; t < 4000; t += SEND_MS) {
    b.report(session.last + SEND_MS);
    a.report(session.last + SEND_MS);
    session.tick(session.last + SEND_MS);
  }
  assert.equal(other.kart.spin, 0);
  assert.equal(other.kart.safe, 0);
});

test('a player cannot teleport, drive through walls or move before GO', () => {
  const session = start(1);
  const b = new Browser(session, 'p0');
  const server = session.race.racers[b.racer].kart;
  const grid = [server.x, server.z];
  const cheat = createKart(session.track, 400);
  assert.equal(session.report('p0', 1, packKart(cheat), 50), null);
  assert.deepEqual([server.x, server.z], grid, 'still on the grid');
  play(session, [b], LEAD_IN * 1000 + 5000);
  const at = [server.x, server.z];
  const fix = session.report('p0', 2, packKart(cheat), session.last + 50);
  assert.equal(fix?.t, 'sync');
  assert.deepEqual([server.x, server.z], at);
  const through = createKart(session.track, server.road.distance, 30);
  assert.equal(session.report('p0', 3, packKart(through), session.last + 60)?.t, 'sync');
  // Fast but possible movement, in bunches, is fine.
  const boosted = { ...server };
  const ahead = createKart(session.track, server.road.distance + 8);
  Object.assign(boosted, { x: ahead.x, y: ahead.y, z: ahead.z });
  assert.equal(session.report('p0', 4, packKart(boosted), session.last + 400), null);
  // Skipping sectors gets no laps.
  assert.ok(session.race.racers[b.racer].laps.lap <= 1);
});

test('rubbish messages are ignored', () => {
  const session = start(1);
  for (const [clock, k] of [[null, null], ['x', []], [1, 'abc'], [NaN, Array(9).fill(0)], [1, Array(9).fill(Infinity)], [undefined, {}]]) {
    assert.equal(session.report('p0', clock, k, 10), null);
  }
  assert.equal(session.report('nobody', 1, Array(9).fill(0), 10), null);
  session.use('nobody');
  session.leave('nobody');
});

test('someone who drops out is driven by a bot, and carries on from there when back', () => {
  const session = start(2);
  const browsers = people(2).map((p) => new Browser(session, p.id));
  const away = browsers[1];
  const racer = session.race.racers[away.racer];
  const from = LEAD_IN * 1000 + 6000;
  const back = from + 12_000;
  play(session, browsers, back, { online: (b, now) => b !== away || now < from });
  assert.ok(racer.away && !racer.remote);
  const moved = racer.progress;
  assert.ok(moved > session.track.length + 200, `the bot kept going: ${moved}`);
  assert.equal(away.corrections, 0);
  away.drive(0.05);
  away.report(session.last + 10);
  assert.equal(away.corrections, 1, 'told where the bot got to');
  assert.ok(!racer.away && racer.remote);
  const before = racer.progress;
  play(session, browsers, session.last + 5000);
  assert.ok(racer.progress > before + 50 && away.corrections === 1);
  play(session, browsers, 300_000);
  assert.ok(session.over && racer.finished);
});

test('a closed connection is replaced at once; an empty race ends', () => {
  const session = start(1);
  const b = new Browser(session, 'p0');
  play(session, [b], LEAD_IN * 1000 + 2000);
  session.leave('p0');
  session.tick(session.last + SEND_MS);
  assert.ok(session.race.racers[b.racer].away);
  play(session, [], session.last + 25_000);
  assert.ok(session.over);
});

test('the race ends a while after the first player finishes, even if another never does', () => {
  const session = start(2);
  const [fast, slow] = people(2).map((p) => new Browser(session, p.id));
  slow.drive = () => {}; // connected, but parked
  play(session, [fast, slow], 400_000);
  assert.ok(session.over);
  const rows = session.results();
  assert.equal(rows[0].id, fast.racer);
  assert.equal(rows[1].time, null);
});

test('in a browser, only your own kart is simulated and pushed', () => {
  const session = start(2);
  const race = createRace(session.track, { drivers: session.drivers, authority: false, seed: 1 });
  race.racers[1].remote = true;
  race.countdown = 0;
  const [mine, theirs] = race.racers;
  Object.assign(mine.kart, createKart(session.track, 200));
  Object.assign(theirs.kart, createKart(session.track, 201.2));
  const still = [theirs.kart.x, theirs.kart.z];
  mine.kart.vz = 20 * Math.cos(mine.kart.yaw);
  mine.kart.vx = 20 * Math.sin(mine.kart.yaw);
  const was = mine.kart.vz;
  for (let i = 0; i < 10; i++) stepRace(race, { 0: { throttle: 1, brake: 0, steer: 0, use: true } });
  assert.deepEqual([theirs.kart.x, theirs.kart.z], still);
  assert.ok(Math.abs(mine.kart.vz) < Math.abs(was));
  assert.ok(race.events.every((e) => !['item', 'box', 'use', 'finish'].includes(e.type)));
});
