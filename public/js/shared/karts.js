// The karts to choose from. Numbers multiply the values in TUNING (kart.js).
// Top speeds are far apart on purpose; boost power is what keeps lap times close, so
// change the two together.
import { TUNING } from './kart.js';

export const KARTS = {
  comet: {
    name: 'Comet',
    blurb: 'Good at everything',
    maxSpeed: 1, accel: 1, steerRate: 1, boost: 1, offroadSpeed: 1, weight: 1, spinTime: 1, pitch: 1,
  },
  zipper: {
    name: 'Zipper',
    blurb: 'Lowest top speed, but leaps off the line, darts through corners and boosts hardest',
    maxSpeed: 0.91, accel: 1.9, steerRate: 1.16, boost: 1.1, offroadSpeed: 1, weight: 0.7, spinTime: 1, pitch: 1.18,
  },
  javelin: {
    name: 'Javelin',
    blurb: 'Fastest of all once it finally gets going, with the weakest boosts',
    maxSpeed: 1.09, accel: 0.56, steerRate: 0.92, boost: 0.945, offroadSpeed: 0.9, weight: 1, spinTime: 1, pitch: 1.06,
  },
  rhino: {
    name: 'Rhino',
    blurb: 'Heavy: shoves rivals, shrugs off hits and loves the rough',
    maxSpeed: 1.03, accel: 0.78, steerRate: 0.94, boost: 0.965, offroadSpeed: 1.55, weight: 1.8, spinTime: 0.65, pitch: 0.8,
  },
};

/** 0..1 bars for the menu. */
export function statBars(key) {
  const k = KARTS[key];
  const bar = (v, low, high) => Math.max(0.12, Math.min(1, (v - low) / (high - low)));
  return {
    Speed: bar(k.maxSpeed, 0.88, 1.11),
    Acceleration: bar(k.accel, 0.3, 2),
    Handling: bar(k.steerRate, 0.85, 1.18),
    Boost: bar(k.boost, 0.9, 1.12),
    Weight: bar(k.weight, 0.4, 1.9),
  };
}

/** Write a kart's numbers into `tuning`, following any live changes to TUNING. */
export function applyKart(tuning, key, pace = 1) {
  const k = KARTS[key];
  tuning.maxSpeed = TUNING.maxSpeed * k.maxSpeed * pace;
  tuning.boostSpeed = TUNING.boostSpeed * k.boost;
  tuning.accel = TUNING.accel * k.accel;
  tuning.steerRate = TUNING.steerRate * k.steerRate;
  tuning.offroadSpeed = TUNING.offroadSpeed * k.offroadSpeed;
}
