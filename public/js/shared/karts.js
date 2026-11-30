// The karts to choose from. Numbers multiply the values in TUNING (kart.js).
import { TUNING } from './kart.js';

export const KARTS = {
  comet: {
    name: 'Comet',
    blurb: 'Good at everything',
    maxSpeed: 1, accel: 1, steerRate: 1, offroadSpeed: 1, weight: 1, spinTime: 1, pitch: 1,
  },
  zipper: {
    name: 'Zipper',
    blurb: 'Leaps off the line and darts through corners, but tops out early',
    maxSpeed: 0.975, accel: 1.5, steerRate: 1.12, offroadSpeed: 1, weight: 0.7, spinTime: 1, pitch: 1.18,
  },
  javelin: {
    name: 'Javelin',
    blurb: 'Fastest of all once it finally gets going',
    maxSpeed: 1.035, accel: 0.68, steerRate: 0.95, offroadSpeed: 0.9, weight: 1, spinTime: 1, pitch: 1.06,
  },
  rhino: {
    name: 'Rhino',
    blurb: 'Heavy: shoves rivals, shrugs off hits and loves the rough',
    maxSpeed: 1.01, accel: 0.85, steerRate: 0.94, offroadSpeed: 1.55, weight: 1.8, spinTime: 0.65, pitch: 0.8,
  },
};

/** 0..1 bars for the menu. */
export function statBars(key) {
  const k = KARTS[key];
  const bar = (v, low, high) => Math.max(0.12, Math.min(1, (v - low) / (high - low)));
  return {
    Speed: bar(k.maxSpeed, 0.95, 1.05),
    Acceleration: bar(k.accel, 0.5, 1.5),
    Handling: bar(k.steerRate, 0.85, 1.14),
    Weight: bar(k.weight, 0.4, 1.9),
  };
}

/** Write a kart's numbers into `tuning`, following any live changes to TUNING. */
export function applyKart(tuning, key, pace = 1) {
  const k = KARTS[key];
  tuning.maxSpeed = TUNING.maxSpeed * k.maxSpeed * pace;
  tuning.boostSpeed = TUNING.boostSpeed * (1 + (k.maxSpeed - 1) / 2);
  tuning.accel = TUNING.accel * k.accel;
  tuning.steerRate = TUNING.steerRate * k.steerRate;
  tuning.offroadSpeed = TUNING.offroadSpeed * k.offroadSpeed;
}
