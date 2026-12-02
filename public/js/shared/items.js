// Power-ups: what they are, who gets which, and how they behave on the track.
import { KARTS } from './karts.js';
import { poseAt, project, surface } from './track.js';

export const ITEMS = {
  nitro: { name: 'Nitro', charges: 1 },
  triple: { name: 'Triple Nitro', charges: 3 },
  rocket: { name: 'Homing Rocket', charges: 1 },
  mine: { name: 'Land Mine', charges: 1 },
  oil: { name: 'Oil Slick', charges: 1 },
  shield: { name: 'Shield', charges: 1 },
  pulse: { name: 'Shock Pulse', charges: 1 },
};

export const ROLL_TIME = 1.1; // seconds between the pickup and getting the item
export const SHIELD_TIME = 8;
export const PULSE_RADIUS = 15;
const BOX_RADIUS = 2.1;
const BOX_RESPAWN = 5;
const ROCKET_SPEED = 78;
const MINE_TRIGGER = 2.4;
const MINE_BLAST = 5.5;
const OIL_RADIUS = 2.4;
const MAX_HAZARDS = 24;

/** Distance between two things, unless they are on different levels of the road. */
const apart = (a, b) => (Math.abs(a.y - b.y) > 3 ? Infinity : Math.hypot(a.x - b.x, a.z - b.z));

/** Chances by race position: behind 0 = leading, 1 = last. */
export function itemWeights(behind) {
  return {
    nitro: 2,
    triple: 3 * behind,
    rocket: behind > 0 ? 1.2 + 2 * behind : 0,
    mine: 2.2 - 1.6 * behind,
    oil: 2.2 - 1.6 * behind,
    shield: 1.5,
    pulse: 0.3 + 1.2 * behind,
  };
}

export function pickItem(behind, random) {
  const weights = itemWeights(behind);
  let left = random() * Object.values(weights).reduce((a, b) => a + b, 0);
  for (const [item, w] of Object.entries(weights)) {
    if ((left -= w) < 0) return item;
  }
  return 'nitro';
}

export function createBoxes(track) {
  return track.boxRows.flatMap((s) =>
    [-5.4, -1.8, 1.8, 5.4].map((lateral) => {
      const p = poseAt(track, s * track.length, lateral);
      return { x: p.x, y: p.y, z: p.z, distance: s * track.length, lateral, wait: 0 };
    }),
  );
}

/** Spin a racer out. A shield takes the hit instead. Returns true if it landed. */
export function hitRacer(race, racer, seconds, cause, by) {
  const kart = racer.kart;
  if (kart.safe > 0 || kart.spin > 0 || kart.fall > 0) return false;
  seconds *= KARTS[racer.type].spinTime;
  if (racer.shield > 0) {
    racer.shield = 0;
    kart.safe = 0.6;
    race.events.push({ type: 'blocked', racer: racer.id, x: kart.x, y: kart.y, z: kart.z });
    return false;
  }
  kart.spin = seconds;
  kart.spinTotal = seconds;
  kart.boost = 0;
  kart.burning = false;
  kart.burnout = 0;
  kart.safe = seconds + 1.6;
  racer.hitsTaken++;
  if (by !== undefined && by !== racer.id) race.racers[by].hitsLanded++;
  race.events.push({ type: 'hit', racer: racer.id, cause, by, seconds, x: kart.x, y: kart.y, z: kart.z });
  return true;
}

export function useItem(race, racer) {
  if (!racer.item || racer.kart.spin > 0 || racer.kart.fall > 0) return;
  const { kart, item } = racer;
  const behindX = kart.x - Math.sin(kart.yaw) * 3.2;
  const behindZ = kart.z - Math.cos(kart.yaw) * 3.2;
  race.events.push({ type: 'use', item, racer: racer.id, x: kart.x, y: kart.y, z: kart.z });
  racer.itemsUsed++;

  if (item === 'nitro' || item === 'triple') {
    kart.boost = Math.max(kart.boost, item === 'nitro' ? 1.5 : 1.15);
  } else if (item === 'shield') {
    racer.shield = SHIELD_TIME;
  } else if (item === 'pulse') {
    race.events.push({ type: 'pulse', racer: racer.id, x: kart.x, y: kart.y, z: kart.z });
    for (const other of race.racers) {
      if (other !== racer && apart(other.kart, kart) < PULSE_RADIUS) {
        hitRacer(race, other, 1, 'pulse', racer.id);
      }
    }
    // It also sets off mines, wipes oil and shoots down rockets in range.
    for (const o of race.objects) if (apart(o, kart) < PULSE_RADIUS) o.dead = true;
  } else if (item === 'rocket') {
    const target = race.racers.find((r) => r.rank === racer.rank - 1 && !r.finished);
    race.objects.push({
      id: race.nextId++, kind: 'rocket', owner: racer.id, target: target?.id ?? null,
      distance: kart.road.distance + 2.5, lateral: kart.road.lateral, travelled: 0, age: 0,
      x: kart.x, y: kart.y, z: kart.z, yaw: kart.yaw, slope: 0, bank: 0,
    });
  } else {
    const hazards = race.objects.filter((o) => o.kind !== 'rocket');
    if (hazards.length >= MAX_HAZARDS) hazards[0].dead = true;
    const road = project(race.track, behindX, behindZ, kart.road.index);
    race.objects.push({
      id: race.nextId++, kind: item, owner: racer.id, age: 0, x: behindX, z: behindZ,
      distance: road.distance, lateral: road.lateral, yaw: Math.atan2(road.tx, road.tz),
      ...surface(race.track, road.distance, road.lateral),
    });
  }

  if (--racer.charges <= 0) {
    // The held item is spent: the spare one moves up.
    racer.item = racer.spare;
    racer.charges = racer.spareCharges;
    racer.spare = null;
    racer.spareCharges = 0;
  }
}

