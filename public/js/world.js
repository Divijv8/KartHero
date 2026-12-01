// Builds a map's scenery from its layout and theme (themes.js): land, road, walls,
// trackside and sky. Nothing here moves except what userData.update animates.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three';
import { nextSample, poseAt, project, within } from './shared/track.js';

const lambert = (options) => new THREE.MeshLambertMaterial(options);
const basic = (options) => new THREE.MeshBasicMaterial(options);
const UP = new THREE.Vector3(0, 1, 0);
let seed = 42;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const between = (a, b) => a + rand() * (b - a);
const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function buildWorld(track, theme, { light = false } = {}) {
  seed = 42;
  const world = new THREE.Group();
  world.userData.animate = [];
  world.userData.update = (dt, camera) => world.userData.animate.forEach((f) => f(dt, camera));
  if (track.straight) {
    addTestRoad(world, track, theme);
    addSky(world, theme);
    return world;
  }
  const land = createLand(track, theme);
  if (theme.land) addLand(world, track, theme, land);
  addRoad(world, track, theme);
  addTrackside(world, track, theme, land);
  const density = light ? 0.5 : 1;
  if (theme.scenery === 'meadow') addMeadow(world, track, theme, land, density);
  if (theme.scenery === 'frost') addFrost(world, track, land, density);
  if (theme.scenery === 'canyon') addCanyon(world, track, land, density);
  if (theme.scenery === 'city') addCity(world, track, land, density);
  if (theme.scenery === 'sky') addIslands(world, track, density);
  addSky(world, theme);
  if (theme.snow) addSnow(world, light ? 350 : 800);
  return world;
}

/** Only the road, with the distance painted on it every 100 m. */
function addTestRoad(world, track, theme) {
  const strip = new THREE.Group();
  addRoad(strip, track, theme);
  for (let d = 100; d < track.length; d += 100) {
    const map = canvasTexture(256, 96, (c, w, h) => {
      c.fillStyle = '#fff';
      c.font = '900 76px "Trebuchet MS", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(`${d} m`, w / 2, h / 2 + 4, w - 10);
    });
    strip.add(decal(poseAt(track, d + 3), 7, 2.6, 0.08, basic({ map })));
    strip.add(decal(poseAt(track, d), track.roadHalf * 2, 0.35, 0.08, basic({ color: '#fff' })));
  }
  world.add(strip);
  // Copies beyond both ends, so the join is never seen.
  for (const side of [-1, 1]) {
    const copy = strip.clone();
    copy.position.z = side * track.length;
    world.add(copy);
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, track.length * 3).rotateX(-Math.PI / 2), lambert({ color: theme.ground }));
  ground.position.set(0, -2, track.length / 2);
  world.add(ground);
}

export function disposeWorld(world) {
  world.traverse((o) => {
    o.geometry?.dispose();
    for (const m of [o.material].flat()) {
      if (!m) continue;
      m.map?.dispose();
      m.emissiveMap?.dispose();
      m.dispose();
    }
    if (o.isInstancedMesh) o.dispose();
  });
}

// ---------------------------------------------------------------- helpers

function canvasTexture(w, h, draw, repeat = false) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const speckle = (c, w, h, count, colors, size) => {
  for (let i = 0; i < count; i++) {
    c.fillStyle = colors[Math.floor(rand() * colors.length)];
    c.fillRect(rand() * w, rand() * h, size * between(0.5, 1.5), size * between(0.5, 1.5));
  }
};

/**
 * A ribbon that follows the road between two edges, given as [lateral, height above it].
 * `color(i)` tints the piece at sample i; `skip(i)` leaves pieces out. The texture's u runs
 * from a to b, and it repeats along the track every `tile` metres.
 */
function ribbon(track, a, b, { color, map, tile = 16, skip, material }) {
  const positions = [];
  const colors = [];
  const uvs = [];
  const c = new THREE.Color('#fff');
  const repeats = Math.round(track.length / tile);
  for (let i = 0; i < track.count; i++) {
    if (skip?.(i)) continue;
    const p = track.samples[i];
    const q = nextSample(track, i);
    const at = (s, [lateral, y]) => [s.x - s.tz * lateral, s.y + lateral * s.bank + y, s.z + s.tx * lateral];
    const [p1, p2, q1, q2] = [at(p, a), at(p, b), at(q, a), at(q, b)];
    const v1 = (i / track.count) * repeats;
    const v2 = ((i + 1) / track.count) * repeats;
    positions.push(...p1, ...p2, ...q1, ...q1, ...p2, ...q2);
    uvs.push(0, v1, 1, v1, 0, v2, 0, v2, 1, v1, 1, v2);
    if (color) c.set(color(i));
    for (let k = 0; k < 6; k++) colors.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material ?? lambert({ vertexColors: true, map: map ?? null, side: THREE.DoubleSide }));
  mesh.receiveShadow = true;
  return mesh;
}

/** Point an object along the road, tilted with its slope and bank. */
function settle(object, pose, lift = 0) {
  object.position.set(pose.x, pose.y + lift, pose.z);
  object.rotation.set(-Math.atan(pose.slope), pose.yaw, -Math.atan(pose.bank), 'YXZ');
}

/** A flat decal on the road. The top of the texture points in the racing direction. */
function decal(pose, width, length, lift, material) {
  const g = new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2).rotateY(Math.PI);
  const mesh = new THREE.Mesh(g, material);
  Object.assign(material, { transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  settle(mesh, pose, lift);
  mesh.receiveShadow = true;
  return mesh;
}

/** Give a geometry a flat colour, or a vertical gradient between two colours. */
function tint(geometry, low, high = low) {
  let g = geometry;
  if (!g.index) g = mergeVertices(g);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  const a = new THREE.Color(low);
  const b = new THREE.Color(high);
  const c = new THREE.Color();
  const p = g.attributes.position;
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = max.y > min.y ? (p.getY(i) - min.y) / (max.y - min.y) : 0;
    c.copy(a).lerp(b, t).toArray(colors, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g;
}

/** A smooth, lumpy ball for foliage and rocks. */
function blob(radius, detail, lump, flatten = 1) {
  let g = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const k = between(0, 20);
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v / radius);
    const f = 1 + lump * (Math.sin(x * 5 + k) * Math.cos(y * 4.3 + k) + 0.6 * Math.sin(z * 7 + k * 2));
    p.setXYZ(i, x * radius * f, y * radius * f * flatten, z * radius * f);
  }
  g.computeVertexNormals();
  return g;
}

function merged(parts) {
  return mergeGeometries(parts.map((g) => {
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
    return g;
  }));
}

const CHUNK = 90;

/** Instances split into map squares, so what is off screen is never drawn. */
function scatter(world, geometry, spots, { colors, shadow = true, material = lambert({ vertexColors: true }) } = {}) {
  const chunks = new Map();
  for (const s of spots) {
    const key = `${Math.floor(s.x / CHUNK)},${Math.floor(s.z / CHUNK)}`;
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push(s);
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const c = new THREE.Color();
  for (const list of chunks.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((s, i) => {
      q.setFromAxisAngle(UP, s.turn ?? 0);
      const k = s.size ?? 1;
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, s.y ?? 0, s.z), q, new THREE.Vector3(k, k * (s.tall ?? 1), k)));
      if (colors) mesh.setColorAt(i, c.set(colors[Math.floor(rand() * colors.length)]));
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    world.add(mesh);
  }
}

