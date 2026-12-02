// Engine, tyre and impact recordings, plus generated wind, boosts, chimes and beeps.
const STORE = 'karthero-muted';
const GEARS = [0, 0.22, 0.42, 0.64, 1.02];

export function createSound() {
  let ctx = null;
  let out = null;
  let muted = false;
  try {
    muted = localStorage.getItem(STORE) === '1';
  } catch {
    // Not remembered.
  }
  const buffers = {};
  const loops = {};
  let gear = 0;
  let rpm = 0;

  const ramp = (param, value, time = 0.06) => param.setTargetAtTime(value, ctx.currentTime, time);

  /** Must be called from a tap or key press; browsers block sound until then. */
  function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended' && !document.hidden) ctx.resume();
      return;
    }
    const Context = window.AudioContext ?? window.webkitAudioContext;
    if (!Context) return;
    ctx = new Context();
    out = ctx.createGain();
    out.gain.value = muted ? 0 : 0.8;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    out.connect(limiter).connect(ctx.destination);
    api.output = limiter;

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    buffers.noise = noise;
    loops.wind = loop(noise, 'bandpass', 500);
    loops.dirt = loop(noise, 'lowpass', 260);
    loops.boost = loop(noise, 'bandpass', 900);

    load('engine').then((b) => b && (loops.engine = loop(b, 'lowpass', 2600)));
    load('skid').then((b) => b && (loops.skid = loop(b, 'highpass', 300)));
    load('impact');
    document.addEventListener('visibilitychange', () => (document.hidden ? ctx.suspend() : ctx.resume()));
  }

  async function load(name) {
    try {
      const response = await fetch(`audio/${name}.wav`);
      if (!response.ok) throw new Error(response.status);
      return (buffers[name] = await ctx.decodeAudioData(await response.arrayBuffer()));
    } catch (err) {
      console.warn(`Sound ${name} is missing:`, err);
      return null;
    }
  }

  function loop(buffer, type, frequency) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(out);
    source.start();
    return { source, filter, gain };
  }

  /** A burst of filtered noise that sweeps from one pitch to another. */
  function whoosh(from, to, length, volume) {
    const t = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = buffers.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(volume * loudness, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    source.connect(filter).connect(g).connect(out);
    source.start(t);
    source.stop(t + length);
  }

  let loudness = 1; // for the effect being played
  function tone(freq, at, length, volume, type = 'triangle', slideTo = freq) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(slideTo, t + length);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume * loudness), t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + length + 0.02);
  }

  const effects = {
    boost: (level) => tone(160, 0, 0.45, 0.3, 'sawtooth', 420 + level * 160),
    pad: () => tone(240, 0, 0.35, 0.28, 'sawtooth', 900),
    beep: () => tone(440, 0, 0.22, 0.3, 'square'),
    warn: () => tone(1250, 0, 0.09, 0.16, 'square'),
    pickup: () => [880, 1175].forEach((f, i) => tone(f, i * 0.06, 0.14, 0.2)),
    swap: () => [1175, 880].forEach((f, i) => tone(f, i * 0.05, 0.1, 0.16)),
    gotItem: () => [1175, 1568].forEach((f, i) => tone(f, i * 0.07, 0.2, 0.22)),
    launch: () => whoosh(400, 4200, 0.6, 0.7),
    drop: () => tone(300, 0, 0.18, 0.3, 'triangle', 120),
    shield: () => tone(330, 0, 0.5, 0.25, 'sine', 990),
    block: () => [1320, 990, 660].forEach((f, i) => tone(f, i * 0.05, 0.2, 0.22, 'sine')),
    pulse: () => {
      tone(900, 0, 0.6, 0.3, 'sawtooth', 70);
      whoosh(3000, 120, 0.6, 0.4);
    },
    explode: () => {
      whoosh(2400, 60, 0.9, 1);
      tone(120, 0, 0.5, 0.5, 'sine', 30);
    },
    fall: () => tone(620, 0, 0.9, 0.22, 'sine', 90),
    rescue: () => [520, 780].forEach((f, i) => tone(f, i * 0.08, 0.2, 0.2)),
    hot: () => whoosh(5200, 900, 0.5, 0.35),
    splat: () => whoosh(900, 90, 0.35, 0.6),
    spin: () => tone(700, 0, 0.8, 0.14, 'sawtooth', 160),
    go: () => tone(880, 0, 0.55, 0.32, 'square'),
    lap: () => [660, 880].forEach((f, i) => tone(f, i * 0.11, 0.25, 0.26)),
    best: () => [660, 880, 1100, 1320].forEach((f, i) => tone(f, i * 0.1, 0.32, 0.26)),
    hit(strength) {
      if (!buffers.impact) return;
      const source = ctx.createBufferSource();
      source.buffer = buffers.impact;
      source.playbackRate.value = 0.85 + Math.random() * 0.3;
      const gain = ctx.createGain();
      gain.gain.value = Math.min(1, 0.2 + strength * 0.8) * loudness;
      source.connect(gain).connect(out);
      source.start();
    },
  };

  const api = {
    unlock,
    get muted() {
      return muted;
    },
    get context() {
      return ctx;
    },
    toggleMute() {
      muted = !muted;
      if (ctx) ramp(out.gain, muted ? 0 : 0.8, 0.02);
      try {
        localStorage.setItem(STORE, muted ? '1' : '0');
      } catch {
        // Not remembered.
      }
      return muted;
    },
    play(name, arg, volume = 1) {
      if (!ctx || volume <= 0) return;
      loudness = volume;
      effects[name](arg);
      loudness = 1;
    },
    /** Stop the running noises, for the menu. */
    quiet() {
      if (ctx) for (const l of Object.values(loops)) ramp(l.gain.gain, 0, 0.05);
    },
    /** Called every frame. topSpeed is the normal top speed. */
    update(kart, input, topSpeed, dt, pitch = 1, windy = true) {
      if (!ctx) return;
      const speed = Math.abs(kart.speed);
      const f = Math.min(1.45, speed / topSpeed);
      // Pretend gears: the pitch climbs, then drops at each change.
      if (gear < 3 && f > GEARS[gear + 1]) gear++;
      else if (gear > 0 && f < GEARS[gear] - 0.05) gear--;
      const through = (f - GEARS[gear]) / (GEARS[gear + 1] - GEARS[gear]);
      const revving = speed < 1 && input.throttle > 0 ? 0.5 : 0;
      const target = kart.burning ? 1.22 + Math.random() * 0.06 : 0.34 + gear * 0.1 + Math.max(0, Math.min(1.5, through)) * (0.42 + gear * 0.02) + revving;
      rpm += (target - rpm) * (1 - Math.exp(-9 * dt));
      if (loops.engine) {
        ramp(loops.engine.source.playbackRate, (0.55 + rpm * 1.15) * pitch, 0.03);
        ramp(loops.engine.filter.frequency, 1100 + rpm * 2600 + input.throttle * 900);
        ramp(loops.engine.gain.gain, 0.2 + input.throttle * 0.16 + rpm * 0.1);
      }
      if (loops.skid) {
        const squeal = kart.offroad ? 0 : kart.burning ? 0.85 : kart.skidding || kart.spin > 0 ? 0.6 : 0;
        ramp(loops.skid.gain.gain, squeal, 0.04);
        ramp(loops.skid.source.playbackRate, 0.85 + f * 0.25, 0.1);
      }
      ramp(loops.wind.gain.gain, windy ? Math.min(0.2, f * f * 0.11) : 0, 0.15);
      ramp(loops.wind.filter.frequency, 350 + f * 900, 0.15);
      ramp(loops.dirt.gain.gain, kart.offroad ? Math.min(0.55, speed * 0.04) : 0, 0.05);
      ramp(loops.boost.gain.gain, kart.boost > 0 ? 0.3 : 0, kart.boost > 0 ? 0.03 : 0.2);
      ramp(loops.boost.filter.frequency, 700 + f * 900, 0.1);
    },
  };
  return api;
}
