// Sets up the scene and runs the game loop: fixed-rate race logic, smooth drawing in between.
import * as THREE from 'three';
import { buildTrack, poseAt, safeSpeed } from './shared/track.js';
import { TEST_TRACK, TRACKS } from './shared/tracks.js';
import { STEP, TUNING, overheated, resetKart, rise } from './shared/kart.js';
import { KARTS, statBars } from './shared/karts.js';
import { PULSE_RADIUS } from './shared/items.js';
import { createRace, stepRace } from './shared/race.js';
import { createInput, isTouch } from './input.js';
import { THEMES } from './themes.js';
import { buildWorld, disposeWorld } from './world.js';
import { buildKartModel } from './kartModel.js';
import { createKartView, createParticles, createTrail, createWind, nameTag } from './kartView.js';
import { MASCOTS, drawFlag, firstCharacters, isFlag } from './flags.js';
import { createItemView } from './itemView.js';
import { createHud, drawThumb, formatTime } from './hud.js';
import { createSound } from './sound.js';
import { createTuning } from './tuning.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const RIVALS = [
  { name: 'Pip', type: 'zipper', paint: '#1f8a5b', trim: '#f4f1e8', suit: '#22303c', number: '3', flag: 'frog' },
  { name: 'Juno', type: 'comet', paint: '#8a4fd8', trim: '#58e6ff', suit: '#f4f1e8', number: '8', flag: 'cat' },
  { name: 'Brick', type: 'rhino', paint: '#f08a1d', trim: '#22303c', suit: '#7a3b12', number: '21', flag: 'bear' },
  { name: 'Wren', type: 'javelin', paint: '#1f7fd1', trim: '#ffc83d', suit: '#f4f1e8', number: '5', flag: 'shark' },
  { name: 'Dash', type: 'zipper', paint: '#f25fa5', trim: '#f4f1e8', suit: '#3a2a6b', number: '12', flag: 'ghost' },
];
const PLAYER = {
  comet: { paint: '#e8352e', trim: '#ffc83d', suit: '#2456c9', number: '7' },
  zipper: { paint: '#9ad11f', trim: '#2b2f3a', suit: '#2b2f3a', number: '7' },
  javelin: { paint: '#f4f1e8', trim: '#e8352e', suit: '#16324a', number: '7' },
  rhino: { paint: '#c9972b', trim: '#22303c', suit: '#4a5a2a', number: '7' },
};
const STORE = 'karthero-choice';

start().catch((err) => {
  console.error(err);
  $('startText').textContent = 'The game could not start. It needs WebGL; try reloading or another browser.';
});