// ---------------------------------------------------------------- land

/** Ground heights. Near the road the land follows it; further out it rises into hills. */
function createLand(track, theme) {
  const W = track.wallHalf;
  const { hills = [0, 0, 0, 0] } = theme;
  const wave = (x, z) => Math.sin(x * 0.021 + 1) * Math.cos(z * 0.017) + 0.5 * Math.sin(x * 0.047 + z * 0.031);
  const about = (x, z) => {
    let nearest = Infinity;
    let weights = 0;
    let heights = 0;
    for (let i = 0; i < track.count; i += 4) {
      const s = track.samples[i];
      const d2 = (s.x - x) ** 2 + (s.z - z) ** 2;
      nearest = Math.min(nearest, d2);
      const w = 1 / (d2 + 4) ** 3;
      weights += w;
      heights += w * s.y;
    }
    return { d: Math.sqrt(nearest), road: heights / weights };
  };
  const heightAt = (x, z) => {
    const { d, road } = about(x, z);
    if (!theme.land) return -80;
    const [near, nearWave, far, farWave] = hills;
    const ridges = theme.jagged ? Math.abs(Math.sin(x * 0.033 + z * 0.012) + Math.cos(z * 0.041 - x * 0.015)) * theme.jagged * smooth(60, 220, d) : 0;
    return road - smooth(W, W + 9, d) * 1.1
      + smooth(W + 14, 120, d) * (near + wave(x, z) * nearWave)
      + smooth(110, 330, d) * (far + wave(x * 0.6, z * 0.6) * farWave) + ridges;
  };
  const xs = track.samples.map((s) => s.x);
  const zs = track.samples.map((s) => s.z);
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  return { about, heightAt, wave, box };
}

function addLand(world, track, theme, { about, heightAt, wave, box }) {
  const cx = (box.x0 + box.x1) / 2;
  const cz = (box.z0 + box.z1) / 2;
  const size = 1100;
  const n = 170;
  const g = new THREE.PlaneGeometry(size, size, n, n).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + cx;
    const z = p.getZ(i) + cz;
    // Tucked well under the road, so the coarse mesh never pokes through it.
    const under = 1 - smooth(track.wallHalf + 3, track.wallHalf + 9, about(x, z).d);
    p.setY(i, heightAt(x, z) - 0.15 - under * 1.4);
  }
  g.computeVertexNormals();
  const colors = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  const steep = new THREE.Color(theme.steep ?? theme.ground);
  const [h, s, l] = Object.values(new THREE.Color(theme.ground).getHSL({}));
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    c.setHSL(h + wave(x * 2.3, z * 2.3) * 0.01, s, l + wave(x * 3.1, z * 2.7) * 0.03);
    const t = Math.max(0, Math.min(1, (0.95 - g.attributes.normal.getY(i)) / 0.16));
    c.lerp(steep, t * 0.85).toArray(colors, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const map = bladeTexture(theme.grain ?? ['#f1f6e2', '#d9e8c4', '#cfe0b5', '#ffffff'], theme.smoothGround);
  map.repeat.set(size / 9, size / 9);
  const land = new THREE.Mesh(g, lambert({ vertexColors: true, map }));
  land.position.set(cx, 0, cz);
  land.receiveShadow = true;
  world.add(land);

  // Banks joining the walls to the land.
  const W = track.wallHalf;
  for (const side of [-1, 1]) {
    world.add(ribbon(track, [side * (W + 0.3), -0.15], [side * (W + 9), -1.6], { color: () => theme.verge[1], map: bladeTexture(theme.grain ?? ['#f1f6e2', '#d9e8c4'], theme.smoothGround), tile: 8 }));
  }
}

function bladeTexture(colors, flat = false) {
  return canvasTexture(256, 256, (c, w, h) => {
    c.fillStyle = '#fff';
    c.fillRect(0, 0, w, h);
    if (flat) {
      speckle(c, w, h, 2200, colors, 3);
      return;
    }
    for (let i = 0; i < 2600; i++) {
      const x = rand() * w;
      const y = rand() * h;
      c.strokeStyle = colors[Math.floor(rand() * colors.length)];
      c.lineWidth = between(0.8, 2);
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + between(-3, 3), y - between(3, 9));
      c.stroke();
    }
  }, true);
}

// ---------------------------------------------------------------- road

