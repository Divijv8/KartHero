// One online race, run by the room. Players' browsers drive their own karts and report them;
// this checks the reports and runs everything else: bots, items, hits, laps and positions.
import { STEP, locate } from '../public/js/shared/kart.js';
import { createRace, standings, stepRace } from '../public/js/shared/race.js';
import { swapItems, useItem } from '../public/js/shared/items.js';
import { buildTrack } from '../public/js/shared/track.js';
import { TRACKS } from '../public/js/shared/tracks.js';
import { MAX_PLAYERS, packBoxes, packKart, packObject, packRacer, unpackKart } from '../public/js/shared/wire.js';

export const LEAD_IN = 6; // seconds from starting to GO: time to load the map, then 3-2-1
const LAPS = 3;
const AWAY_MS = 3500; // silent this long during a race: a bot drives until they return
const TOP_SPEED = 80; // metres a second no kart can beat, boosts and downhill included
const SLACK = 45; // extra metres allowed for bunched-up messages
const FINISH_WAIT_MS = 40_000; // after the first player finishes, the rest have this long
const BOTS_WAIT_MS = 9000; // once every player is in, the bots have this long
const MAX_RACE_MS = 8 * 60_000;
const SHARED_EVENTS = new Set(['use', 'swap', 'pulse', 'explode', 'splat', 'blocked', 'hit', 'box', 'item', 'finish', 'launch']);

const BOTS = [
  { name: 'Pip', kart: 'zipper', flag: 'turtle' }, { name: 'Juno', kart: 'comet', flag: 'cat' },
  { name: 'Brick', kart: 'rhino', flag: 'polarbear' }, { name: 'Wren', kart: 'javelin', flag: 'dolphin' },
  { name: 'Dash', kart: 'zipper', flag: 'ghost' },
];

export class RaceSession {
  /** players: [{ id, name, kart, flag }] in grid order. bots: 'none' | 'easy' | 'smart'. */
  constructor({ trackId, players, bots, seed, now }) {
    this.track = buildTrack(TRACKS.find((t) => t.id === trackId) ?? TRACKS[0]);
    const level = bots === 'none' ? null : bots;
    const fill = level ? BOTS.slice(0, Math.max(0, MAX_PLAYERS - players.length)) : [];
    // Bots start in front, so people race through them.
    this.drivers = [
      ...fill.map((b) => ({ ...b, level, human: false, player: null })),
      ...players.map((p) => ({ name: p.name, kart: p.kart, flag: p.flag, human: true, player: p.id })),
    ];
    this.race = createRace(this.track, { drivers: this.drivers, laps: LAPS, seed });
    this.race.countdown = LEAD_IN;
    this.seats = new Map(); // player id -> { racer, at, budget, clock }
    this.race.racers.forEach((racer, i) => {
      const { player } = this.drivers[i];
      if (player === null) return;
      racer.remote = true;
      this.seats.set(player, { racer, at: now, budget: SLACK, clock: 0, gone: false });
    });
    this.startedAt = now;
    this.last = now;
    this.debt = 0;
    this.events = [];
    this.firstFinish = null;
    this.allIn = null; // when the last player finished
    this.emptySince = null;
    this.over = false;
  }

  /** What a browser needs to set up the same race. */
  info(playerId) {
    return {
      track: this.track.id, laps: LAPS, drivers: this.drivers.map(({ player, level, ...d }) => d),
      you: this.seats.get(playerId)?.racer.id ?? null,
      countdown: this.race.countdown,
    };
  }