/** Swap the item in hand with the spare one. */
export function swapItems(race, racer) {
  if (!racer.spare || racer.finished) return;
  [racer.item, racer.spare] = [racer.spare, racer.item];
  [racer.charges, racer.spareCharges] = [racer.spareCharges, racer.charges];
  race.events.push({ type: 'swap', racer: racer.id, item: racer.item });
}

/** Room for another item: the hand or the spare slot is empty. */
export const canTakeItem = (racer) => !racer.finished && !racer.rolling && (!racer.item || !racer.spare);

export function stepItems(race, dt) {
  for (const racer of race.racers) {
    racer.shield = Math.max(0, racer.shield - dt);
    if (racer.rolling > 0) {
      racer.rolling -= dt;
      if (racer.rolling <= 0) {
        racer.rolling = 0;
        const last = Math.max(1, race.racers.length - 1);
        const item = pickItem((racer.rank - 1) / last, race.random);
        if (!racer.item) {
          racer.item = item;
          racer.charges = ITEMS[item].charges;
        } else {
          racer.spare = item;
          racer.spareCharges = ITEMS[item].charges;
        }
        race.events.push({ type: 'item', racer: racer.id, item });
      }
    }
  }

  for (const box of race.boxes) {
    box.wait = Math.max(0, box.wait - dt);
    if (box.wait > 0) continue;
    const taker = race.racers.find((r) => r.kart.fall <= 0 && apart(r.kart, box) < BOX_RADIUS);
    if (!taker) continue;
    box.wait = BOX_RESPAWN;
    race.events.push({ type: 'box', racer: taker.id, x: box.x, y: box.y, z: box.z });
    if (canTakeItem(taker)) taker.rolling = ROLL_TIME;
  }

  for (const o of race.objects) {
    o.age += dt;
    if (o.kind === 'rocket') stepRocket(race, o, dt);
    else stepHazard(race, o);
  }
  for (const o of race.objects) {
    if (o.dead && o.kind !== 'oil') race.events.push({ type: 'explode', kind: o.kind, x: o.x, y: o.y, z: o.z });
  }
  race.objects = race.objects.filter((o) => !o.dead);
}

function stepRocket(race, o, dt) {
  const { track } = race;
  const target = o.target === null ? null : race.racers[o.target];
  const length = track.length;
  let wanted = 0;
  if (target) {
    const gap = (target.kart.road.distance - o.distance + length * 1.5) % length - length / 2;
    if (gap < 45) wanted = target.kart.road.lateral;
  }
  const limit = track.roadHalf + 1;
  wanted = Math.max(-limit, Math.min(limit, wanted));
  const turn = 26 * dt;
  o.lateral += Math.max(-turn, Math.min(turn, wanted - o.lateral));
  // Moving along the inside of a bend covers the centre line faster; that's fine here.
  o.distance = (o.distance + ROCKET_SPEED * dt) % length;
  o.travelled += ROCKET_SPEED * dt;
  const p = poseAt(track, o.distance, o.lateral);
  Object.assign(o, { x: p.x, y: p.y, z: p.z, yaw: p.yaw, slope: p.slope });

  for (const racer of race.racers) {
    if (racer.id === o.owner && o.age < 3) continue;
    if (apart(racer.kart, o) < 2.3) {
      hitRacer(race, racer, 1.4, 'rocket', o.owner);
      o.dead = true;
      return;
    }
  }
  if (o.travelled > (target ? 700 : 260)) o.dead = true;
}

function stepHazard(race, o) {
  if (o.age > 45) {
    o.dead = true;
    return;
  }
  for (const racer of race.racers) {
    if (o.age < (racer.id === o.owner ? 1.2 : 0.25)) continue;
    const d = racer.kart.air ? Infinity : apart(racer.kart, o); // karts fly over traps
    if (o.kind === 'mine' && d < MINE_TRIGGER) {
      for (const near of race.racers) {
        if (apart(near.kart, o) < MINE_BLAST) hitRacer(race, near, 1.4, 'mine', o.owner);
      }
      o.dead = true;
      return;
    }
    if (o.kind === 'oil' && d < OIL_RADIUS && racer.kart.safe <= 0 && Math.abs(racer.kart.speed) > 6) {
      hitRacer(race, racer, 1, 'oil', o.owner);
      o.dead = true;
      race.events.push({ type: 'splat', x: o.x, y: o.y, z: o.z });
      return;
    }
  }
}

/** Distance of the closest rocket chasing this racer, or null. */
export function rocketWarning(race, racer) {
  let nearest = null;
  for (const o of race.objects) {
    if (o.kind !== 'rocket' || o.target !== racer.id) continue;
    const gap = (racer.kart.road.distance - o.distance + race.track.length) % race.track.length;
    if (nearest === null || gap < nearest) nearest = gap;
  }
  return nearest;
}