function addRoad(world, track, theme) {
  const { roadHalf: R, wallHalf: W } = track;
  const stripe = (n, a, b) => (i) => (Math.floor(i / n) % 2 ? a : b);
  const isOpen = (i) => within(track, track.open, i * track.step);
  const road = theme.road;

  const asphalt = canvasTexture(1024, 1024, (c, w, h) => {
    c.fillStyle = road.base;
    c.fillRect(0, 0, w, h);
    speckle(c, w, h, 26000, road.grain, 2.2);
    // Darker rubber where everyone drives.
    for (const x of [0.3, 0.42, 0.58, 0.7]) {
      const g = c.createLinearGradient((x - 0.06) * w, 0, (x + 0.06) * w, 0);
      g.addColorStop(0, 'rgba(28,31,37,0)');
      g.addColorStop(0.5, `rgba(28,31,37,${road.rubber ?? 0.26})`);
      g.addColorStop(1, 'rgba(28,31,37,0)');
      c.fillStyle = g;
      c.fillRect((x - 0.06) * w, 0, 0.12 * w, h);
    }
    if (road.worn) {
      for (let i = 0; i < 4; i++) {
        c.fillStyle = `rgba(35,38,45,${between(0.1, 0.22)})`;
        c.fillRect(between(0.1, 0.75) * w, between(0.1, 0.7) * h, between(50, 150), between(60, 180));
      }
      c.strokeStyle = 'rgba(28,30,36,.5)';
      for (let i = 0; i < 7; i++) {
        let x = between(0.1, 0.9) * w;
        let y = between(0.1, 0.6) * h;
        c.lineWidth = between(1.5, 3);
        c.beginPath();
        c.moveTo(x, y);
        for (let k = 0; k < 9; k++) c.lineTo((x += between(-16, 16)), (y += between(8, 26)));
        c.stroke();
      }
    }
    c.fillStyle = road.lines;
    c.fillRect(0.045 * w, 0, 14, h);
    c.fillRect(0.955 * w - 14, 0, 14, h);
    for (const y of [0, 0.5]) c.fillRect(w / 2 - 8, (y + 0.1) * h, 16, h * 0.24);
  }, true);
  world.add(ribbon(track, [-R, 0.03], [R, 0.03], { map: asphalt, tile: 16 }));

  if (theme.land) {
    const verge = bladeTexture(theme.grain ?? ['#e9f2d4', '#d2e4ba', '#c6dbab', '#fbfff2'], theme.smoothGround);
    const mown = stripe(9, ...theme.verge);
    world.add(ribbon(track, [-W, 0], [-R, 0.01], { color: mown, map: verge, tile: 4 }));
    world.add(ribbon(track, [R, 0.01], [W, 0], { color: mown, map: verge, tile: 4 }));
  } else {
    // A floating road: edges, sides and an underside.
    for (const side of [-1, 1]) {
      world.add(ribbon(track, [side * R, 0.02], [side * W, 0.02], { color: () => '#f4f1fb', skip: isOpen }));
      world.add(ribbon(track, [side * W, 0.02], [side * (W - 1.5), -1.6], { color: () => '#c9bfe8', skip: isOpen }));
      world.add(ribbon(track, [side * (R + 0.75), 0.03], [side * (W - 1.5), -1.6], { color: () => '#c9bfe8', skip: (i) => !isOpen(i) }));
    }
    world.add(ribbon(track, [-(W - 1.5), -1.6], [W - 1.5, -1.6], { color: () => '#a99dd6' }));
  }

  const kerb = canvasTexture(64, 128, (c, w, h) => {
    c.fillStyle = theme.kerb[0];
    c.fillRect(0, 0, w, h);
    c.fillStyle = theme.kerb[1];
    c.fillRect(0, 0, w, h / 2);
    c.fillStyle = 'rgba(0,0,0,.14)';
    for (let y = 0; y < h; y += 16) c.fillRect(0, y, w, 4);
  }, true);

  const banner = canvasTexture(128, 2048, (c, w, h) => {
    // u runs up the wall and v along it, so the writing is drawn sideways.
    const each = h / theme.banners.length;
    theme.banners.forEach(([back, front, text], i) => {
      c.fillStyle = back;
      c.fillRect(0, i * each, w, each);
      c.save();
      c.translate(w / 2, (i + 0.5) * each);
      c.rotate(Math.PI / 2);
      c.fillStyle = front;
      c.font = 'italic 900 74px "Trebuchet MS", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, 0, 4, each - 40);
      c.restore();
      c.fillStyle = 'rgba(0,0,0,.25)';
      c.fillRect(0, i * each, w, 4);
    });
  }, true);
  // Seen from the road, left and right walls run in opposite reading directions.
  const bannerLeft = banner.clone();
  bannerLeft.repeat.y = -1;
  bannerLeft.needsUpdate = true;

  for (const side of [-1, 1]) {
    world.add(ribbon(track, [side * (R - 0.35), 0.05], [side * (R + 0.75), 0.1], { map: kerb, tile: 5 }));
    const map = side > 0 ? banner : bannerLeft;
    const material = theme.glow
      ? basic({ map, side: THREE.DoubleSide, vertexColors: true })
      : null;
    const tone = theme.glow ? { color: () => '#8f8fa8' } : {};
    world.add(ribbon(track, [side * W, 0], [side * W, 1.05], { map, tile: 48, skip: isOpen, material, ...tone }));
    world.add(ribbon(track, [side * W, 1.05], [side * (W + 0.45), 1.05], { color: () => theme.wallTop, skip: isOpen }));
    world.add(ribbon(track, [side * (W + 0.45), 1.05], [side * (W + 0.45), theme.land ? -1.6 : -0.4], { color: () => theme.wallSide, skip: isOpen }));
    if (theme.glow) {
      const neon = theme.glow[side > 0 ? 0 : 1];
      world.add(ribbon(track, [side * (W - 0.02), 1.06], [side * (W + 0.3), 1.12], { material: basic({ color: neon, side: THREE.DoubleSide }), skip: isOpen }));
      world.add(ribbon(track, [side * (R - 0.75), 0.06], [side * (R - 0.45), 0.06], { material: basic({ color: neon, side: THREE.DoubleSide }) }));
    }
    if (track.open) {
      // Warning stripes where there is nothing to catch you.
      world.add(ribbon(track, [side * (R - 1.1), 0.06], [side * (R - 0.35), 0.06], { color: stripe(2, '#ffc83d', '#2b2440'), skip: (i) => !isOpen(i) }));
    }
  }
  if (track.tunnel) addTunnel(world, track, theme);

  const start = poseAt(track, 0);
  world.add(decal(start, R * 2, 3, 0.07, lambert({ map: canvasTexture(512, 96, (c) => {
    for (let y = 0; y < 3; y++) for (let x = 0; x < 16; x++) {
      c.fillStyle = (x + y) % 2 ? '#f4f2ea' : '#20252e';
      c.fillRect(x * 32, y * 32, 32, 32);
    }
  }) })));

  const padTexture = canvasTexture(256, 320, (c, w, h) => {
    const g = c.createLinearGradient(0, h, 0, 0);
    g.addColorStop(0, '#ff6a10');
    g.addColorStop(1, '#ffc83d');
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(4, 4, w - 8, h - 8, 30);
    c.fill();
    c.strokeStyle = '#fffbe2';
    c.lineWidth = 8;
    c.stroke();
    c.lineWidth = 30;
    c.lineJoin = 'round';
    for (let k = 0; k < 3; k++) {
      c.beginPath();
      c.moveTo(48, 122 + k * 82);
      c.lineTo(128, 58 + k * 82);
      c.lineTo(208, 122 + k * 82);
      c.stroke();
    }
  });
  for (const pad of track.pads) world.add(decal(pad, pad.halfWidth * 2, pad.halfLength * 2, 0.09, basic({ map: padTexture })));

  // Chevrons painted on the way up to each jump.
  const jumpTexture = canvasTexture(512, 256, (c) => {
    c.strokeStyle = 'rgba(255,255,255,.85)';
    c.lineWidth = 26;
    for (const y of [90, 170, 250]) {
      c.beginPath();
      c.moveTo(60, y);
      c.lineTo(256, y - 70);
      c.lineTo(452, y);
      c.stroke();
    }
  });
  for (const hump of track.humps ?? []) {
    world.add(decal(poseAt(track, hump.s * track.length - hump.length * 0.28), R * 1.3, 6, 0.16, lambert({ map: jumpTexture })));
  }
}

function addTunnel(world, track, theme) {
  const inside = (i) => within(track, track.tunnel, i * track.step);
  const skip = (i) => !inside(i);
  const W = track.wallHalf + 0.45;
  const points = [];
  for (let k = 0; k <= 10; k++) {
    const a = (k / 10) * Math.PI;
    points.push([-Math.cos(a) * W, 1 + Math.sin(a) * 8]);
  }
  const ribs = (i) => (i % 14 < 2 ? '#d8dbe2' : '#8b919c');
  for (let k = 0; k < 10; k++) {
    world.add(ribbon(track, points[k], points[k + 1], { color: ribs, skip }));
    // A rocky, snow-capped shell outside.
    const out = ([x, y]) => [x * 1.12, y * 1.16 + 0.3];
    world.add(ribbon(track, out(points[k]), out(points[k + 1]), { color: (i) => (k > 2 && k < 7 ? '#eef4fb' : i % 6 < 3 ? '#7d8794' : '#727c89'), skip }));
  }
  for (const x of [-4.2, 4.2]) {
    world.add(ribbon(track, [x - 0.25, 8.15], [x + 0.25, 8.15], { material: basic({ color: theme.tunnelLight ?? '#ffe9b0', side: THREE.DoubleSide }), skip: (i) => skip(i) || i % 10 > 5 }));
  }
}

// ---------------------------------------------------------------- trackside

