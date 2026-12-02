// Everything drawn over the 3D view: position, laps, item, minimap, messages and results.
import { KARTS } from './shared/karts.js';
import { BURNOUT, overheated } from './shared/kart.js';
import { ITEMS, rocketWarning } from './shared/items.js';
import { standings } from './shared/race.js';

const $ = (id) => document.getElementById(id);
const set = (id, text) => {
  const el = $(id);
  if (el.textContent !== String(text)) el.textContent = text;
};
export const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;

export function formatTime(seconds) {
  const cs = Math.floor(seconds * 100 + 1e-6);
  const m = Math.floor(cs / 6000);
  return `${m}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}

const svg = (body) => `<svg viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;
const bolt = (x) => `<path transform="translate(${x} 0)" d="M36 4 14 36h14l-6 24 26-34H33z" fill="#ffc83d" stroke="#7a4b00" stroke-width="3" stroke-linejoin="round"/>`;
export const ICONS = {
  nitro: svg(bolt(1)),
  triple: svg(`<g transform="translate(-13 8) scale(.75)">${bolt(0)}</g><g transform="translate(5 4) scale(.85)">${bolt(0)}</g><g transform="translate(26 8) scale(.75)">${bolt(0)}</g>`),
  rocket: svg('<g transform="rotate(45 32 32)"><path d="M32 2c9 9 11 20 11 30v14H21V32C21 22 23 11 32 2z" fill="#f7f5ee" stroke="#16324a" stroke-width="3"/><path d="M32 2c6 6 8.600 12 9.800 18H22.200C23.400 14 26 8 32 2z" fill="#e8352e"/><path d="M21 34 10 48l11-2zM43 34l11 14-11-2z" fill="#e8352e"/><path d="M25 48h14l-7 14z" fill="#ff9d1e"/></g>'),
  mine: svg('<path d="M32 10v8M14 18l6 6M50 18l-6 6" stroke="#c9d0d8" stroke-width="5" stroke-linecap="round"/><path d="M14 42a18 18 0 0 1 36 0z" fill="#4a515b"/><rect x="6" y="40" width="52" height="13" rx="6" fill="#ffc83d"/><circle cx="32" cy="32" r="5" fill="#ff2a1f"/>'),
  oil: svg('<path d="M32 6c9 13 16 21 16 31a16 16 0 0 1-32 0C16 27 23 19 32 6z" fill="#1b1628" stroke="#b48cff" stroke-width="3"/><path d="M24 38a8 8 0 0 0 7 9" stroke="#2fd0c0" stroke-width="4" fill="none" stroke-linecap="round"/>'),
  shield: svg('<path d="M32 5 54 13v17c0 14-9 24-22 29C19 54 10 44 10 30V13z" fill="#2f9bff" stroke="#e7f5ff" stroke-width="4"/><path d="M32 12v40c-9-4-15-12-15-22V18z" fill="#8fd0ff"/>'),
  pulse: svg('<g fill="none" stroke-width="5"><circle cx="32" cy="32" r="7" fill="#fff" stroke="#58e6ff"/><circle cx="32" cy="32" r="17" stroke="#58e6ff"/><circle cx="32" cy="32" r="27" stroke="#b48cff"/></g>'),
};

export function createHud() {
  let notice = { text: '', until: 0 };
  const names = Object.keys(ITEMS);
  let icon = '';
  let spareIcon = '';
  let map = null;

  function showItem(key) {
    if (key === icon) return;
    icon = key;
    $('item').innerHTML = ICONS[key] ?? '';
    $('itemTouch').innerHTML = ICONS[key] ?? '';
  }

  function showSpare(key) {
    if (key === spareIcon) return;
    spareIcon = key;
    $('spare').innerHTML = ICONS[key] ?? '';
    $('spareTouch').innerHTML = ICONS[key] ?? '';
  }

  return {
    say(text, seconds = 1.6) {
      notice = { text, until: performance.now() + seconds * 1000 };
    },
    start(race) {
      map = createMinimap(race.track);
      const alone = race.racers.length === 1;
      $('place').hidden = alone;
      $('itemBox').hidden = $('itemTouch').hidden = $('spareTouch').hidden = race.boxes.length === 0;
      $('results').hidden = true;
      notice.until = 0;
    },
    update(race, me, wrongWay, colors) {
      const { kart, laps } = me;
      const total = race.totalLaps;
      set('lap', total === Infinity ? laps.lap || '–' : `${Math.min(total, Math.max(1, laps.lap))}/${total}`);
      set('time', formatTime(total === Infinity ? laps.lapTime : (me.time ?? race.time)));
      set('last', laps.last === null ? '–' : formatTime(laps.last));
      set('best', laps.best === null ? '–' : formatTime(laps.best));
      set('rank', me.rank);
      set('rankSuffix', ordinal(me.rank).replace(/\d+/, ''));
      set('rankOf', `/ ${race.racers.length}`);
      set('speed', Math.round(Math.abs(kart.speed) * 3));
      const charging = kart.burnout > 0;
      $('burnout').hidden = !charging;
      if (charging) {
        const ready = kart.burnout >= BURNOUT.ready;
        $('burnoutBar').style.width = `${Math.min(1, kart.burnout / BURNOUT.hot) * 100}%`;
        $('burnout').className = overheated(kart) ? 'hot' : ready ? 'ready' : '';
        set('burnoutText', overheated(kart) ? 'Too hot!' : ready ? 'Release to launch!' : 'Burnout');
      }
      // A roll fills the hand if it's empty, otherwise the spare slot.
      const rolled = me.rolling > 0 ? names[Math.floor(performance.now() / 80) % names.length] : null;
      showItem(rolled && !me.item ? rolled : (me.item ?? ''));
      showSpare(rolled && me.item ? rolled : (me.spare ?? ''));
      $('spareBox').classList.toggle('ready', Boolean(me.spare));
      $('spareTouch').classList.toggle('ready', Boolean(me.spare));
      $('itemBox').classList.toggle('ready', Boolean(me.item));
      $('itemTouch').classList.toggle('ready', Boolean(me.item));
      set('itemName', me.item ? ITEMS[me.item].name + (me.charges > 1 ? ` ×${me.charges}` : '') : '');

      const rocket = rocketWarning(race, me);
      $('warning').hidden = rocket === null || me.finished;
      if (rocket !== null) set('warningText', `${Math.round(rocket)} m`);

      const now = performance.now();
      set('notice', wrongWay ? 'Wrong way!' : now < notice.until ? notice.text : '');
      map?.draw(race, me, colors);
      return rocket;
    },
    /** online: others may still be racing. over: these are the final results. */
    results(race, me, { online = false, over = !online } = {}) {
      const order = standings(race);
      const rows = order.map((r) => {
        const row = document.createElement('tr');
        if (r === me) row.className = 'me';
        for (const value of [ordinal(r.rank), r.name, KARTS[r.type].name, r.finished ? formatTime(r.time) : online && over ? 'Not finished' : 'Racing…', r.hitsLanded]) {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.append(cell);
        }
        return row;
      });
      $('resultRows').replaceChildren(...rows);
      set('resultTitle', !me.finished ? 'Race over' : me.rank === 1 ? 'You won!' : `You finished ${ordinal(me.rank)}`);
      set('resultBest', me.laps.best === null ? '' : `Your best lap: ${formatTime(me.laps.best)}`);
      // No autofocus: a held item key must not press a button.
      $('results').hidden = false;
    },
  };
}

/** A map's outline for its card in the menu. */
export function drawThumb(canvas, track, color) {
  const size = 92;
  const ratio = Math.min(2, devicePixelRatio || 1);
  canvas.width = canvas.height = size * ratio;
  const c = canvas.getContext('2d');
  c.scale(ratio, ratio);
  const xs = track.samples.map((s) => s.x);
  const zs = track.samples.map((s) => s.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const k = (size - 22) / Math.max(x1 - x0, z1 - z0);
  const path = new Path2D();
  track.samples.forEach((s, i) => path[i ? 'lineTo' : 'moveTo'](size / 2 - (s.x - (x0 + x1) / 2) * k, size / 2 - (s.z - (z0 + z1) / 2) * k));
  path.closePath();
  c.lineJoin = 'round';
  for (const [width, style] of [[9, 'rgba(0,0,0,.35)'], [5.5, color]]) {
    c.lineWidth = width;
    c.strokeStyle = style;
    c.stroke(path);
  }
}

function createMinimap(track) {
  const canvas = $('map');
  const size = 170;
  const ratio = Math.min(2, devicePixelRatio || 1);
  canvas.width = canvas.height = size * ratio;
  const c = canvas.getContext('2d');
  const xs = track.samples.map((s) => s.x);
  const zs = track.samples.map((s) => s.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const k = (size - 24) / Math.max(x1 - x0, z1 - z0);
  // +z is up, and +x is left, which is how the track looks when driving +z.
  const at = (x, z) => [size / 2 - (x - (x0 + x1) / 2) * k, size / 2 - (z - (z0 + z1) / 2) * k];

  const base = document.createElement('canvas');
  base.width = base.height = size * ratio;
  const b = base.getContext('2d');
  b.scale(ratio, ratio);
  b.lineJoin = 'round';
  const path = new Path2D();
  track.samples.forEach((s, i) => path[i ? 'lineTo' : 'moveTo'](...at(s.x, s.z)));
  path.closePath();
  for (const [width, color] of [[11, 'rgba(22,50,74,.75)'], [6, '#fff']]) {
    b.lineWidth = width;
    b.strokeStyle = color;
    b.stroke(path);
  }
  const s = track.samples[0];
  b.strokeStyle = '#e8352e';
  b.lineWidth = 3;
  b.beginPath();
  b.moveTo(...at(s.x - s.tz * 14, s.z + s.tx * 14));
  b.lineTo(...at(s.x + s.tz * 14, s.z - s.tx * 14));
  b.stroke();

  const dot = (x, z, r, color, edge) => {
    c.beginPath();
    c.arc(...at(x, z), r, 0, 7);
    c.fillStyle = color;
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = edge;
    c.stroke();
  };
  return {
    draw(race, me, colors) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, canvas.width, canvas.height);
      c.drawImage(base, 0, 0);
      c.scale(ratio, ratio);
      for (const o of race.objects) if (o.kind === 'rocket') dot(o.x, o.z, 2.5, '#ff2a1f', '#fff');
      for (const r of race.racers) if (r !== me) dot(r.kart.x, r.kart.z, 4.5, colors[r.id], '#16324a');
      dot(me.kart.x, me.kart.z, 6.5, colors[me.id], '#fff');
    },
  };
}
