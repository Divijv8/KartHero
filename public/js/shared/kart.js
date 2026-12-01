// Arcade kart physics: plain numbers, no rendering, always stepped at a fixed rate.
import { poseAt, project, surface, within } from './track.js';

export const STEP = 1 / 120;

export const TUNING = {
  maxSpeed: 40, // 120 km/h on the dial
  accel: 24,
  brake: 48,
  reverseSpeed: 11,
  coastDrag: 0.55,
  steerRate: 1.75, // radians per second at full lock
  steerResponse: 9, // how fast the wheels follow the stick
  grip: 9,
  boostSpeed: 57,
  boostAccel: 75,
  padBoost: 0.9,
  offroadSpeed: 18,
  offroadDrag: 1.9,
  wallBounce: 0.25,
  gravity: 27,
  handbrake: 27, // how hard it slows a moving kart
  handbrakeGrip: 3, // low, so the back steps out
  donutRate: 3, // turn rate of a burnout at full lock
  hillEffect: 1.1, // how much climbing lowers the top speed, and descending raises it
};

/** A burnout pays a launch boost between these many seconds; after that the tyres overheat. */
export const BURNOUT = { ready: 0.7, best: 1.5, hot: 2.3 };

const OUT_OF_CONTROL = { throttle: 0, brake: 0, steer: 0 };
const KART_RADIUS = 1.1;
const EDGE = 0.9; // how far past the road you can be before falling off an open edge
const FALL_TIME = 1.25;

export function createKart(track, distance = -8, lateral = 0) {
  const p = poseAt(track, distance, lateral);
  return {
    x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: 0, vy: 0, vz: 0,
    air: false, // off the ground
    landed: 0, // impact speed of a landing this step
    fall: 0, // seconds since falling off the road
    rescued: false, // put back on the road this step
    steer: 0, speed: 0, yawRate: 0,
    boost: 0, // seconds left
    burning: false, // doing a burnout right now
    burnout: 0, // seconds of it so far
    launched: 0, // strength of a burnout launch this step, 0..1
    launch: 0, // seconds left of laying rubber after one
    padHit: false, // got a new boost from a pad this step
    spin: 0, spinTotal: 1, // seconds left of spinning out
    safe: 0, // seconds during which nothing can hit it
    offroad: false,
    skidding: false, // braking hard enough to lock up
    hit: 0, // impact speed of a wall touched this step
    road: locate(track, p.x, p.z, Math.floor((((distance / track.step) % track.count) + track.count) % track.count)),
  };
}

/** Where a point is on the road, with the surface there. */
export function locate(track, x, z, hint) {
  const road = project(track, x, z, hint);
  return Object.assign(road, surface(track, road.distance, road.lateral));
}

/** Put the kart back on the centre line, stopped. */
export function resetKart(kart, track) {
  const { spin, spinTotal, safe } = kart; // resetting is no way out of a spin
  Object.assign(kart, createKart(track, kart.road.distance), { spin, spinTotal, safe });
}

export const overheated = (kart) => kart.burnout > BURNOUT.hot;

/**
 * Charge a burnout, or pay it out when the handbrake is let go with the throttle still down.
 * `standing`: slow enough to hold the kart still. Also used on the grid before the start.
 */
export function stepBurnout(kart, input, standing, dt) {
  kart.launched = 0;
  kart.burning = Boolean(input.handbrake && input.throttle > 0 && standing);
  if (kart.burning) {
    kart.burnout += dt;
    return;
  }
  if (kart.burnout >= BURNOUT.ready && !overheated(kart) && !input.handbrake && input.throttle > 0) {
    kart.launched = 0.5 + 0.5 * Math.min(1, (kart.burnout - BURNOUT.ready) / (BURNOUT.best - BURNOUT.ready));
    kart.boost = Math.max(kart.boost, 0.75 * kart.launched);
    kart.launch = 0.7;
  }
  kart.burnout = 0;
}