function addTrackside(world, track, theme, land) {
  const { wallHalf: W } = track;
  const covered = (d) => within(track, track.tunnel, d);
  const outside = (distance, lateral) => {
    const p = poseAt(track, distance, lateral);
    const edge = poseAt(track, distance, Math.sign(lateral) * W);
    return { x: p.x, z: p.z, y: edge.y - 0.35 - Math.max(0, Math.abs(lateral) - W) * 0.15, turn: p.yaw };
  };
  // A spot is clear when no other piece of road is nearby.
  const clear = (s, room) => {
    const p = project(track, s.x, s.z);
    const c = track.samples[p.index];
    return Math.hypot(s.x - c.x, s.z - c.z) > W + room;
  };

  if (theme.land) {
    // Lamps and flags: regular poles flicking past are what make speed visible.
    const lamps = [];
    const flags = [];
    for (let d = 12; d < track.length - 8; d += 18) {
      if (covered(d) || covered(d + 9)) continue;
      const side = Math.round(d / 18) % 2 ? 1 : -1;
      const lamp = outside(d, side * (W + 1.6));
      lamp.turn += side > 0 ? 0 : Math.PI;
      if (clear(lamp, 1.2)) lamps.push(lamp);
      const flag = outside(d + 9, -side * (W + 1.4));
      if (clear(flag, 1.1)) flags.push(flag);
    }
    scatter(world, merged([
      tint(new THREE.CylinderGeometry(0.1, 0.17, 7.6, 10).translate(0, 3.2, 0), '#59636e', '#7b8794'),
      tint(new THREE.TorusGeometry(1.1, 0.08, 6, 12, Math.PI / 2).rotateZ(Math.PI / 2).translate(1.1, 7, 0), '#7b8794'),
      tint(new THREE.CylinderGeometry(0.3, 0.16, 0.4, 12).translate(1.25, 8.05, 0), '#3c444d'),
    ]), lamps);
    scatter(world, new THREE.SphereGeometry(theme.glow ? 0.4 : 0.24, 12, 8).translate(1.25, 7.86, 0), lamps, {
      material: basic({ color: theme.lamp ?? '#fff3bd' }), shadow: false,
    });
    if (!theme.glow) {
      scatter(world, merged([tint(new THREE.CylinderGeometry(0.05, 0.07, 5.2, 8).translate(0, 2, 0), '#e8e4d8'), tint(new THREE.SphereGeometry(0.11, 10, 8).translate(0, 4.65, 0), '#ffc83d')]), flags);
      const cloth = new THREE.PlaneGeometry(1.5, 0.95, 8, 1).translate(0.78, 4.05, 0);
      for (let i = 0; i < cloth.attributes.position.count; i++) {
        const x = cloth.attributes.position.getX(i);
        cloth.attributes.position.setZ(i, Math.sin(x * 4) * 0.13 * x);
      }
      cloth.computeVertexNormals();
      scatter(world, cloth, flags.map((f) => ({ ...f, turn: 0.6 })), { colors: theme.flags, material: lambert({ side: THREE.DoubleSide }) });
    }
  }

  // Tyre stacks and arrow boards on the outside of the bends.
  const stacks = [];
  const boards = [];
  for (let i = 0; i < track.count; i += 2) {
    const { bend } = track.samples[i];
    const d = i * track.step;
    if (Math.abs(bend) < 1 / 85 || covered(d)) continue;
    const s = outside(d, -Math.sign(bend) * (W + 1.15));
    if (theme.land && clear(s, 0.9)) stacks.push({ ...s, turn: rand() * 6, size: between(0.9, 1.05) });
    if (i % 16 === 0) {
      const b = outside(d, -Math.sign(bend) * (W + (theme.land ? 2.7 : 1)));
      if (clear(b, theme.land ? 2 : 0.4)) boards.push({ ...b, right: bend > 0 });
    }
  }
  const tyre = (y, a, b) => tint(new THREE.TorusGeometry(0.4, 0.2, 8, 16).rotateX(Math.PI / 2).translate(0, y, 0), a, b);
  scatter(world, merged([tyre(0.2, '#1e2025', '#2c2f36'), tyre(0.58, '#b5281f', '#df3b33'), tyre(0.96, '#1e2025', '#2c2f36'), tyre(1.34, '#d8d4c8', '#f4f1e8')]), stacks);
  const arrows = canvasTexture(256, 128, (c, w, h) => {
    c.fillStyle = theme.board[0];
    c.fillRect(0, 0, w, h);
    c.fillStyle = theme.board[1];
    for (const x of [20, 95, 170]) {
      c.beginPath();
      [[0, 14], [30, 14], [66, 64], [30, 114], [0, 114], [36, 64]].forEach(([px, py], k) => c[k ? 'lineTo' : 'moveTo'](x + px, py));
      c.fill();
    }
  });
  for (const right of [true, false]) {
    const list = boards.filter((b) => b.right === right);
    // Boards face drivers arriving, so they look back along the track.
    const face = new THREE.PlaneGeometry(3.4, 1.7).translate(0, 2.7, 0.06).rotateY(Math.PI);
    if (!right) face.attributes.uv.array.forEach((v, k, uv) => k % 2 === 0 && (uv[k] = 1 - v));
    scatter(world, face, list, { material: theme.glow ? basic({ map: arrows }) : lambert({ map: arrows }), shadow: false });
    scatter(world, merged([
      tint(new THREE.BoxGeometry(3.6, 1.9, 0.1).translate(0, 2.7, 0), '#f4f1e8'),
      tint(new THREE.CylinderGeometry(0.08, 0.08, 2.4, 8).translate(-1.3, 0.7, 0), '#7b8794'),
      tint(new THREE.CylinderGeometry(0.08, 0.08, 2.4, 8).translate(1.3, 0.7, 0), '#7b8794'),
    ]), list);
  }

  // Arches over the road.
  theme.arches.forEach(([s, text, back, front]) => {
    if (!covered(s * track.length)) world.add(buildArch(poseAt(track, s * track.length), W, text, back, front));
  });
  if (theme.stands) addGrandstands(world, track, clear, land);
  if (theme.balloons) addBalloons(world, track, theme.balloons);
}