async function start() {
  const maps = [...TRACKS, TEST_TRACK];
  const tracks = Object.fromEntries(maps.map((def) => [def.id, buildTrack(def)]));

  // ------------------------------------------------------------ scene
  const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
  let sharpness = Math.min(devicePixelRatio, isTouch ? 1.5 : 2);
  renderer.setPixelRatio(sharpness);
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#fff', 100, 500);
  const hemi = new THREE.HemisphereLight('#fff', '#888', 1.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff', 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(isTouch ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 170 });
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  // ------------------------------------------------------------ the map
  let track;
  let theme;
  let world;
  let sky;
  let reflections;
  const lightFrom = new THREE.Vector3();
  function loadTrack(id) {
    if (track?.id === id) return;
    if (world) {
      scene.remove(world);
      disposeWorld(world);
    }
    track = tracks[id];
    theme = THEMES[id];
    world = buildWorld(track, theme, { light: isTouch });
    scene.add(world);
    sky = world.getObjectByName('sky');
    scene.fog.color.set(theme.fog[0]);
    scene.fog.near = theme.fog[1];
    scene.fog.far = theme.fog[2];
    hemi.color.set(theme.hemi[0]);
    hemi.groundColor.set(theme.hemi[1]);
    hemi.intensity = theme.hemi[2];
    sun.color.set(theme.light[0]);
    sun.intensity = theme.light[1];
    lightFrom.set(...theme.lightFrom);
    particles.setDust(theme.dust);
    // The sky is what shiny paint and chrome reflect.
    const skyScene = new THREE.Scene();
    const dome = sky.clone();
    dome.position.set(0, 0, 0);
    skyScene.add(dome);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(800, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: theme.ground ?? theme.hemi[1] }));
    ground.position.y = -30;
    skyScene.add(ground);
    const pmrem = new THREE.PMREMGenerator(renderer);
    reflections?.dispose();
    reflections = pmrem.fromScene(skyScene, 0, 1, 1000);
    scene.environment = reflections.texture;
    scene.environmentIntensity = 0.55;
    pmrem.dispose();
    ground.geometry.dispose();
    ground.material.dispose();
  }

  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 1200);
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  const particles = createParticles(scene, camera);
  const wind = createWind(scene);
  const sound = createSound();
  const hud = createHud();
  const tuning = createTuning($('tuning'));
  const myViews = {}; // the player's karts, built when first picked
  const rivalViews = RIVALS.map((r) => {
    const view = createKartView(buildKartModel(r), r.flag, r.paint);
    view.root.add(nameTag(r.name, r.paint));
    return view;
  });

  // ------------------------------------------------------------ the race
  let race;
  let me;
  let cars = []; // one per racer: { racer, view, trail, prev }
  let items;
  let colors = [];
  let kartType = 'comet';
  let flag = 'fox'; // a mascot, or 'custom:' and the player's own characters
  let mode = 'smart'; // 'easy', 'smart' or 'free'
  let driving = false;
  let wrongWayFor = 0;
  let warnIn = 0;
  let resultsIn = 0;
  const chase = { yaw: 0, fov: 62, shake: 0, distance: 6.2, time: 0, y: 0, slope: 0, orbit: 0.6 };

  function newRace() {
    items?.dispose();
    for (const car of cars) scene.remove(car.view.root);
    const free = mode === 'free' || Boolean(track.straight);
    const rivals = free ? [] : RIVALS;
    // The player starts at the back of the grid: more to overtake.
    race = createRace(track, {
      drivers: [...rivals.map((r) => ({ name: r.name, kart: r.type, level: mode })), { name: 'You', kart: kartType, human: true }],
      laps: free ? Infinity : 3,
      items: !free,
    });
    me = race.racers.at(-1);
    colors = [...rivals, PLAYER[kartType]].map((d) => d.paint);
    myViews[kartType] ??= createKartView(buildKartModel({ type: kartType, ...PLAYER[kartType] }), flag, PLAYER[kartType].paint);
    myViews[kartType].setFlag(flag);
    cars = race.racers.map((racer, i) => {
      const view = racer === me ? myViews[kartType] : rivalViews[i];
      scene.add(view.root);
      return { racer, view, trail: createTrail(), prev: pose(racer.kart) };
    });
    items = createItemView(scene, race);
    chase.yaw = me.kart.yaw;
    chase.y = me.kart.y;
    chase.slope = 0;
    wrongWayFor = warnIn = resultsIn = 0;
    hud.start(race);
    debt = 0;
    // For tests and the browser console.
    window.karthero = { race, me, kart: me.kart, laps: me.laps, track, poseAt, safeSpeed, renderer, sound };
  }

  const pose = ({ x, y, z, yaw }) => ({ x, y, z, yaw });
  const myCar = () => cars[me.id];
  function reset() {
    if (me.finished || race.countdown > 0 || me.kart.fall > 0) return;
    resetKart(me.kart, track);
    Object.assign(myCar().prev, pose(me.kart));
    chase.yaw = me.kart.yaw;
    myCar().trail.lastSkid = null;
  }

  const input = createInput((code) => {
    if (!driving) return;
    if (code === 'KeyR') reset();
    if (code === 'KeyT') tuning.toggle();
    if (code === 'KeyM') toggleMute();
    if (code === 'Escape') openMenu();
  });

  const showMute = () => ($('mute').textContent = sound.muted ? '🔇' : '🔊');
  function toggleMute() {
    sound.toggleMute();
    showMute();
  }
  showMute();

  // ------------------------------------------------------------ one fixed step
  function step(controls) {
    for (const car of cars) Object.assign(car.prev, pose(car.racer.kart));
    const bestBefore = me.laps.best;
    const coolBefore = !overheated(me.kart);
    stepRace(race, { [me.id]: controls }, STEP);
    if (track.straight) {
      // Carried from one end to the other: move the last position too, so nothing slides across.
      const jump = me.kart.z - myCar().prev.z;
      if (Math.abs(jump) > track.length / 2) myCar().prev.z += Math.sign(jump) * track.length;
    }
    if (coolBefore && overheated(me.kart)) sound.play('hot');
    if (me.kart.hit > 5) {
      chase.shake = Math.max(chase.shake, Math.min(1, me.kart.hit / 18));
      particles.burst(me.kart.x, me.kart.y, me.kart.z, '#ffe9a0', 14);
      sound.play('hit', me.kart.hit / 22);
    }
    for (const e of race.events.splice(0)) onEvent(e, bestBefore);
  }

  function onEvent(e, bestBefore) {
    const mine = e.racer === me.id;
    // Sounds fade with distance and are skipped when far away.
    const near = e.x === undefined ? 1 : Math.max(0, 1 - Math.hypot(e.x - me.kart.x, e.z - me.kart.z) / 75);
    const racer = race.racers[e.racer];
    switch (e.type) {
      case 'count':
        hud.say(e.number, 0.95);
        sound.play('beep');
        break;
      case 'go':
        hud.say('GO!', 1.2);
        sound.play('go');
        break;
      case 'pad':
        if (mine) sound.play('pad');
        break;
      case 'box':
        if (near) particles.burst(e.x, e.y, e.z, '#7fe3ff', 18);
        if (mine) sound.play('pickup');
        break;
      case 'item':
        if (mine) sound.play('gotItem');
        break;
      case 'use':
        if (e.item === 'nitro' || e.item === 'triple') {
          if (near) particles.burst(e.x, e.y, e.z, '#ffb300', 18);
          sound.play('boost', 2, near);
        } else if (e.item === 'rocket') sound.play('launch', null, near);
        else if (e.item === 'shield') sound.play('shield', null, near);
        else if (e.item !== 'pulse') sound.play('drop', null, near);
        break;
      case 'pulse':
        items.pulse(e.x, e.y, e.z, PULSE_RADIUS);
        sound.play('pulse', null, near);
        break;
      case 'explode':
        items.explode(e.x, e.y, e.z, true);
        particles.burst(e.x, e.y, e.z, '#ff9d1e', 36);
        sound.play('explode', null, near);
        if (near > 0.7) chase.shake = Math.max(chase.shake, near * 0.7);
        break;
      case 'splat':
        particles.burst(e.x, e.y, e.z, '#7b4dff', 14);
        sound.play('splat', null, near);
        break;
      case 'blocked':
        particles.burst(e.x, e.y, e.z, '#8fd0ff', 26);
        sound.play('block', null, near);
        if (mine) hud.say('Blocked!');
        break;
      case 'hit':
        particles.burst(e.x, e.y, e.z, '#ffe9a0', 22);
        sound.play('spin', null, near);
        if (mine) {
          chase.shake = 1;
          hud.say({ rocket: 'Rocketed!', mine: 'Boom!', oil: 'Slipped!', pulse: 'Zapped!' }[e.cause]);
        } else if (e.by === me.id) hud.say(`You hit ${racer.name}!`);
        break;
      case 'bump':
        if (near) particles.burst(e.x, e.y, e.z, '#ffe9a0', 6);
        if (e.a === me.id || e.b === me.id) {
          sound.play('hit', e.strength / 30);
          chase.shake = Math.max(chase.shake, Math.min(0.5, e.strength / 30));
        }
        break;
      case 'launch':
        if (near) particles.burst(e.x, e.y, e.z, '#ffd98a', 16);
        sound.play('boost', 2, near);
        if (mine) {
          chase.shake = Math.max(chase.shake, 0.35);
          hud.say(e.strength > 0.95 ? 'Perfect launch!' : 'Launch!', 1.1);
        }
        break;
      case 'land':
        if (near) particles.burst(e.x, e.y - 0.4, e.z, theme.dust, Math.min(16, 4 + e.strength));
        if (mine) {
          chase.shake = Math.max(chase.shake, Math.min(0.6, e.strength / 22));
          sound.play('hit', e.strength / 34);
        }
        break;
      case 'fall':
        if (mine) {
          hud.say('Whoa!');
          sound.play('fall');
        }
        break;
      case 'rescue':
        // Jump straight to the new place instead of sliding there.
        Object.assign(cars[racer.id].prev, pose(racer.kart));
        cars[racer.id].trail.lastSkid = null;
        if (mine) {
          chase.yaw = racer.kart.yaw;
          chase.y = racer.kart.y;
          sound.play('rescue');
        }
        break;
      case 'lap':
        if (mine && !me.finished) {
          const record = bestBefore === null || me.laps.last < bestBefore;
          const final = me.laps.lap === race.totalLaps;
          hud.say(final ? 'Final lap!' : `${formatTime(me.laps.last)}${record && bestBefore !== null ? ' · Best lap!' : ''}`, 2.2);
          sound.play(record ? 'best' : 'lap');
        }
        break;
      case 'finish':
        if (mine) {
          hud.say('Finish!', 2.4);
          sound.play('best');
          resultsIn = 2.2;
        }
        break;
    }
  }

  // ------------------------------------------------------------ drawing
  const look = new THREE.Vector3();
  function draw(alpha, dt, lookBack) {
    for (const { racer, view, trail, prev } of cars) {
      const { kart } = racer;
      const x = prev.x + (kart.x - prev.x) * alpha;
      const y = prev.y + (kart.y - prev.y) * alpha;
      const z = prev.z + (kart.z - prev.z) * alpha;
      const yaw = prev.yaw + (kart.yaw - prev.yaw) * alpha;
      view.update(kart, x, y, z, yaw, dt);
      const visible = racer === me || Math.hypot(x - me.kart.x, z - me.kart.z) < 110;
      if (driving && (race.countdown === 0 || kart.burning) && visible) particles.emitFor(kart, x, y, z, yaw, dt, trail);
    }
    items.update(dt, cars.map((c) => c.view.root), particles);
    particles.update(dt);

    const { kart } = me;
    const { x, y, z } = myCar().view.root.position;
    const yaw = myCar().view.root.rotation.y;
    if (!calm) wind.update(theme.quiet ? { speed: 0, boost: 0 } : kart, x, chase.y, z, chase.yaw, dt);
    const turn = Math.atan2(Math.sin(yaw - chase.yaw), Math.cos(yaw - chase.yaw));
    chase.yaw += turn * (1 - Math.exp(-5.5 * dt));
    chase.y += (y - chase.y) * (1 - Math.exp(-16 * dt));
    const slopeNow = kart.air ? 0 : rise(kart.road, Math.sin(chase.yaw), Math.cos(chase.yaw));
    chase.slope += (slopeNow - chase.slope) * (1 - Math.exp(-4 * dt));
    const way = lookBack ? -1 : 1;
    const slope = chase.slope * way;
    const fx = Math.sin(chase.yaw) * way;
    const fz = Math.cos(chase.yaw) * way;
    chase.shake *= Math.exp(-7 * dt);
    chase.time += dt;
    const fast = Math.max(0, Math.min(1.5, kart.speed / TUNING.maxSpeed));
    const boosting = kart.boost > 0;
    // Low and close; boosting lets the kart pull away from the camera for a moment.
    chase.distance += ((boosting ? 7.1 : 5.9 + fast * 0.3) - chase.distance) * (1 - Math.exp(-4 * dt));
    const shake = calm ? 0 : chase.shake * 0.5;
    const rumble = calm ? 0 : Math.max(0, fast - 0.6) * 0.035 + (boosting ? 0.035 : 0) + (kart.burning ? 0.03 : 0) + (kart.offroad ? fast * 0.12 : 0);
    const bobX = Math.sin(chase.time * 53) * rumble + (Math.random() - 0.5) * shake;
    const bobY = Math.sin(chase.time * 67) * rumble + (Math.random() - 0.5) * shake;
    if (!driving) {
      // In the menu, circle the chosen kart.
      chase.orbit += calm ? 0 : dt * 0.35;
      const a = yaw + Math.PI * 0.15 + Math.sin(chase.orbit) * 0.75;
      const far = camera.aspect < 1 ? 9.5 : 7.2;
      camera.position.set(x + Math.sin(a) * far, y + 2.3, z + Math.cos(a) * far);
      camera.lookAt(look.set(x, y - (camera.aspect < 1 ? 1.6 : 1), z));
    } else if (kart.fall > 0) {
      camera.lookAt(look.set(x, y, z)); // stay up on the road and watch
    } else {
      camera.position.set(x - fx * chase.distance - fz * bobX, chase.y + 2.75 - slope * chase.distance * 0.8 + bobY, z - fz * chase.distance + fx * bobX);
      camera.lookAt(look.set(x + fx * 6, chase.y + 1.25 + slope * 6, z + fz * 6));
    }
    if (!calm && driving) camera.rotateZ(kart.yawRate * fast * -0.018 * way); // lean into bends
    // A wider view at speed makes boosts feel fast. Portrait screens need more room.
    const base = camera.aspect < 1 ? 78 : 62;
    const want = !driving ? 50 : base + (calm ? 0 : fast * 14 + (boosting ? 12 : 0));
    chase.fov += (want - chase.fov) * (1 - Math.exp(-5 * dt));
    camera.fov = chase.fov;
    camera.updateProjectionMatrix();

    world.userData.update(dt, camera);
    sky.position.set(x, y, z);
    sun.target.position.set(x, y, z);
    sun.position.copy(sun.target.position).add(lightFrom);
    const rocket = hud.update(race, me, wrongWayFor > 1, colors);
    // Beep faster as a rocket closes in.
    warnIn -= dt;
    if (rocket !== null && driving && !me.finished && warnIn <= 0) {
      sound.play('warn');
      warnIn = Math.max(0.12, Math.min(0.7, rocket / 130));
    }
    renderer.render(scene, camera);
  }

  // If this device can't keep up, draw fewer pixels rather than fewer frames.
  let frames = 0;
  let frameTime = 0;
  function adaptSharpness(dt) {
    if (!driving || dt >= 0.1) return; // a stall or a hidden tab says nothing about speed
    frames++;
    frameTime += dt;
    if (frameTime < 2) return;
    if (frames / frameTime < 52 && sharpness > 0.7) {
      sharpness = Math.max(0.7, sharpness * 0.87);
      renderer.setPixelRatio(sharpness);
    }
    frames = frameTime = 0;
  }

  let last = performance.now();
  let debt = 0;
  const frame = (now) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); // after a hidden tab, don't race to catch up
    last = now;
    adaptSharpness(dt);
    const controls = input.read();
    if (driving) {
      debt += dt;
      let use = input.takeUse();
      while (debt >= STEP) {
        step({ ...controls, use });
        use = false;
        debt -= STEP;
      }
      if (use) input.holdUse(); // no step ran this frame; keep the press for the next one
      const { kart } = me;
      const backwards = kart.spin <= 0 && kart.vx * kart.road.tx + kart.vz * kart.road.tz < -3;
      wrongWayFor = backwards ? wrongWayFor + dt : 0;
      const waiting = race.countdown > 0;
      sound.update(waiting ? { ...kart, speed: 0 } : kart, controls, TUNING.maxSpeed, dt, KARTS[me.type].pitch, !theme.quiet);
      if (me.finished) {
        resultsIn -= dt;
        if (resultsIn <= 0) hud.results(race, me);
      }
    }
    draw(debt / STEP, dt, controls.back && driving);
  };

  // ------------------------------------------------------------ menu
  const pressed = (attr, value) => {
    for (const b of document.querySelectorAll(`[data-${attr}]`)) b.setAttribute('aria-pressed', b.dataset[attr] === value);
  };
  const remember = () => {
    try {
      localStorage.setItem(STORE, JSON.stringify({ track: track.id, kart: kartType, mode, flag }));
    } catch {
      // Not remembered.
    }
  };
  function chooseKart(type) {
    kartType = type;
    pressed('kart', type);
    $('kartBlurb').textContent = KARTS[type].blurb;
    newRace();
    remember();
  }
  function chooseFlag(next) {
    flag = next;
    pressed('flag', next);
    $('flagText').classList.toggle('on', next.startsWith('custom:'));
    myViews[kartType]?.setFlag(next);
    remember();
  }
  for (const [key, mascot] of Object.entries(MASCOTS)) {
    const button = document.createElement('button');
    button.className = 'flag';
    button.dataset.flag = key;
    button.title = mascot.name;
    button.setAttribute('aria-label', `${mascot.name} flag`);
    const canvas = document.createElement('canvas');
    drawFlag(canvas, key);
    button.append(canvas);
    button.onclick = () => chooseFlag(key);
    $('flags').insertBefore(button, $('flagText'));
  }
  $('flagText').oninput = (e) => {
    if (e.isComposing) return; // still choosing a character on the keyboard
    const text = firstCharacters($('flagText').value);
    if (text) chooseFlag(`custom:${text}`);
  };
  $('flagText').onchange = () => {
    // Show exactly what fits on the flag.
    const text = firstCharacters($('flagText').value);
    $('flagText').value = text;
    if (text) chooseFlag(`custom:${text}`);
    else if (flag.startsWith('custom:')) chooseFlag('fox');
  };
  let building = 0;
  function chooseTrack(id) {
    pressed('track', id);
    $('startText').textContent = 'Building the map…';
    // Let the message paint first; only the latest pick is built.
    const mine = ++building;
    setTimeout(() => {
      if (mine !== building || driving) return;
      loadTrack(id);
      newRace();
      const def = tracks[id];
      $('startText').textContent = `${def.name}: ${def.blurb}`;
      remember();
    }, 40);
  }
  for (const def of maps) {
    const card = document.createElement('button');
    card.className = 'card';
    card.dataset.track = def.id;
    const canvas = document.createElement('canvas');
    const name = document.createElement('span');
    name.textContent = def.name;
    card.append(canvas, name);
    card.onclick = () => chooseTrack(def.id);
    $('tracks').append(card);
    drawThumb(canvas, tracks[def.id], THEMES[def.id].menu);
  }
  for (const [key, def] of Object.entries(KARTS)) {
    const card = document.createElement('button');
    card.className = 'card';
    card.dataset.kart = key;
    const name = document.createElement('span');
    name.textContent = def.name;
    const bars = document.createElement('dl');
    for (const [stat, value] of Object.entries(statBars(key))) {
      const label = document.createElement('dt');
      label.textContent = stat;
      const bar = document.createElement('dd');
      bar.style.setProperty('--v', value);
      bar.setAttribute('aria-label', `${Math.round(value * 100)}%`);
      bars.append(label, bar);
    }
    card.append(name, bars);
    card.onclick = () => chooseKart(key);
    $('karts').append(card);
  }
  for (const b of document.querySelectorAll('[data-mode]')) {
    b.onclick = () => {
      mode = b.dataset.mode;
      pressed('mode', mode);
      newRace();
      remember();
    };
  }
  function openMenu() {
    driving = false;
    sound.quiet();
    newRace();
    for (const id of ['hud', 'mute', 'touch', 'results', 'tuning']) $(id).hidden = true;
    $('start').hidden = false;
    $('startText').textContent = `${track.name}: ${track.blurb}`;
  }
  function go() {
    document.activeElement?.blur();
    building++; // cancel a map still waiting to be built
    const picked = document.querySelector('[data-track][aria-pressed=true]').dataset.track;
    loadTrack(picked);
    newRace();
    $('start').hidden = true;
    $('hud').hidden = false;
    $('mute').hidden = false;
    $('touch').hidden = !isTouch;
    document.body.classList.toggle('touch', isTouch);
    sound.unlock();
    input.takeUse();
    driving = true;
    hud.say('3', 0.95);
    sound.play('beep');
  }
  $('go').onclick = go;
  $('again').onclick = go;
  $('menu').onclick = openMenu;
  $('reset').onclick = reset;
  $('mute').onclick = () => {
    toggleMute();
    $('mute').blur();
  };

  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORE)) ?? {};
  } catch {
    // Start fresh.
  }
  if (['easy', 'smart', 'free'].includes(saved.mode)) mode = saved.mode;
  if (Object.hasOwn(KARTS, saved.kart ?? '')) kartType = saved.kart;
  const first = Object.hasOwn(tracks, saved.track ?? '') ? saved.track : TRACKS[0].id;
  if (isFlag(saved.flag)) flag = saved.flag;
  if (flag.startsWith('custom:')) $('flagText').value = flag.slice(7);
  pressed('mode', mode);
  pressed('track', first);
  loadTrack(first);
  chooseKart(kartType);
  chooseFlag(flag);
  $('startText').textContent = `${track.name}: ${track.blurb}`;
  $('choices').hidden = false;
  document.querySelector(isTouch ? '.touchHelp' : '.help').hidden = false;
  $('go').focus({ preventScroll: true });
  renderer.setAnimationLoop(frame);
}