  tick(now) {
    this.debt += Math.min(0.25, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    while (this.debt >= STEP) {
      this.debt -= STEP;
      stepRace(this.race, {});
    }
    for (const e of this.race.events.splice(0)) if (SHARED_EVENTS.has(e.type)) this.events.push(e);

    const racing = this.race.countdown === 0;
    let present = 0;
    let unfinished = 0;
    for (const seat of this.seats.values()) {
      const { racer } = seat;
      if (racing && racer.remote && (seat.gone || now - seat.at > AWAY_MS)) this.handToBot(racer);
      if (!racer.away) present++;
      if (racer.finished) this.firstFinish ??= now;
      else if (!racer.away) unfinished++;
    }
    if (unfinished === 0 && this.firstFinish !== null) this.allIn ??= now;
    this.emptySince = present ? null : (this.emptySince ?? now);
    this.over = (present > 0 && unfinished === 0 && this.allIn !== null
      && (this.race.over || now - this.allIn > BOTS_WAIT_MS) && now - this.allIn > 2500)
      || (this.firstFinish !== null && now - this.firstFinish > FINISH_WAIT_MS)
      || (this.emptySince !== null && now - this.emptySince > 20_000)
      || now - this.startedAt > MAX_RACE_MS;
  }

  handToBot(racer) {
    const k = racer.kart;
    racer.away = true;
    racer.remote = false;
    Object.assign(k, { air: false, fall: 0, burning: false, burnout: 0, boost: 0, y: k.road.y, vy: 0 });
  }

  /** The player's connection closed. */
  leave(playerId) {
    const seat = this.seats.get(playerId);
    if (seat) seat.gone = true;
  }

  /**
   * A player's report of their own kart: [clock, kart].
   * Returns a correction to send back if it can't be accepted, else null.
   */
  report(playerId, clock, packed, now) {
    const seat = this.seats.get(playerId);
    const kart = unpackKart(packed);
    if (!seat || !kart || typeof clock !== 'number' || !Number.isFinite(clock)) return null;
    const { racer } = seat;
    const k = racer.kart;
    const elapsed = Math.min(2, Math.max(0, (now - seat.at) / 1000));
    seat.at = now;
    seat.gone = false;
    if (racer.away) {
      // Back again: carry on from where the bot got to.
      racer.away = false;
      racer.remote = true;
      seat.budget = SLACK;
      return this.correction(seat);
    }
    const on = kart.on;
    Object.assign(k, {
      steer: kart.steer, skidding: on.skidding, burning: on.burning, burnout: on.hot ? 3 : on.burning ? 1 : 0,
      launch: on.launch ? 0.2 : 0, boost: on.boost ? 0.2 : 0,
    });
    seat.clock = clock;
    if (this.race.countdown > 0) {
      k.yaw = kart.yaw;
      return null;
    }
    seat.budget = Math.min(SLACK, seat.budget + TOP_SPEED * elapsed);
    const moved = Math.hypot(kart.x - k.x, kart.z - k.z);
    const road = locate(this.track, kart.x, kart.z, k.road.index);
    const outside = Math.abs(road.lateral) > this.track.wallHalf + 2 && !on.fall;
    if (moved > seat.budget || outside) return this.correction(seat);
    seat.budget -= moved;
    k.road = road;
    const height = Math.max(road.y - (on.fall ? 60 : 1), Math.min(road.y + 12, kart.y));
    Object.assign(k, {
      x: kart.x, y: height, z: kart.z, yaw: kart.yaw, vx: kart.vx, vy: kart.vy, vz: kart.vz,
      air: on.air, offroad: on.offroad, fall: on.fall ? Math.max(0.01, k.fall) : 0,
      speed: kart.vx * Math.sin(kart.yaw) + kart.vz * Math.cos(kart.yaw),
    });
    return null;
  }

  correction({ racer }) {
    return { t: 'sync', k: packKart(racer.kart), lap: racer.laps.lap, sector: racer.laps.sector, time: this.race.time };
  }

  /** For a player who reconnects in the middle of the race. */
  resume(playerId) {
    const seat = this.seats.get(playerId);
    if (!seat || this.race.countdown > 0) return null;
    seat.at = this.last;
    seat.gone = false;
    seat.budget = SLACK;
    seat.racer.away = false;
    seat.racer.remote = true;
    return this.correction(seat);
  }

  use(playerId) {
    const racer = this.seats.get(playerId)?.racer;
    if (!racer || racer.away || racer.finished || this.race.countdown > 0) return;
    useItem(this.race, racer);
  }

  swap(playerId) {
    const racer = this.seats.get(playerId)?.racer;
    if (!racer || racer.away || racer.finished) return;
    swapItems(this.race, racer);
  }

  snapshot(now) {
    const { race } = this;
    const clocks = new Map([...this.seats.values()].map((s) => [s.racer.id, s]));
    for (const e of race.events.splice(0)) if (SHARED_EVENTS.has(e.type)) this.events.push(e);
    const message = {
      t: 's',
      n: now,
      c: Math.round(race.countdown * 1000) / 1000,
      // Each kart: who timed it (1 = its player's clock, 0 = the server's), when, and the kart.
      k: race.racers.map((r) => {
        const seat = clocks.get(r.id);
        const own = seat && r.remote && seat.clock > 0;
        return [own ? 1 : 0, own ? seat.clock : now, ...packKart(r.kart)];
      }),
      r: race.racers.map(packRacer),
      o: race.objects.map(packObject),
      b: packBoxes(race.boxes),
    };
    if (this.events.length) message.e = this.events.splice(0);
    return message;
  }

  results() {
    return standings(this.race).map((r) => ({ id: r.id, rank: r.rank, time: r.finished ? r.time : null, hits: r.hitsLanded }));
  }
}