function buildArch(pose, W, text, back, front) {
  const arch = new THREE.Group();
  const metal = lambert({ color: '#e3e0d6' });
  const span = W + 1.3;
  for (const side of [-1, 1]) {
    // A lattice tower: four legs with braces.
    const parts = [];
    for (const [dx, dz] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) parts.push(new THREE.CylinderGeometry(0.09, 0.09, 10, 8).translate(dx, 3, dz));
    for (let y = 0.6; y < 7.6; y += 1.2) {
      for (const dz of [-0.4, 0.4]) parts.push(new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6).rotateZ(0.6).translate(0, y, dz));
      for (const dx of [-0.4, 0.4]) parts.push(new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6).rotateX(0.6).translate(dx, y, 0));
    }
    const tower = new THREE.Mesh(mergeGeometries(parts), metal);
    tower.position.x = side * span;
    tower.castShadow = true;
    arch.add(tower);
  }
  const face = canvasTexture(2048, 192, (c, w, h) => {
    c.fillStyle = back;
    c.fillRect(0, 0, w, h);
    c.fillStyle = front;
    c.font = 'italic 900 148px "Trebuchet MS", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2 + 8, 1180);
    for (const x0 of [0, w - 384]) for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) {
      c.fillStyle = (x + y) % 2 ? '#f4f2ea' : '#20252e';
      c.fillRect(x0 + x * 48, y * 48, 48, 48);
    }
  });
  const plain = lambert({ color: back });
  const sign = lambert({ map: face, emissiveMap: face, emissive: '#666' });
  const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 1.2, 2.2, 0.9), [plain, plain, plain, plain, sign, sign]);
  beam.position.y = 7.9;
  beam.castShadow = true;
  arch.add(beam);
  const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 10, 8), basic({ color: '#fff3bd' }), 30);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 30; i++) lamps.setMatrixAt(i, m.makeTranslation(-span + (i / 29) * span * 2, 6.72, i % 2 ? 0.4 : -0.4));
  arch.add(lamps);
  arch.position.set(pose.x, pose.y, pose.z);
  arch.rotation.y = pose.yaw;
  return arch;
}

const STAND_AT = (track) => [[22, 1], [22, -1], [48, 1], [track.length - 30, -1]];

function addGrandstands(world, track, clear, { heightAt }) {
  const W = track.wallHalf;
  const people = [];
  for (const [distance, side] of STAND_AT(track)) {
    const p = poseAt(track, distance, side * (W + 9));
    if (![-10, 0, 10].every((k) => clear({ x: p.x + p.tx * k, z: p.z + p.tz * k }, 4))) continue;
    const stand = new THREE.Group();
    const parts = [];
    const rows = 6;
    parts.push(tint(new THREE.BoxGeometry(22.6, 3, 10).translate(0, -1, 0.5), '#8d96a0'));
    for (let r = 0; r < rows; r++) parts.push(tint(new THREE.BoxGeometry(22, 0.8, 1.35).translate(0, 0.9 + r * 0.8, -3.4 + r * 1.35), '#a9b2bc', '#dfe4e8'));
    parts.push(tint(new THREE.BoxGeometry(22.6, 6, 0.25).translate(0, 3, 4.9), '#1f4f86', '#2f7fc1'));
    for (const x of [-11, 0, 11]) parts.push(tint(new THREE.CylinderGeometry(0.14, 0.14, 8.6, 8).translate(x, 4.3, 4.6), '#e3e0d6'));
    parts.push(tint(new THREE.BoxGeometry(23.4, 0.25, 10.5).rotateX(0.1).translate(0, 8.7, 0.3), '#e8352e'));
    for (let x = -10; x <= 10; x += 5) parts.push(tint(new THREE.BoxGeometry(1.6, 0.27, 10.52).rotateX(0.1).translate(x, 8.72, 0.3), '#f7f5ee'));
    const mesh = new THREE.Mesh(merged(parts), lambert({ vertexColors: true }));
    mesh.castShadow = mesh.receiveShadow = true;
    stand.add(mesh);
    stand.position.set(p.x, heightAt(p.x, p.z) + 0.4, p.z);
    // The stand's back is +z; turn it so the front faces the road.
    stand.rotation.y = p.yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
    stand.updateMatrixWorld(true);
    world.add(stand);
    for (let r = 0; r < rows; r++) for (let x = -10.2; x <= 10.2; x += 0.85) {
      if (rand() < 0.22) continue;
      const at = new THREE.Vector3(x + between(-0.15, 0.15), 1.3 + r * 0.8, -3.4 + r * 1.35).applyMatrix4(stand.matrixWorld);
      people.push({ x: at.x, y: at.y, z: at.z, turn: stand.rotation.y + Math.PI, size: between(0.9, 1.1) });
    }
  }
  const body = tint(new THREE.CapsuleGeometry(0.2, 0.4, 2, 7).translate(0, 0.4, 0), '#ffffff');
  scatter(world, body, people, { colors: ['#e8352e', '#ffc83d', '#1f62a8', '#f4f1e8', '#1f8a5b', '#ff7ab8', '#7c55c9'], shadow: false });
  scatter(world, tint(new THREE.SphereGeometry(0.17, 7, 5).translate(0, 0.98, 0), '#ffffff'), people, { colors: ['#f2c9a1', '#c98d5e', '#8a5a3b', '#e3b088'], shadow: false });
}

function addBalloons(world, track, colors) {
  const profile = [[0.5, 0], [1.4, 1.5], [3.4, 4.5], [4.3, 7.5], [3.9, 10], [2.3, 11.9], [0.01, 12.6]].map(([x, y]) => new THREE.Vector2(x, y));
  colors.forEach(([a, b], i) => {
    const g = new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(20), 32).toNonIndexed();
    const p = g.attributes.position;
    const c = new Float32Array(p.count * 3);
    for (let t = 0; t < p.count; t += 3) {
      const x = (p.getX(t) + p.getX(t + 1) + p.getX(t + 2)) / 3;
      const z = (p.getZ(t) + p.getZ(t + 1) + p.getZ(t + 2)) / 3;
      const panel = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 16) % 2;
      for (let k = 0; k < 3; k++) new THREE.Color(panel ? a : b).toArray(c, (t + k) * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const balloon = new THREE.Group();
    balloon.add(new THREE.Mesh(g, lambert({ vertexColors: true })));
    balloon.add(new THREE.Mesh(new THREE.RoundedBoxGeometry(1.3, 1, 1.3, 2, 0.15).translate(0, -2, 0), lambert({ color: '#9a6b3f' })));
    const s = track.samples[Math.floor(((i + 0.5) / colors.length) * track.count)];
    const angle = i * 1.9;
    const home = s.y + 34 + i * 9;
    balloon.position.set(s.x + Math.cos(angle) * 95, home, s.z + Math.sin(angle) * 95);
    balloon.scale.setScalar(1.5);
    world.add(balloon);
    let t = i * 2;
    world.userData.animate.push((dt) => {
      t += dt;
      balloon.position.y = home + Math.sin(t * 0.5) * 1.6;
    });
  });
}

// ---------------------------------------------------------------- scenery sets

/** Returns spots(count, near, far, size): clear places between two distances from the road. */
function finder(track, { heightAt, box }, reach = 130) {
  const stands = STAND_AT(track).map(([d, side]) => poseAt(track, d, side * (track.wallHalf + 9)));
  const distanceTo = (x, z) => {
    let best = Infinity;
    for (let i = 0; i < track.count; i += 2) best = Math.min(best, (track.samples[i].x - x) ** 2 + (track.samples[i].z - z) ** 2);
    return Math.sqrt(best);
  };
  return (count, near, far, size, sink = 0.2) => {
    const list = [];
    for (let tries = 0; tries < count * 14 && list.length < count; tries++) {
      const x = between(box.x0 - reach, box.x1 + reach);
      const z = between(box.z0 - reach, box.z1 + reach);
      const d = distanceTo(x, z);
      if (d < near || d > far) continue;
      if (stands.some((k) => Math.hypot(k.x - x, k.z - z) < 17)) continue;
      list.push({ x, z, y: heightAt(x, z) - sink, size: between(...size), tall: between(0.9, 1.2), turn: rand() * 6.3 });
    }
    return list;
  };
}

