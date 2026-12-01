// Smooth movement for karts driven elsewhere. Reports arrive unevenly, so each kart is drawn
// a moment in the past, between two reports, on the clock of whoever timed them. How far in
// the past follows how unevenly that kart's reports have been arriving.
import { locate } from './shared/kart.js';
import { SEND_MS, unpackKart } from './shared/wire.js';

const MIN_DELAY = 95;
const MAX_DELAY = 320;
const MARGIN = 12;
const GUESS_MS = 180; // how far past the last report to keep going
const KEEP = 14;
const TELEPORT = 14; // metres between two reports: a rescue, not driving

/** Follows a clock we only hear about late: keeps the least-delayed difference, drifting slowly. */
export function createClock() {
  let offset = null;
  return {
    heard(theirs, mine) {
      const diff = theirs - mine;
      if (offset === null || diff > offset || offset - diff > 4000) offset = diff;
      else offset += (diff - offset) * 0.004;
    },
    now: (mine) => (offset === null ? null : mine + offset),
  };
}

export function createTrackedKart() {
  let source = null;
  let clock = createClock();
  let reports = [];
  let late = 0; // how late the latest reports have been, at worst
  let delay = 150;
  let gap = 0; // what is left of the jump when a guess turned out wrong
  let gapX = 0;
  let gapZ = 0;
  let wasGuessing = false;
  return {
    add(from, time, packed, now) {
      const kart = unpackKart(packed);
      if (!kart) return;
      if (from !== source) {
        // Handed between a player and a bot: the old clock means nothing any more.
        source = from;
        clock = createClock();
        reports = [];
      }
      const last = reports.at(-1);
      if (last && time <= last.time) return;
      clock.heard(time, now);
      late = Math.max(clock.now(now) - time, late * 0.985);
      reports.push({ time, kart });
      if (reports.length > KEEP) reports.shift();
    },
    /** Write the kart's state for this moment into `kart`. */
    apply(kart, track, now, dt) {
      if (!reports.length) return;
      // Stretch or shrink the delay gently, so it is never noticed.
      const want = Math.max(MIN_DELAY, Math.min(MAX_DELAY, SEND_MS + late + MARGIN));
      delay += Math.max(-25 * dt, Math.min(90 * dt, want - delay));
      const t = clock.now(now) - delay;
      let i = reports.length - 1;
      while (i > 0 && reports[i].time > t) i--;
      const a = reports[i];
      const b = reports[i + 1];
      let { x, y, z, yaw, vx, vy, vz, steer } = a.kart;
      const far = b && Math.hypot(b.kart.x - x, b.kart.z - z) > TELEPORT;
      if (b && t > a.time && !far) {
        const k = (t - a.time) / (b.time - a.time);
        const mix = (from, to) => from + (to - from) * k;
        // A curve that also matches the speed at both ends, not a straight line.
        const seconds = (b.time - a.time) / 1000;
        const k2 = k * k;
        const k3 = k2 * k;
        const curve = (p, v, q, w) => (2 * k3 - 3 * k2 + 1) * p + (k3 - 2 * k2 + k) * v * seconds + (3 * k2 - 2 * k3) * q + (k3 - k2) * w * seconds;
        x = curve(x, vx, b.kart.x, b.kart.vx);
        z = curve(z, vz, b.kart.z, b.kart.vz);
        y = mix(y, b.kart.y);
        yaw += Math.atan2(Math.sin(b.kart.yaw - yaw), Math.cos(b.kart.yaw - yaw)) * k;
        vx = mix(vx, b.kart.vx);
        vz = mix(vz, b.kart.vz);
        steer = mix(steer, b.kart.steer);
      } else if (!b && t > a.time) {
        const ahead = Math.min(GUESS_MS, t - a.time) / 1000;
        x += vx * ahead;
        z += vz * ahead;
      }
      // Coming back from a guess, close the difference quickly but not at once.
      const guessing = !b && t > a.time;
      if (gap > 0 && !guessing) {
        x += gapX * gap;
        z += gapZ * gap;
        gap = Math.max(0, gap - dt * 7);
      } else if (guessing) {
        gap = 0;
      }
      const { on } = a.kart;
      const speed = vx * Math.sin(yaw) + vz * Math.cos(yaw);
      const jumped = Math.hypot(x - kart.x, z - kart.z) > TELEPORT;
      if (wasGuessing && !guessing && !jumped) {
        gapX = kart.x + kart.vx * dt - x;
        gapZ = kart.z + kart.vz * dt - z;
        gap = 1;
        x += gapX;
        z += gapZ;
      }
      wasGuessing = guessing;
      Object.assign(kart, {
        x, y, z, yaw, vx, vy, vz, steer, speed,
        yawRate: -steer * 1.75 * Math.max(-1, Math.min(1, speed / 7)),
        air: on.air, offroad: on.offroad, skidding: on.skidding, burning: on.burning,
        burnout: on.hot ? 3 : on.burning ? 1 : 0, boost: on.boost ? 0.6 : 0, launch: on.launch ? 0.3 : 0,
        fall: on.fall ? kart.fall + dt : 0, spin: Math.max(0, kart.spin - dt),
      });
      kart.road = locate(track, x, z, jumped ? -1 : kart.road.index);
    },
  };
}
