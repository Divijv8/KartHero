// Computer drivers. They produce the same inputs a player does and follow the same physics.
import { resetKart } from './kart.js';
import { applyKart } from './karts.js';
import { PULSE_RADIUS, canTakeItem, rocketWarning } from './items.js';
import { poseAt, safeSpeed } from './track.js';

export const BOT_LEVELS = {
  easy: { pace: 0.87, corner: 0.8, patience: [3, 7], dodges: 0.35, aimsForBoxes: 0.5, launches: 0.15 },
  smart: { pace: 0.985, corner: 0.93, patience: [0.8, 2.5], dodges: 0.9, aimsForBoxes: 1, launches: 0.6 },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createBot(level, index, random) {
  return {
    level,
    pace: BOT_LEVELS[level].pace + (random() - 0.5) * 0.03,
    lane: ((index % 3) - 1) * 2.6,
    laneTimer: 0,
    lateral: 0,
    wantsBoxes: random() < BOT_LEVELS[level].aimsForBoxes,
    burnoutAt: random() < BOT_LEVELS[level].launches ? 0.8 + random() * 1.2 : 0, // on the grid, seconds before the start
    useTimer: 0,
    stuck: 0,
    avoiding: new Map(), // hazard id -> whether this bot noticed it
  };
}

/** Signed distance along the track from a to b, the short way round. */
const gapBetween = (track, a, b) => ((((b - a) % track.length) + track.length * 1.5) % track.length) - track.length / 2;

export function botInput(race, racer, dt) {
  const { track, random } = race;
  const { kart, bot } = racer;
  const level = BOT_LEVELS[bot.level];

  // Pace, with a light touch of catching up so the race stays together.
  const lead = race.racers.reduce((best, r) => (r.human ? Math.max(best, r.progress) : best), -Infinity);
  const catchUp = lead > -Infinity ? clamp((lead - racer.progress) / 250, -1, 1) * 0.045 : 0;
  applyKart(racer.tuning, racer.type, bot.pace + catchUp);

  bot.laneTimer -= dt;
  if (bot.laneTimer <= 0) {
    bot.laneTimer = 2 + random() * 4;
    bot.lane = (random() - 0.5) * 8;
  }
  const target = chooseLane(race, racer, level);
  bot.lateral += clamp(target - bot.lateral, -7 * dt, 7 * dt);

  // Steer for a point ahead on that lane.
  const reach = 8 + Math.max(0, kart.speed) * 0.4;
  const look = poseAt(track, kart.road.distance + reach, bot.lateral);
  const want = Math.atan2(look.x - kart.x, look.z - kart.z);
  const error = -Math.atan2(Math.sin(want - kart.yaw), Math.cos(want - kart.yaw)); // + = right
  const turn = (2 * Math.sin(error) * Math.max(kart.speed, 5)) / reach;
  const input = { throttle: 1, brake: 0, steer: clamp(turn / racer.tuning.steerRate, -1, 1), use: false };

  // Slow down for what's ahead.
  const safe = safeSpeed(track, kart.road.distance, racer.tuning.steerRate * level.corner);
  if (kart.speed > safe) input.throttle = 0;
  if (kart.speed > safe + 1.5) input.brake = 1;

  // Facing the wrong way or wedged: go back to the road.
  bot.stuck = kart.speed < 4 && kart.spin <= 0 && kart.fall <= 0 ? bot.stuck + dt : 0;
  if (bot.stuck > 2.2) {
    resetKart(kart, track);
    bot.stuck = 0;
  }

  bot.useTimer = racer.item ? bot.useTimer - dt : level.patience[0] + random() * (level.patience[1] - level.patience[0]);
  if (racer.item && bot.useTimer <= 0 && wantsToUse(race, racer, Math.abs(turn))) {
    input.use = true;
    bot.useTimer = racer.charges > 1 ? 1.6 : 0;
  }
  return input;
}

function chooseLane(race, racer, level) {
  const { track } = race;
  const { kart, bot } = racer;
  const here = kart.road.distance;
  const edge = track.roadHalf - 1.8;
  let lane = bot.lane;

  if (bot.wantsBoxes && canTakeItem(racer)) {
    let best = Infinity;
    for (const box of race.boxes) {
      const gap = gapBetween(track, here, box.distance);
      if (box.wait > 0.4 || gap < 2 || gap > 55) continue;
      const score = Math.abs(box.lateral - kart.road.lateral) + gap * 0.05;
      if (score < best) {
        best = score;
        lane = box.lateral;
      }
    }
  }

  for (const o of race.objects) {
    if (o.kind === 'rocket') continue;
    const gap = gapBetween(track, here, o.distance);
    if (gap < 0 || gap > 45) continue;
    if (!bot.avoiding.has(o.id)) bot.avoiding.set(o.id, race.random() < level.dodges);
    if (bot.avoiding.get(o.id) && Math.abs(o.lateral - lane) < 4) {
      lane = o.lateral + (kart.road.lateral >= o.lateral ? 4.5 : -4.5);
      if (Math.abs(lane) > edge) lane = o.lateral - Math.sign(lane) * 4.5;
    }
  }

  // Go round slower karts.
  for (const other of race.racers) {
    if (other === racer) continue;
    const gap = gapBetween(track, here, other.kart.road.distance);
    if (gap > 1 && gap < 14 && other.kart.speed < kart.speed + 1 && Math.abs(other.kart.road.lateral - lane) < 2.4) {
      lane = other.kart.road.lateral + (kart.road.lateral >= other.kart.road.lateral ? 2.8 : -2.8);
    }
  }
  return clamp(lane, -edge, edge);
}

function wantsToUse(race, racer, turn) {
  const { track } = race;
  const here = racer.kart.road.distance;
  const near = (from, to) => race.racers.some((r) => {
    const gap = gapBetween(track, here, r.kart.road.distance);
    return r !== racer && gap > from && gap < to;
  });
  const waited = racer.bot.useTimer < -7;
  switch (racer.item) {
    case 'nitro':
    case 'triple':
      return turn < 0.6 && racer.kart.boost <= 0 && safeSpeed(track, here, racer.tuning.steerRate) > racer.tuning.maxSpeed * 1.25;
    case 'rocket':
      return near(8, 110) || waited;
    case 'mine':
    case 'oil':
      return near(-32, -3) || waited;
    case 'shield': {
      const rocket = rocketWarning(race, racer);
      return (rocket !== null && rocket < 70) || racer.bot.useTimer < -4;
    }
    case 'pulse':
      return race.racers.some((r) => r !== racer && Math.hypot(r.kart.x - racer.kart.x, r.kart.z - racer.kart.z) < PULSE_RADIUS * 0.75);
    default:
      return true;
  }
}