const rockGeometry = (low, high) => merged([
  tint(blob(1, 2, 0.14, 0.72).translate(0, 0.35, 0), low, high),
  tint(blob(0.5, 1, 0.16, 0.8).translate(1.05, 0.15, 0.35), low, high),
]);

function addMeadow(world, track, theme, land, density) {
  const spots = finder(track, land);
  const W = track.wallHalf;
  const n = (count) => Math.round(count * density);
  scatter(world, pineGeometry(), spots(n(300), W + 5, 150, [0.8, 1.6]), { colors: ['#ffffff', '#e6f5dc', '#cfe8d8'] });
  scatter(world, broadleafGeometry(), spots(n(130), W + 6, 110, [0.8, 1.35]), { colors: ['#ffffff', '#f5ffd0', '#e0f0c8'] });
  scatter(world, broadleafGeometry('#c9722a', '#f3b33f'), spots(n(45), W + 6, 90, [0.75, 1.2]), { colors: ['#ffffff', '#ffdca8'] });
  scatter(world, merged([
    tint(blob(0.9, 1, 0.12, 0.8).translate(0, 0.5, 0), '#2f7d3f', '#6cbb4e'),
    tint(blob(0.65, 1, 0.12, 0.85).translate(0.8, 0.4, 0.2), '#2f7d3f', '#7ac654'),
    tint(blob(0.55, 1, 0.12, 0.85).translate(-0.6, 0.35, 0.4), '#2f7d3f', '#64b04a'),
  ]), spots(n(240), W + 3.2, 60, [0.6, 1.2]));
  scatter(world, rockGeometry('#7c838b', '#b9bfc5'), spots(n(80), W + 4, 90, [0.5, 1.7]));

  const blades = [];
  for (let i = 0; i < 7; i++) {
    const g = new THREE.ConeGeometry(0.07, between(0.5, 0.95), 3, 1, true).translate(0, 0.35, 0).rotateZ(between(-0.5, 0.5)).rotateY(i * 0.9).translate(between(-0.2, 0.2), 0, between(-0.2, 0.2));
    blades.push(tint(g, '#4f9a3c', '#b5e070'));
  }
  scatter(world, merged(blades), spots(n(1300), W + 1.5, 42, [0.6, 1.3], 0.05), { shadow: false });
  const petals = [];
  for (let i = 0; i < 5; i++) petals.push(tint(new THREE.SphereGeometry(0.1, 5, 3).scale(1, 0.45, 1).translate(0.13, 0.5, 0).rotateY((i / 5) * Math.PI * 2), '#ffffff'));
  const flowers = spots(n(380), W + 1.5, 36, [0.8, 1.3], 0.05);
  scatter(world, merged(petals), flowers, { colors: ['#ff7ab8', '#ffffff', '#ffd94a', '#b48cff', '#ff6a4d'], shadow: false });
  scatter(world, merged([
    tint(new THREE.CylinderGeometry(0.02, 0.03, 0.5, 5).translate(0, 0.25, 0), '#4f9a3c'),
    tint(new THREE.SphereGeometry(0.08, 5, 4).translate(0, 0.52, 0), '#ffc83d'),
  ]), flowers, { shadow: false });
}

function addFrost(world, track, land, density) {
  const spots = finder(track, land);
  const W = track.wallHalf;
  const n = (count) => Math.round(count * density);
  scatter(world, pineGeometry('#2a5a56', '#f4f9ff'), spots(n(420), W + 5, 150, [0.8, 1.7]), { colors: ['#ffffff', '#e8f2fb'] });
  scatter(world, rockGeometry('#5f6a78', '#eef4fb'), spots(n(170), W + 4, 110, [0.7, 3]));
  scatter(world, tint(blob(1, 2, 0.1, 0.55).translate(0, 0.2, 0), '#dbe8f5', '#ffffff'), spots(n(200), W + 2.5, 60, [0.7, 2]), { shadow: false });
  // Ice crystals.
  const shards = [[0, 0, 2.6, 0], [0.5, 0.2, 1.7, 0.35], [-0.5, 0.1, 1.5, -0.4], [0.1, -0.5, 1.3, 0.2]].map(([x, z, h, lean]) =>
    tint(new THREE.ConeGeometry(0.34, h, 5).translate(0, h / 2, 0).rotateZ(-lean).translate(x, 0, z), '#4aa8e0', '#e2f8ff'));
  scatter(world, merged(shards), spots(n(70), W + 3, 45, [0.7, 1.6]));
  // Log cabins with lit windows.
  scatter(world, merged([
    tint(new THREE.BoxGeometry(5, 4, 4).translate(0, 1.2, 0), '#6b452b', '#8a5c3a'),
    tint(new THREE.CylinderGeometry(0.01, 3.7, 2.4, 4).rotateY(Math.PI / 4).scale(1.05, 1, 0.85).translate(0, 4.3, 0), '#dfeaf6', '#ffffff'),
    tint(new THREE.BoxGeometry(0.7, 2.2, 0.7).translate(1.4, 4.8, 0.6), '#59616c'),
  ]), spots(n(14), W + 14, 60, [1, 1.4], 0.5).map((s) => ({ ...s, tall: 1 })));
}

function addCanyon(world, track, land, density) {
  const spots = finder(track, land);
  const W = track.wallHalf;
  const n = (count) => Math.round(count * density);
  // Layered mesas and spires.
  const mesa = (radii) => {
    const bands = ['#8f3f22', '#b8552c', '#d9793f', '#c4602f', '#e39a5a', '#b8552c', '#d9793f'];
    const parts = [];
    let y = 0;
    radii.forEach(([r, h], i) => {
      const next = radii[i + 1]?.[0] ?? r * 0.94;
      const g = new THREE.CylinderGeometry((r + next) / 2, r, h, 14, 1);
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const a = Math.atan2(p.getZ(k), p.getX(k));
        const f = 1 + 0.09 * Math.sin(a * 3 + i) + 0.05 * Math.sin(a * 7 + i * 2);
        p.setX(k, p.getX(k) * f);
        p.setZ(k, p.getZ(k) * f);
      }
      g.computeVertexNormals();
      parts.push(tint(g.translate(0, y + h / 2, 0), bands[i % bands.length]));
      y += h;
    });
    return merged(parts);
  };
  scatter(world, mesa([[12, 4], [10.5, 5], [9.6, 4], [9, 5], [8.6, 3], [8.2, 2]]), spots(n(34), W + 26, 150, [0.9, 2.2], 2));
  scatter(world, mesa([[3.4, 3], [2.5, 4], [2, 4], [1.7, 4], [2.1, 2], [1.6, 1.4]]), spots(n(46), W + 10, 110, [0.8, 1.7], 1));
  scatter(world, rockGeometry('#8f3f22', '#e0904f'), spots(n(190), W + 4, 90, [0.5, 2.4]));
  // Cacti.
  const arm = (x, y, up, side) => [
    tint(new THREE.CapsuleGeometry(0.17, 0.6, 3, 8).rotateZ(Math.PI / 2).translate(side * 0.45 + x, y, 0), '#2f7d4a', '#4fa763'),
    tint(new THREE.CapsuleGeometry(0.17, up, 3, 8).translate(side * 0.85 + x, y + up / 2, 0), '#2f7d4a', '#5cb870'),
  ];
  scatter(world, merged([tint(new THREE.CapsuleGeometry(0.3, 2.6, 4, 10).translate(0, 1.5, 0), '#2a6f42', '#5cb870'), ...arm(0, 1.4, 0.9, 1), ...arm(0, 1.9, 0.7, -1)]), spots(n(160), W + 3, 70, [0.8, 1.6]));
  scatter(world, tint(blob(0.6, 1, 0.2, 0.7).translate(0, 0.3, 0), '#8a7a3a', '#c9b45a'), spots(n(260), W + 2, 60, [0.5, 1.3]), { shadow: false });
  // Natural rock arches over the road.
  for (const s of [0.16, 0.5, 0.86]) {
    const pose = poseAt(track, s * track.length);
    const g = new THREE.TorusGeometry(W + 4, 3.2, 10, 26, Math.PI);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const f = 1 + 0.07 * Math.sin(p.getX(k) * 0.9) * Math.cos(p.getY(k) * 1.1 + p.getZ(k));
      p.setXYZ(k, p.getX(k) * f, p.getY(k) * f * 0.95 - 3, p.getZ(k) * f * 1.2);
    }
    g.computeVertexNormals();
    const arch = new THREE.Mesh(tint(g, '#a34a27', '#e39a5a'), lambert({ vertexColors: true }));
    arch.position.set(pose.x, pose.y, pose.z);
    arch.rotation.y = pose.yaw;
    arch.castShadow = true;
    world.add(arch);
  }
}