/** input: { throttle 0..1, brake 0..1, steer -1 (left)..1 (right), handbrake boolean } */
export function stepKart(kart, input, track, tuning = TUNING, dt = STEP) {
  const t = tuning;
  kart.hit = 0;
  kart.padHit = false;
  kart.rescued = false;
  kart.landed = 0;
  kart.safe = Math.max(0, kart.safe - dt);
  kart.launch = Math.max(0, kart.launch - dt);
  if (kart.fall > 0) {
    fallDown(kart, track, t, dt);
    return;
  }
  if (kart.spin > 0) {
    kart.spin = Math.max(0, kart.spin - dt);
    input = OUT_OF_CONTROL;
    const slow = Math.exp(-2.2 * dt);
    kart.vx *= slow;
    kart.vz *= slow;
  }
  kart.steer += (input.steer - kart.steer) * Math.min(1, t.steerResponse * dt);

  let fx = Math.sin(kart.yaw);
  let fz = Math.cos(kart.yaw);
  let forward = kart.vx * fx + kart.vz * fz;

  const standing = !kart.air && kart.boost <= 0 && Math.hypot(kart.vx, kart.vz) < 3.5;
  stepBurnout(kart, input, standing, dt);
  if (kart.burning) {
    spinWheels(kart, t, dt);
    settle(kart, track, t, dt);
    return;
  }
  // A moving kart on the handbrake slows down and its back steps out.
  const sliding = input.handbrake && !kart.air && kart.boost <= 0 && Math.abs(forward) > 0.5;

  // Turning. Steering fades out near standstill and reverses when backing up.
  const bite = Math.max(-1, Math.min(1, forward / 7));
  kart.yawRate = -kart.steer * t.steerRate * bite * (kart.air ? 0.5 : sliding ? 1.3 : 1);
  kart.yaw += kart.yawRate * dt;
  fx = Math.sin(kart.yaw);
  fz = Math.cos(kart.yaw);

  // Tyres: sideways speed bleeds away, and most of it is turned into forward speed.
  const speedBefore = Math.hypot(kart.vx, kart.vz);
  forward = kart.vx * fx + kart.vz * fz;
  let side = -kart.vx * fz + kart.vz * fx;
  side *= Math.exp(-(sliding ? t.handbrakeGrip : t.grip) * dt);
  const speedAfter = Math.hypot(forward, side);
  if (speedAfter > 0.01) {
    const kept = (speedAfter + (speedBefore - speedAfter) * 0.92) / speedAfter;
    forward *= kept;
    side *= kept;
  }

  // Engine, brakes and drag.
  kart.boost = Math.max(0, kart.boost - dt);
  const boosting = kart.boost > 0;
  // Rise per metre in the direction the kart faces.
  const hill = kart.air ? 0 : rise(kart.road, fx, fz);
  const top = (boosting ? t.boostSpeed : kart.offroad ? t.offroadSpeed : t.maxSpeed)
    * (1 - Math.max(-0.25, Math.min(0.25, hill * t.hillEffect)));
  // Gravity pulls along the slope, but a parked kart stays put.
  if (Math.abs(forward) > 1 || input.throttle > 0 || input.brake > 0) forward -= t.gravity * 0.3 * hill * dt;
  if (kart.air) {
    // No drive in the air.
  } else if (boosting) {
    if (forward < top) forward = Math.min(top, forward + t.boostAccel * dt);
  } else if (sliding) {
    forward -= Math.sign(forward) * Math.min(Math.abs(forward), t.handbrake * dt);
  } else if (input.handbrake) {
    // Standing still on the handbrake.
    forward *= Math.exp(-10 * dt);
  } else if (input.brake > 0) {
    if (forward > 0.5) forward = Math.max(0, forward - t.brake * input.brake * dt);
    else forward = Math.max(-t.reverseSpeed, forward - t.accel * 0.7 * input.brake * dt);
  } else if (input.throttle > 0 && Math.hypot(forward, side) < top) {
    const pull = t.accel * input.throttle * (1.15 - 0.85 * Math.max(0, forward / top) ** 2);
    forward = Math.min(top, forward + pull * dt);
  } else if (input.throttle === 0) {
    forward *= Math.exp(-t.coastDrag * dt);
  }
  // Over the limit (after a boost, on grass, or sliding): ease back down to it.
  const total = Math.hypot(forward, side);
  if (total > top) {
    const eased = (top + (total - top) * Math.exp(-(kart.offroad ? t.offroadDrag : 1.1) * dt)) / total;
    forward *= eased;
    side *= eased;
  }

  kart.skidding = !kart.air && (kart.launch > 0 || (!boosting && forward > 8 && (input.brake > 0.5 || sliding)));
  kart.vx = forward * fx - side * fz;
  kart.vz = forward * fz + side * fx;
  kart.x += kart.vx * dt;
  kart.z += kart.vz * dt;
  settle(kart, track, t, dt);
}

/** Wheels spinning, kart held: it only turns, around its front axle. */
function spinWheels(kart, t, dt) {
  const hold = Math.exp(-9 * dt);
  kart.vx *= hold;
  kart.vz *= hold;
  kart.x += kart.vx * dt;
  kart.z += kart.vz * dt;
  const reach = 0.95;
  const noseX = kart.x + Math.sin(kart.yaw) * reach;
  const noseZ = kart.z + Math.cos(kart.yaw) * reach;
  kart.yawRate = -kart.steer * t.donutRate;
  kart.yaw += kart.yawRate * dt;
  kart.x = noseX - Math.sin(kart.yaw) * reach;
  kart.z = noseZ - Math.cos(kart.yaw) * reach;
  kart.skidding = true;
}

