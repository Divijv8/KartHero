// Lap counting. The lap is split into sectors that must be entered in order, so
// reversing over the line or cutting the track never counts.
export const SECTORS = 12;

export function createLaps() {
  return { sector: SECTORS - 1, lap: 0, lapTime: 0, last: null, best: null };
}

/** Returns 'start', 'lap' or null. */
export function stepLaps(laps, distance, length, dt) {
  if (laps.lap > 0) laps.lapTime += dt;
  const now = Math.min(SECTORS - 1, Math.floor((distance / length) * SECTORS));
  if (now !== (laps.sector + 1) % SECTORS) return null;
  laps.sector = now;
  if (now !== 0) return null;
  laps.lap++;
  if (laps.lap === 1) return 'start';
  laps.last = laps.lapTime;
  laps.best = laps.best === null ? laps.last : Math.min(laps.best, laps.last);
  laps.lapTime = 0;
  return 'lap';
}