function addCity(world, track, land, density) {
  const spots = finder(track, land, 150);
  const W = track.wallHalf;
  const windows = (lit) => canvasTexture(128, 256, (c, w, h) => {
    c.fillStyle = '#141226';
    c.fillRect(0, 0, w, h);
    for (let y = 8; y < h - 8; y += 16) for (let x = 8; x < w - 8; x += 16) {
      c.fillStyle = rand() < 0.48 ? lit[Math.floor(rand() * lit.length)] : '#1f1c3a';
      c.fillRect(x, y, 10, 9);
    }
  }, true);
  const styles = [['#ffd98a', '#fff3c9', '#ff9d5c'], ['#58e6ff', '#b4f3ff', '#4f7bff'], ['#ff5fb0', '#ffc0e0', '#b48cff']];
  styles.forEach((lit, k) => {
    const map = windows(lit);
    for (const [bw, bh, count, near] of [[11, 26, 34, 15], [14, 52, 24, 34], [18, 90, 14, 70]]) {
      const g = new THREE.BoxGeometry(bw, bh, bw).translate(0, bh / 2 - 2, 0);
      const uv = g.attributes.uv;
      const n = g.attributes.normal;
      for (let i = 0; i < uv.count; i++) {
        if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, 0.01, 0.01);
        else uv.setXY(i, uv.getX(i) * Math.round(bw / 8), uv.getY(i) * (bh / 22));
      }
      const list = spots(Math.round(count * (0.5 + density / 2)), W + near * 0.55 + bw * 0.75, near + 130, [0.8, 1.2], 1).map((s) => ({ ...s, turn: Math.round(s.turn) * (Math.PI / 2) + k * 0.02 }));
      scatter(world, g, list, { material: basic({ map, color: '#c9c4e6' }), shadow: false });
      scatter(world, new THREE.BoxGeometry(bw + 0.5, 0.5, bw + 0.5).translate(0, bh - 1.8, 0), list, { colors: ['#ff2f92', '#22e6ff', '#9d5cff', '#ffd23d'], material: basic({}), shadow: false });
    }
  });
  // Glowing rings over the road and floating billboards.
  for (let s = 0.12; s < 1; s += 0.11) {
    const pose = poseAt(track, s * track.length);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(W + 0.8, 0.22, 8, 48), basic({ color: ['#ff2f92', '#22e6ff', '#9d5cff'][Math.round(s * 100) % 3] }));
    settle(ring, pose, 0.6);
    world.add(ring);
  }
  ['KARTHERO', 'VOLT COLA', 'NEON GP', 'TURBO FUEL', 'PINE TYRES'].forEach((text, i) => {
    const pose = poseAt(track, (0.08 + i * 0.19) * track.length, (i % 2 ? 1 : -1) * (W + 9));
    const color = ['#ff2f92', '#22e6ff', '#ffd23d', '#9d5cff', '#3dff9e'][i];
    const face = canvasTexture(512, 192, (c, w, h) => {
      c.fillStyle = '#0d0b1f';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = color;
      c.lineWidth = 12;
      c.strokeRect(10, 10, w - 20, h - 20);
      c.fillStyle = color;
      c.font = 'italic 900 84px "Trebuchet MS", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, w / 2, h / 2 + 4, w - 60);
    });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(12, 4.5), basic({ map: face, side: THREE.DoubleSide }));
    board.position.set(pose.x, pose.y + 9, pose.z);
    board.rotation.y = pose.yaw + Math.PI + (i % 2 ? -0.5 : 0.5);
    world.add(board);
  });
}

function addIslands(world, track, density) {
  // Floating islands: grass on top, rock tapering below.
  const profile = [[0.01, -9], [2, -7.5], [4.4, -4.5], [6.6, -1.6], [7.6, -0.2], [7.4, 0.5], [0.01, 0.9]].map(([x, y]) => new THREE.Vector2(x, y));
  const rock = new THREE.LatheGeometry(profile, 18);
  const p = rock.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const f = 1 + 0.12 * Math.sin(a * 3) + 0.08 * Math.sin(a * 5 + 1);
    p.setX(i, p.getX(i) * f);
    p.setZ(i, p.getZ(i) * f);
  }
  rock.computeVertexNormals();
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = new THREE.Color(p.getY(i) > -0.25 ? '#79d06a' : '#8f7a9c').lerp(new THREE.Color('#5a4a78'), Math.max(0, -p.getY(i) / 14));
    c.toArray(colors, i * 3);
  }
  rock.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  rock.deleteAttribute('uv');

  const islands = [];
  for (let tries = 0; tries < 900 && islands.length < 60 * density; tries++) {
    const s = track.samples[Math.floor(rand() * track.count)];
    const a = rand() * 6.28;
    const r = between(26, 110);
    const spot = { x: s.x + Math.cos(a) * r, z: s.z + Math.sin(a) * r, y: s.y + between(-22, 9), size: between(0.7, 2.1), turn: rand() * 6 };
    const near = track.samples[project(track, spot.x, spot.z).index];
    if (Math.hypot(near.x - spot.x, near.z - spot.z) < 13 + 9 * spot.size) continue;
    if (islands.some((o) => Math.hypot(o.x - spot.x, o.z - spot.z) < 9 * (o.size + spot.size))) continue;
    islands.push(spot);
  }
  scatter(world, rock, islands);
  const trees = islands.flatMap((o) => [0, 1, 2].map((k) => {
    const a = o.turn + k * 2.2;
    const r = k === 0 ? 0 : 4.2 * o.size;
    return { x: o.x + Math.cos(a) * r, z: o.z + Math.sin(a) * r, y: o.y + (0.75 - (k ? 0.35 : 0)) * o.size, size: o.size * between(0.6, 1), turn: rand() * 6 };
  }));
  scatter(world, broadleafGeometry('#d25b9b', '#ffc4e4'), trees.filter((_, i) => i % 2), { colors: ['#ffffff', '#ffe0f2'] });
  scatter(world, broadleafGeometry(), trees.filter((_, i) => i % 2 === 0), { colors: ['#ffffff', '#f5ffd0'] });

  // A sea of clouds far below, and slow rings to race through.
  const sea = Array.from({ length: Math.round(150 * density) }, () => ({ x: between(-420, 420), z: between(-480, 380), y: between(-38, -22), size: between(3, 8), tall: 0.55, turn: rand() * 6 }));
  scatter(world, cloudGeometry(), sea, { shadow: false, material: lambert({ vertexColors: true, emissive: '#8d88b8' }) });
  for (let s = 0.08; s < 1; s += 0.09) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(track.wallHalf + 2, 0.3, 10, 48), lambert({ color: '#ffd76a', emissive: '#b8860b' }));
    settle(ring, poseAt(track, s * track.length), 0.8);
    world.add(ring);
  }
}