/** After moving: find the road, the walls, the ground and any boost pad. */
function settle(kart, track, t, dt) {
  if (track.straight) {
    // Off one end of the test straight, on at the other, with speed and heading unchanged.
    if (kart.z >= track.length) {
      kart.z -= track.length;
      kart.road.index = 0;
    } else if (kart.z < 0) {
      kart.z += track.length;
      kart.road.index = track.count - 1;
    }
  }
  kart.road = locate(track, kart.x, kart.z, kart.road.index);
  const open = within(track, track.open, kart.road.distance);
  if (open && Math.abs(kart.road.lateral) > track.roadHalf + EDGE) {
    kart.fall = dt;
    kart.boost = 0;
    kart.air = true;
    return;
  }
  if (!open) collideWithWalls(kart, track, t);
  followGround(kart, t, dt);
  kart.offroad = !kart.air && Math.abs(kart.road.lateral) > track.roadHalf + 0.6;
  for (const pad of track.pads) {
    const dx = kart.x - pad.x;
    const dz = kart.z - pad.z;
    const along = Math.abs(dx * pad.tx + dz * pad.tz);
    const across = Math.abs(-dx * pad.tz + dz * pad.tx);
    if (!kart.air && Math.abs(kart.y - pad.y) < 2 && along < pad.halfLength && across < pad.halfWidth + 0.6 && kart.spin <= 0) {
      if (kart.boost < t.padBoost * 0.8) kart.padHit = true;
      kart.boost = Math.max(kart.boost, t.padBoost);
    }
  }
  kart.speed = kart.vx * Math.sin(kart.yaw) + kart.vz * Math.cos(kart.yaw);
}

/** Rise per metre of the road surface in the direction (fx, fz). */
export function rise(road, fx, fz) {
  return road.slope * (fx * road.tx + fz * road.tz) + road.bank * (-fx * road.tz + fz * road.tx);
}

/** Stick to the road, unless it drops away faster than the kart would fall. */
function followGround(kart, t, dt) {
  const ground = kart.road.y;
  const groundRate = rise(kart.road, kart.vx, kart.vz); // how fast the surface rises under the kart
  if (!kart.air && groundRate < kart.vy - t.gravity * dt * 1.15) {
    kart.air = true;
  }
  if (!kart.air) {
    kart.y = ground;
    kart.vy = groundRate;
    return;
  }
  kart.vy -= t.gravity * dt;
  kart.y += kart.vy * dt;
  if (kart.y <= ground) {
    kart.landed = groundRate - kart.vy;
    kart.y = ground;
    kart.vy = groundRate;
    kart.air = false;
  }
}

function fallDown(kart, track, t, dt) {
  kart.fall += dt;
  kart.vy -= t.gravity * dt;
  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  kart.z += kart.vz * dt;
  kart.vx *= Math.exp(-0.8 * dt);
  kart.vz *= Math.exp(-0.8 * dt);
  if (kart.fall < FALL_TIME) return;
  Object.assign(kart, createKart(track, kart.road.distance), { safe: 2.5, rescued: true });
}

function collideWithWalls(kart, track, t) {
  const { lateral, tx, tz, index } = kart.road;
  const limit = track.wallHalf - KART_RADIUS;
  if (Math.abs(lateral) <= limit) return;
  const sign = Math.sign(lateral);
  const nx = -tz * sign; // points out through the wall
  const nz = tx * sign;
  const over = Math.abs(lateral) - limit;
  kart.x -= nx * over;
  kart.z -= nz * over;
  const out = kart.vx * nx + kart.vz * nz;
  if (out > 0) {
    const speed = Math.hypot(kart.vx, kart.vz);
    const scrub = 1 - 0.35 * (out / speed);
    kart.vx = (kart.vx - nx * out * (1 + t.wallBounce)) * scrub;
    kart.vz = (kart.vz - nz * out * (1 + t.wallBounce)) * scrub;
    kart.hit = out;
    // Turn the nose along the wall so nobody gets stuck pushing into it.
    const along = Math.sin(kart.yaw) * tx + Math.cos(kart.yaw) * tz >= 0 ? 1 : -1;
    const wallYaw = Math.atan2(tx * along, tz * along);
    const diff = Math.atan2(Math.sin(wallYaw - kart.yaw), Math.cos(wallYaw - kart.yaw));
    kart.yaw += diff * Math.min(0.25, 0.02 + out * 0.012);
  }
  kart.road = locate(track, kart.x, kart.z, index);
}
