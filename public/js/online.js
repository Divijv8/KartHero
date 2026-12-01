// The browser's side of an online room: joining, the lobby, and swapping race reports.
import { connectToRoom } from './net.js';
import { createClock, createTrackedKart } from './smoothing.js';
import { PROTOCOL, SEND_MS, applyBoxes, applyRacer, packKart, unpackKart, unpackObject } from './shared/wire.js';
import { locate } from './shared/kart.js';

const ROCKET_SPEED = 78;

export async function createRoom() {
  const response = await fetch('/api/rooms', { method: 'POST' });
  if (!response.ok) throw new Error('Could not create a room. Try again.');
  return (await response.json()).code;
}

const seatKey = (code) => `karthero-seat-${code}`;
// Per tab, so two tabs can be two players; it survives a refresh.
const remembered = (code) => {
  try {
    return sessionStorage.getItem(seatKey(code));
  } catch {
    return null;
  }
};
const remember = (code, token) => {
  try {
    if (token) sessionStorage.setItem(seatKey(code), token);
    else sessionStorage.removeItem(seatKey(code));
  } catch {
    // A refresh will join as someone new.
  }
};

/**
 * choices(): { name, kart, flag, map } right now, sent on every (re)connect.
 * hooks: onLobby(lobby), onRace(info), onEvents(events), onResults(rows), onSync(sync),
 * onStatus('open' | 'reconnecting'), onFatal(text)
 */
export function joinRoom(code, choices, hooks) {
  let you = null;
  let race = null;
  let mine = null;
  let karts = [];
  let serverClock = createClock();
  let goAt = null; // on the server's clock
  let sendIn = 0;
  let lastSnapshot = 0;
  let reopenedAt = 0;
  let done = false;
  let finished = false; // the race is over: no more reports are coming

  const conn = connectToRoom(code, {
    onStatus: (s) => !done && hooks.onStatus(s),
    onOpen: () => conn.send({ t: 'join', v: PROTOCOL, token: remembered(code), ...choices() }),
    onMessage(msg) {
      switch (msg.t) {
        case 'welcome':
          you = msg.you;
          remember(code, msg.token);
          break;
        case 'lobby':
          hooks.onLobby({ ...msg, you });
          break;
        case 'race':
          serverClock = createClock();
          goAt = null;
          lastSnapshot = 0;
          finished = false;
          hooks.onRace(msg);
          break;
        case 's':
          onSnapshot(msg);
          break;
        case 'sync':
          if (race && mine) onSync(msg);
          break;
        case 'results':
          finished = true;
          hooks.onResults(msg.rows);
          break;
        case 'fatal':
          done = true;
          remember(code, null);
          conn.close();
          hooks.onFatal(msg.text);
          break;
      }
    },
  });

  function onSnapshot(s) {
    const now = performance.now();
    serverClock.heard(s.n, now);
    lastSnapshot = now;
    goAt = s.c > 0 ? s.n + s.c * 1000 : goAt ?? s.n;
    if (!race) return;
    s.k.forEach(([from, time, ...packed], i) => {
      if (race.racers[i] !== mine) karts[i].add(from, time, packed, now);
    });
    s.r.forEach((r, i) => applyRacer(race.racers[i], r));
    race.objects = s.o.map(unpackObject);
    applyBoxes(race.boxes, s.b);
    if (s.e) hooks.onEvents(s.e);
  }

  /** The server moved us: back after a bot drove, or an impossible jump. */
  function onSync(msg) {
    const k = unpackKart(msg.k);
    if (!k) return;
    const { on, ...state } = k;
    Object.assign(mine.kart, state, { air: false, fall: 0, spin: 0, boost: 0, burnout: 0, burning: false });
    mine.kart.road = locate(race.track, k.x, k.z, -1);
    mine.kart.y = mine.kart.road.y;
    mine.kart.speed = k.vx * Math.sin(k.yaw) + k.vz * Math.cos(k.yaw);
    Object.assign(mine.laps, { lap: msg.lap, sector: msg.sector });
    race.countdown = 0;
    race.time = msg.time;
    hooks.onSync();
  }

  return {
    code,
    get you() {
      return you;
    },
    send: (msg) => conn.send(msg),
    /** Use this race from now on. mine: our racer, or null when watching. */
    attach(nextRace, nextMine) {
      race = nextRace;
      mine = nextMine;
      karts = race.racers.map(() => createTrackedKart());
      sendIn = 0;
    },
    detach() {
      race = mine = null;
    },
    /** Seconds until GO by the server's clock, or null before the first report. */
    countdown() {
      const now = serverClock.now(performance.now());
      return goAt === null || now === null ? null : Math.max(0, (goAt - now) / 1000);
    },
    silentFor: () => (lastSnapshot ? performance.now() - lastSnapshot : 0),
    /** Once a frame: place everyone else, move rockets, and report our own kart. */
    frame(dt) {
      if (!race) return;
      const now = performance.now();
      // Twenty reports a second are due, so silence means the connection is dead.
      if (!finished && lastSnapshot && now - Math.max(lastSnapshot, reopenedAt) > 4000) {
        reopenedAt = now;
        conn.reopen();
      }
      race.racers.forEach((r, i) => {
        if (r !== mine) karts[i].apply(r.kart, race.track, now, dt);
      });
      for (const o of race.objects) {
        o.age += dt;
        if (o.kind !== 'rocket') continue;
        o.x += Math.sin(o.yaw) * ROCKET_SPEED * dt;
        o.z += Math.cos(o.yaw) * ROCKET_SPEED * dt;
        o.distance += ROCKET_SPEED * dt;
      }
      sendIn -= dt * 1000;
      if (mine && sendIn <= 0) {
        sendIn = Math.max(0, sendIn + SEND_MS);
        conn.send({ t: 'k', c: Math.round(now * 10) / 10, k: packKart(mine.kart) });
      }
    },
    leave() {
      done = true;
      remember(code, null);
      conn.send({ t: 'leave' });
      conn.close();
    },
  };
}