function pineGeometry(low = '#1c5c3a', high = '#4fb069') {
  const parts = [tint(new THREE.CylinderGeometry(0.22, 0.42, 2.4, 9).translate(0, 1.2, 0), '#5e3b25', '#8a5a3b')];
  [[2.5, 2.9, 2.9], [2.1, 2.6, 4.4], [1.65, 2.3, 5.8], [1.15, 2.1, 7.1]].forEach(([r, h, y], tier) => {
    const g = new THREE.ConeGeometry(r, h, 22, 3, true);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const down = (h / 2 - p.getY(i)) / h; // 0 at the tip, 1 at the hem
      const angle = Math.atan2(p.getZ(i), p.getX(i));
      const wave = 1 + down * 0.13 * Math.cos(angle * 11 + tier);
      p.setX(i, p.getX(i) * wave);
      p.setZ(i, p.getZ(i) * wave);
      p.setY(i, p.getY(i) - down * down * 0.28 * (1 + Math.cos(angle * 11 + tier)));
    }
    g.computeVertexNormals();
    parts.push(tint(g.translate(0, y, 0), low, high));
    parts.push(tint(new THREE.CircleGeometry(r * 0.95, 14).rotateX(Math.PI / 2).translate(0, y - h / 2 + 0.05, 0), '#153f2a'));
  });
  return merged(parts);
}

function broadleafGeometry(low = '#2d7a35', high = '#86c94f') {
  const branch = (x, z, lean) => tint(new THREE.CylinderGeometry(0.09, 0.17, 1.9, 7).translate(0, 0.9, 0).rotateZ(lean).translate(x, 2.2, z), '#75492c', '#8f6142');
  const parts = [
    tint(new THREE.CylinderGeometry(0.28, 0.5, 3, 10).translate(0, 1.5, 0), '#5f3c25', '#8f6142'),
    branch(0, 0.05, 0.75),
    branch(0, -0.05, -0.75),
  ];
  for (const [r, x, y, z] of [[1.75, 0, 4.6, 0], [1.25, 1.5, 3.9, 0.3], [1.25, -1.45, 4, -0.25], [1.15, 0.25, 4.1, 1.35], [1.15, -0.2, 4.1, -1.4], [1.2, 0.3, 5.8, 0.1]]) {
    parts.push(tint(blob(r, r > 1.5 ? 2 : 1, 0.09).translate(x, y, z), low, high));
  }
  return merged(parts);
}

// ---------------------------------------------------------------- sky

function cloudGeometry() {
  const puff = merged([[4, 0, 0, 0], [3, 3.6, -0.4, 0.5], [3.1, -3.7, -0.3, -0.4], [2.2, 6.3, -0.9, 0], [2.1, -6.3, -0.9, 0.3], [2.6, 1, 1.5, -1.2]]
    .map(([r, x, y, z]) => tint(new THREE.IcosahedronGeometry(r, 2).scale(1, 0.72, 1).translate(x, y, z), '#cfdfec', '#ffffff')));
  puff.computeVertexNormals();
  return puff;
}

function addSky(world, theme) {
  const { horizon, zenith, sun, sunColor, stars = 0 } = theme.sky;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        horizon: { value: new THREE.Color(horizon) }, zenith: { value: new THREE.Color(zenith) },
        sun: { value: new THREE.Vector3(...sun).normalize() }, sunColor: { value: new THREE.Color(sunColor) }, stars: { value: stars },
      },
      vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `varying vec3 d; uniform vec3 horizon, zenith, sun, sunColor; uniform float stars;
        float hash(vec3 p){ return fract(sin(dot(p, vec3(12.99,78.23,37.72))) * 43758.5453); }
        void main(){
          vec3 n = normalize(d);
          float h = clamp(n.y, 0., 1.);
          vec3 c = mix(horizon, zenith, pow(h, .55));
          float s = max(dot(n, sun), 0.);
          c += sunColor * (pow(s, 600.) * 1.5 + pow(s, 14.) * .22);
          if (stars > 0.) {
            vec3 cell = floor(n * 190.);
            float r = hash(cell);
            c += stars * step(.9965, r) * smoothstep(.02, .3, n.y) * (.4 + .6 * hash(cell + 3.));
          }
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.name = 'sky';
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  world.add(dome);

  if (!theme.clouds) return;
  const clouds = Array.from({ length: 26 }, (_, i) => {
    const a = (i / 26) * Math.PI * 2 + between(-0.1, 0.1);
    const r = between(210, 420);
    return { x: -90 + Math.cos(a) * r, z: -30 + Math.sin(a) * r, y: between(85, 140), size: between(2.2, 4.6), tall: 0.8, turn: rand() * 6 };
  });
  scatter(world, cloudGeometry(), clouds, { shadow: false, material: lambert({ vertexColors: true, fog: false, emissive: theme.clouds }) });
}

function addSnow(world, count) {
  const size = 46;
  const positions = new Float32Array(count * 3).map(() => (Math.random() - 0.5) * size);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const flake = canvasTexture(32, 32, (c) => {
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(16, 16, 14, 0, 7);
    c.fill();
  });
  const snow = new THREE.Points(g, new THREE.PointsMaterial({ color: '#fff', size: 0.15, map: flake, transparent: true, opacity: 0.9, depthWrite: false }));
  snow.frustumCulled = false;
  world.add(snow);
  const wrap = (v, centre) => centre + ((((v - centre) % size) + size * 1.5) % size) - size / 2;
  // Flakes live in world space and wrap around the camera, so they stream past at speed.
  world.userData.animate.push((dt, camera) => {
    const c = camera.position;
    for (let i = 0; i < count; i++) {
      positions[i * 3] = wrap(positions[i * 3] + dt * 1.2, c.x);
      positions[i * 3 + 1] = wrap(positions[i * 3 + 1] - dt * (2 + (i % 5) * 0.5), c.y);
      positions[i * 3 + 2] = wrap(positions[i * 3 + 2] + dt * 0.6, c.z);
    }
    g.attributes.position.needsUpdate = true;
  });
}
