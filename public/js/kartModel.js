// Four original karts with a driver, built from rounded parts. They face +z; left is +x.
// Wheels are named wheel-back-left, wheel-front-right and so on.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** type: a key of KARTS in shared/karts.js. */
export function buildKartModel({ type = 'comet', paint = '#e8352e', trim = '#ffc83d', suit = '#2456c9', number = '7' } = {}) {
  const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const mat = {
    paint: std(paint, 0.25, 0.15),
    trim: std(trim, 0.3, 0.1),
    white: std('#f7f5ee', 0.35),
    black: std('#1d2026', 0.6),
    rubber: std('#22242a', 0.9),
    metal: std('#c9d0d8', 0.22, 0.95),
    dark: std('#555c66', 0.4, 0.8),
    suit: std(suit, 0.8),
    visor: std('#101a2c', 0.06, 0.6),
    lamp: std('#fff6cf', 0.2),
  };
  const plate = new THREE.MeshStandardMaterial({ map: numberTexture(number, paint), roughness: 0.4 });
  const kart = new THREE.Group();
  const add = (parent, geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
    return mesh;
  };
  const box = (w, h, d, r = 0.06) => new THREE.RoundedBoxGeometry(w, h, d, Math.max(w, h, d) > 0.4 && r > 0.04 ? 2 : 1, r);
  const tube = (points, radius, closed = false) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), Math.max(8, points.length * 3), radius, 7, closed);
  const cyl = (r, h, n = 16) => new THREE.CylinderGeometry(r, r, h, n);
  /** A flat outline (points as [x, z]) with rounded edges, lying level at height y. */
  const slab = (outline, depth, material, y, bevel = 0.06, tilt = 0) => {
    const shape = new THREE.Shape();
    outline.forEach(([x, z], i) => shape[i ? 'lineTo' : 'moveTo'](x, z));
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4 });
    return add(kart, g, material, 0, y, 0, Math.PI / 2 + tilt);
  };
  const roundel = (r, x, y, z, rx, ry = 0) => add(kart, new THREE.CircleGeometry(r, 24), plate, x, y, z, rx, ry);

  const k = { kart, add, box, tube, cyl, slab, roundel, mat };
  const spec = DESIGNS[type](k);

  const steering = new THREE.Group();
  steering.name = 'steering';
  steering.position.set(...spec.steering);
  steering.rotation.x = -0.9;
  add(steering, new THREE.TorusGeometry(0.16, 0.03, 8, 22), mat.black);
  add(steering, box(0.3, 0.04, 0.03, 0.012), mat.metal);
  add(steering, cyl(0.05, 0.05, 12), mat.trim, 0, 0, 0, Math.PI / 2);
  kart.add(steering);

  const driver = buildDriver(k);
  driver.position.set(...spec.driver);
  kart.add(driver);

  for (const [name, x, z, r, w] of [['back-left', 1, 0, 2], ['back-right', -1, 0, 2], ['front-left', 1, 1, 0], ['front-right', -1, 1, 0]].map(([n, side, front]) => {
    const [px, pz, pr, pw] = front ? spec.front : spec.back;
    return [n, side * px, pz, pr, pw];
  })) {
    const wheel = buildWheel(r, w, Math.sign(x), add, mat, spec.knobbly);
    wheel.name = `wheel-${name}`;
    wheel.position.set(x, r, z);
    kart.add(wheel);
  }

  bake(kart);
  kart.scale.setScalar(spec.scale);
  const model = new THREE.Group();
  model.add(kart);
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.receiveShadow = true;
    o.castShadow = o.material !== FINISHES.metal && !o.material.map; // small shiny parts don't matter
  });
  model.userData = {
    exhausts: spec.exhausts.map((p) => p.map((v) => v * spec.scale)),
    wheelRadius: spec.back[2] * spec.scale,
    flagAt: spec.flag.map((v) => v * spec.scale),
  };
  return model;
}

const DESIGNS = {
  /** The all-rounder: a classic racing kart. */
  comet(k) {
    const { kart, add, box, tube, cyl, slab, roundel, mat } = k;
    add(kart, box(0.92, 0.09, 1.95, 0.04), mat.black, 0, 0.2, 0.02);
    slab([[-0.44, 0.45], [-0.38, 0.95], [-0.22, 1.3], [0, 1.36], [0.22, 1.3], [0.38, 0.95], [0.44, 0.45]], 0.1, mat.paint, 0.43, 0.08, 0.02);
    add(kart, box(0.2, 0.04, 0.82, 0.02), mat.white, 0, 0.515, 0.86, 0.02);
    add(kart, box(0.62, 0.24, 0.1, 0.05), mat.paint, 0, 0.56, 0.5, -0.5);
    sidePods(k, 0.56, 0.98, 0.27);
    axles(k, 0.76, -0.72);
    bumpers(k, 1.45, -1.22);
    seat(k, -0.2);
    engine(k, -0.82, 5);
    for (const s of [-1, 1]) {
      add(kart, tube([V(s * 0.24, 0.5, -0.7), V(s * 0.4, 0.48, -0.85), V(s * 0.36, 0.5, -1.1), V(s * 0.36, 0.56, -1.34)], 0.065), mat.metal);
    }
    wing(k, 1.26, 1.09, -1.08, 0.4);
    roundel(0.17, 0, 0.55, 0.98, -Math.PI / 2 + 0.02);
    roundel(0.15, 0, 0.3, -1.285, 0, Math.PI);
    return {
      scale: 1.18, flag: [0.5, 0.34, -1.1], steering: [0, 0.72, 0.27], driver: [0, 0.4, -0.22],
      back: [0.66, -0.72, 0.33, 0.36], front: [0.66, 0.76, 0.28, 0.28],
      exhausts: [[0.36, 0.57, -1.37], [-0.36, 0.57, -1.37]],
    };
  },

  /** Light and lively: a bare tube frame, skinny wheels, fenders and tall pipes. */
  zipper(k) {
    const { kart, add, box, tube, cyl, slab, roundel, mat } = k;
    add(kart, box(0.6, 0.07, 1.6, 0.03), mat.black, 0, 0.2, 0.02);
    for (const s of [-1, 1]) {
      add(kart, tube([V(s * 0.2, 0.28, 1.15), V(s * 0.42, 0.24, 0.6), V(s * 0.44, 0.24, -0.3), V(s * 0.34, 0.5, -0.75), V(s * 0.2, 0.62, -0.9)], 0.045), mat.trim);
      add(kart, tube([V(s * 0.42, 0.24, 0.5), V(s * 0.5, 0.45, 0.1), V(s * 0.44, 0.4, -0.4)], 0.035), mat.trim);
      // Fenders over the wheels.
      for (const [z, r] of [[0.72, 0.34], [-0.66, 0.4]]) {
        const arc = [];
        for (let i = 0; i <= 8; i++) arc.push([Math.cos(0.35 + (i / 8) * 2.4) * r, Math.sin(0.35 + (i / 8) * 2.4) * r]);
        const shape = new THREE.Shape();
        arc.forEach(([x, y], i) => shape[i ? 'lineTo' : 'moveTo'](x, y));
        [...arc].reverse().forEach(([x, y]) => shape.lineTo(x * 1.13, y * 1.13));
        add(kart, new THREE.ExtrudeGeometry(shape, { depth: 0.24, bevelEnabled: false }).translate(0, 0, -0.12), mat.paint, s * 0.6, z > 0 ? 0.26 : 0.3, z, 0, Math.PI / 2);
      }
      // Tall chromed pipes.
      add(kart, tube([V(s * 0.16, 0.5, -0.7), V(s * 0.34, 0.6, -0.95), V(s * 0.36, 0.9, -1.12), V(s * 0.38, 1.25, -1.28)], 0.06), mat.metal);
      add(kart, new THREE.ConeGeometry(0.11, 0.2, 12, 1, true).rotateX(Math.PI), mat.metal, s * 0.385, 1.32, -1.31, 0.4);
    }
    slab([[-0.2, 0.5], [-0.14, 1.05], [0, 1.24], [0.14, 1.05], [0.2, 0.5]], 0.14, mat.paint, 0.48, 0.07, 0.06);
    add(kart, box(0.46, 0.34, 0.06, 0.03), mat.paint, 0, 0.66, 0.56, -0.5);
    add(kart, box(0.38, 0.22, 0.03, 0.01), mat.visor, 0, 0.86, 0.5, -0.6);
    axles(k, 0.72, -0.66);
    add(kart, tube([V(-0.36, 0.24, 1.12), V(0, 0.25, 1.36), V(0.36, 0.24, 1.12)], 0.045), mat.metal);
    seat(k, -0.18);
    engine(k, -0.74, 3, 0.4);
    add(kart, box(0.7, 0.04, 0.2, 0.02), mat.trim, 0, 0.86, -1.02, 0.35);
    roundel(0.14, 0, 0.67, 0.605, -0.5);
    roundel(0.13, 0, 0.42, -1.02, 0, Math.PI);
    return {
      scale: 1.12, flag: [0.24, 0.5, -0.94], steering: [0, 0.74, 0.3], driver: [0, 0.4, -0.2],
      back: [0.6, -0.66, 0.31, 0.22], front: [0.6, 0.72, 0.27, 0.18],
      exhausts: [[0.38, 1.36, -1.34], [-0.38, 1.36, -1.34]],
    };
  },

  /** Built for top speed: long, low, winged, with a fin. */
  javelin(k) {
    const { kart, add, box, tube, cyl, slab, roundel, mat } = k;
    add(kart, box(0.8, 0.07, 2.3, 0.03), mat.black, 0, 0.16, 0);
    slab([[-0.42, -0.9], [-0.46, 0.1], [-0.3, 0.6], [-0.13, 1.55], [0, 1.7], [0.13, 1.55], [0.3, 0.6], [0.46, 0.1], [0.42, -0.9]], 0.16, mat.paint, 0.42, 0.09);
    add(kart, box(0.12, 0.03, 1.5, 0.012), mat.trim, 0, 0.515, 0.8);
    // Front wing.
    add(kart, box(1.5, 0.04, 0.34, 0.018), mat.paint, 0, 0.18, 1.62, 0.1);
    add(kart, box(1.5, 0.035, 0.12, 0.015), mat.trim, 0, 0.24, 1.46, 0.3);
    for (const s of [-1, 1]) {
      add(kart, box(0.04, 0.2, 0.42, 0.018), mat.trim, s * 0.75, 0.25, 1.6);
      // Side intakes.
      add(kart, box(0.34, 0.36, 1.2, 0.12), mat.paint, s * 0.52, 0.4, -0.35, 0, s * 0.07, 0);
      add(kart, box(0.24, 0.24, 0.06, 0.02), mat.black, s * 0.54, 0.41, 0.25);
      add(kart, box(0.04, 0.06, 1, 0.015), mat.trim, s * 0.7, 0.5, -0.36, 0, s * 0.07, 0);
      add(kart, tube([V(s * 0.24, 0.45, -0.9), V(s * 0.26, 0.42, -1.2), V(s * 0.26, 0.42, -1.5)], 0.08), mat.metal);
    }
    axles(k, 0.95, -0.92);
    // Engine cover rising to a fin.
    add(kart, box(0.56, 0.4, 0.9, 0.16), mat.paint, 0, 0.6, -0.85);
    add(kart, box(0.36, 0.3, 0.42, 0.12), mat.paint, 0, 0.86, -0.62);
    add(kart, box(0.22, 0.16, 0.05, 0.02), mat.black, 0, 0.93, -0.41);
    const fin = new THREE.Shape();
    [[0, 0], [0.9, 0], [0.85, 0.42], [0.55, 0.4]].forEach(([x, y], i) => fin[i ? 'lineTo' : 'moveTo'](x, y));
    add(kart, new THREE.ExtrudeGeometry(fin, { depth: 0.04, bevelEnabled: false }), mat.trim, -0.02, 0.85, -0.5, 0, Math.PI / 2);
    wing(k, 1.4, 1.02, -1.36, 0.36);
    add(kart, box(1.3, 0.04, 0.22, 0.018), mat.paint, 0, 0.66, -1.4, 0.2);
    seat(k, -0.02, 0.9);
    roundel(0.15, 0, 0.535, 0.62, -Math.PI / 2);
    roundel(0.14, 0, 0.38, -1.335, 0, Math.PI);
    return {
      scale: 1.1, flag: [0.36, 0.42, -1.3], steering: [0, 0.66, 0.46], driver: [0, 0.32, -0.02],
      back: [0.74, -0.92, 0.36, 0.42], front: [0.7, 0.95, 0.31, 0.3],
      exhausts: [[0.26, 0.42, -1.52], [-0.26, 0.42, -1.52]],
    };
  },

  /** The heavyweight: big wheels, roll cage, bull bar and roof lights. */
  rhino(k) {
    const { kart, add, box, tube, cyl, roundel, mat } = k;
    add(kart, box(0.98, 0.16, 2.1, 0.06), mat.black, 0, 0.42, 0);
    add(kart, box(0.94, 0.34, 0.86, 0.12), mat.paint, 0, 0.66, 0.78, 0.06);
    add(kart, box(0.5, 0.1, 0.5, 0.04), mat.trim, 0, 0.86, 0.8, 0.06);
    for (let i = 0; i < 4; i++) add(kart, box(0.1, 0.22, 0.04, 0.015), mat.metal, -0.27 + i * 0.18, 0.64, 1.23);
    for (const s of [-1, 1]) {
      add(kart, box(0.14, 0.38, 1.1, 0.05), mat.paint, s * 0.48, 0.64, -0.2);
      add(kart, box(0.06, 0.1, 1, 0.02), mat.trim, s * 0.56, 0.68, -0.2);
      add(kart, new THREE.SphereGeometry(0.1, 14, 10), mat.lamp, s * 0.37, 0.7, 1.22);
      add(kart, box(0.3, 0.08, 0.7, 0.03), mat.black, s * 0.66, 0.86, 0.82);
      add(kart, box(0.34, 0.08, 0.8, 0.03), mat.black, s * 0.66, 0.96, -0.72);
      // Roll cage.
      add(kart, tube([V(s * 0.46, 0.62, 0.42), V(s * 0.44, 1.2, 0.2), V(s * 0.42, 1.72, -0.12), V(s * 0.42, 1.74, -0.55), V(s * 0.46, 1.2, -0.82), V(s * 0.46, 0.6, -0.98)], 0.05), mat.metal);
      add(kart, tube([V(s * 0.42, 1.74, -0.5), V(s * 0.46, 1.15, -0.3), V(s * 0.48, 0.66, -0.1)], 0.035), mat.metal);
      // Side-exit exhaust stacks.
      add(kart, cyl(0.08, 0.9, 12), mat.metal, s * 0.4, 1.05, -1.02);
    }
    for (const [y, z] of [[1.72, -0.12], [1.74, -0.55]]) add(kart, cyl(0.05, 0.86, 8), mat.metal, 0, y, z, 0, 0, Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      add(kart, cyl(0.11, 0.1, 14), mat.black, -0.33 + i * 0.22, 1.86, -0.1, Math.PI / 2);
      add(kart, cyl(0.09, 0.02, 14), mat.lamp, -0.33 + i * 0.22, 1.86, -0.04, Math.PI / 2);
    }
    // Bull bar.
    add(kart, tube([V(-0.42, 0.4, 1.28), V(-0.42, 0.85, 1.38), V(0.42, 0.85, 1.38), V(0.42, 0.4, 1.28)], 0.055), mat.metal);
    add(kart, cyl(0.05, 0.95, 10), mat.metal, 0, 0.55, 1.36, 0, 0, Math.PI / 2);
    add(kart, box(1.05, 0.16, 0.14, 0.05), mat.black, 0, 0.4, 1.28);
    axles(k, 0.82, -0.74, 0.44);
    seat(k, -0.18, 1, 0.22);
    engine(k, -0.86, 4, 0.5, 0.2);
    // Spare wheel.
    add(kart, new THREE.TorusGeometry(0.28, 0.13, 10, 20), mat.rubber, 0, 0.78, -1.26);
    add(kart, cyl(0.2, 0.12, 16), mat.trim, 0, 0.78, -1.28, Math.PI / 2);
    roundel(0.16, 0, 0.92, 0.82, -Math.PI / 2 + 0.06);
    roundel(0.15, 0, 0.78, -1.345, 0, Math.PI);
    return {
      scale: 1.08, flag: [0.52, 0.5, -1.02], steering: [0, 0.95, 0.28], driver: [0, 0.62, -0.2],
      back: [0.74, -0.74, 0.46, 0.44], front: [0.74, 0.82, 0.42, 0.38], knobbly: true,
      exhausts: [[0.4, 1.5, -1.06], [-0.4, 1.5, -1.06]],
    };
  },
};

function sidePods({ kart, add, box, tube, mat }, x, length, height) {
  for (const s of [-1, 1]) {
    add(kart, box(0.3, height, length, 0.12), mat.paint, s * x, 0.31, -0.02, 0, s * -0.06, 0);
    add(kart, box(0.05, 0.1, length * 0.82, 0.02), mat.trim, s * (x + 0.15), 0.33, -0.02, 0, s * -0.06, 0);
    add(kart, tube([V(s * 0.46, 0.18, 0.55), V(s * 0.78, 0.2, 0.42), V(s * 0.8, 0.2, -0.4), V(s * 0.46, 0.18, -0.6)], 0.035), mat.metal);
  }
}

function axles({ kart, add, cyl, mat }, front, back, y = 0.3) {
  add(kart, cyl(0.04, 1.2, 8), mat.dark, 0, y - 0.02, front, 0, 0, Math.PI / 2);
  add(kart, cyl(0.045, 1.3, 8), mat.metal, 0, y + 0.02, back, 0, 0, Math.PI / 2);
}

function bumpers({ kart, add, tube, mat }, front, back) {
  add(kart, tube([V(-0.6, 0.2, front - 0.37), V(-0.42, 0.22, front - 0.09), V(0, 0.23, front), V(0.42, 0.22, front - 0.09), V(0.6, 0.2, front - 0.37)], 0.06), mat.black);
  add(kart, tube([V(-0.58, 0.28, back + 0.2), V(-0.5, 0.3, back + 0.04), V(0, 0.3, back), V(0.5, 0.3, back + 0.04), V(0.58, 0.28, back + 0.2)], 0.055), mat.black);
}

function seat({ kart, add, box, mat }, z, size = 1, lift = 0) {
  add(kart, box(0.56 * size, 0.12, 0.5, 0.05), mat.black, 0, 0.34 + lift, z);
  add(kart, box(0.58 * size, 0.62, 0.13, 0.06), mat.black, 0, 0.62 + lift, z - 0.26, -0.24);
  for (const s of [-1, 1]) add(kart, box(0.1, 0.34, 0.4, 0.05), mat.trim, s * 0.31 * size, 0.46 + lift, z - 0.06, -0.1);
}

function engine({ kart, add, box, cyl, mat }, z, fins, width = 0.56, lift = 0) {
  add(kart, box(width, 0.3, 0.42, 0.06), mat.dark, 0, 0.42 + lift, z);
  for (let i = 0; i < fins; i++) add(kart, box(width * 0.9, 0.025, 0.36, 0.01), mat.metal, 0, 0.58 + lift + i * 0.045, z);
  const top = 0.58 + lift + fins * 0.045;
  add(kart, cyl(0.13, 0.12, 18), mat.trim, 0, top + 0.03, z);
  add(kart, new THREE.TorusGeometry(0.13, 0.025, 6, 18), mat.metal, 0, top + 0.09, z, Math.PI / 2);
}

function wing({ kart, add, box, mat }, span, y, z, depth) {
  for (const s of [-1, 1]) {
    add(kart, box(0.05, 0.62, 0.1, 0.02), mat.black, s * span * 0.26, y - 0.33, z + 0.08, -0.15);
    add(kart, box(0.04, 0.26, depth + 0.06, 0.02), mat.trim, s * (span / 2 + 0.01), y + 0.01, z);
  }
  add(kart, box(span, 0.05, depth, 0.024), mat.paint, 0, y, z, 0.22);
  add(kart, box(span, 0.035, 0.06, 0.015), mat.white, 0, y + 0.06, z - depth / 2 + 0.01, 0.22);
}

/**
 * Merges the meshes directly inside a group (and each sub-group) into one per finish,
 * keeping their colours per vertex, so six karts stay cheap to draw.
 */
function bake(group) {
  const finishes = new Map();
  for (const child of [...group.children]) {
    if (child.isGroup) {
      bake(child);
      continue;
    }
    const { material } = child;
    if (material.map) continue;
    const finish = material.roughness > 0.55 ? 'matte' : material.metalness > 0.5 ? 'metal' : 'gloss';
    if (!finishes.has(finish)) finishes.set(finish, []);
    const list = finishes.get(finish);
    child.updateMatrix();
    const add = (matrix) => {
      const g = (child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone()).applyMatrix4(matrix);
      const colors = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) material.color.toArray(colors, i);
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      g.deleteAttribute('uv');
      list.push(g);
    };
    if (child.isInstancedMesh) {
      const m = new THREE.Matrix4();
      for (let i = 0; i < child.count; i++) {
        child.getMatrixAt(i, m);
        add(m.clone().premultiply(child.matrix));
      }
    } else add(child.matrix);
    group.remove(child);
  }
  for (const [finish, list] of finishes) group.add(new THREE.Mesh(THREE.mergeGeometries(list), FINISHES[finish]));
}

const FINISHES = {
  matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }),
  gloss: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.12, side: THREE.DoubleSide }),
  metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.9, side: THREE.DoubleSide }),
};

function buildDriver({ add, box, tube, mat }) {
  const driver = new THREE.Group();
  driver.name = 'driver';
  add(driver, new THREE.CapsuleGeometry(0.21, 0.26, 6, 14), mat.suit, 0, 0.3, 0, -0.1).scale.set(1.05, 1, 0.8);
  add(driver, box(0.1, 0.4, 0.02, 0.01), mat.white, 0, 0.3, 0.165, -0.1);
  add(driver, new THREE.TorusGeometry(0.11, 0.035, 8, 16), mat.white, 0, 0.6, 0.0, Math.PI / 2);
  for (const s of [-1, 1]) {
    add(driver, tube([V(s * 0.2, 0.47, 0), V(s * 0.33, 0.32, 0.2), V(s * 0.16, 0.34, 0.46)], 0.07), mat.suit);
    add(driver, new THREE.SphereGeometry(0.085, 12, 10), mat.white, s * 0.155, 0.34, 0.47);
    add(driver, tube([V(s * 0.12, 0.05, 0.05), V(s * 0.18, 0.22, 0.42), V(s * 0.17, 0.05, 0.78)], 0.085), mat.suit);
    add(driver, box(0.13, 0.12, 0.24, 0.05), mat.black, s * 0.17, 0.03, 0.82);
  }
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.8, 0.02);
  add(head, new THREE.SphereGeometry(0.27, 22, 16), mat.paint).scale.set(0.95, 1, 1.05);
  // Visor, a stripe over the top, and a chin guard.
  add(head, new THREE.SphereGeometry(0.276, 24, 10, Math.PI * 0.16, Math.PI * 0.68, Math.PI * 0.36, Math.PI * 0.2), mat.visor).scale.set(0.97, 1, 1.07);
  const stripe = add(head, new THREE.TorusGeometry(0.268, 0.03, 6, 24, Math.PI * 0.6), mat.trim, 0, 0, 0, 0, Math.PI / 2, 0);
  stripe.rotateZ(0.42);
  add(head, box(0.24, 0.07, 0.1, 0.03), mat.black, 0, -0.14, 0.215);
  driver.add(head);
  return driver;
}

function buildWheel(r, w, side, add, mat, knobbly = false) {
  const wheel = new THREE.Group();
  const h = w / 2;
  const profile = [
    [0.58 * r, -h * 0.86], [0.8 * r, -h], [0.95 * r, -h * 0.9], [r, -h * 0.62],
    [r, h * 0.62], [0.95 * r, h * 0.9], [0.8 * r, h], [0.58 * r, h * 0.86],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  add(wheel, new THREE.LatheGeometry(profile, 22), mat.rubber, 0, 0, 0, 0, 0, Math.PI / 2);
  // Tread blocks.
  const blocks = knobbly ? 22 : 32;
  const tread = new THREE.InstancedMesh(new THREE.BoxGeometry(w * 0.34, knobbly ? 0.1 : 0.035, r * (knobbly ? 0.24 : 0.2)), mat.rubber, blocks);
  const o = new THREE.Object3D();
  for (let i = 0; i < blocks; i++) {
    const a = (i / blocks) * Math.PI * 2;
    o.position.set((i % 2 ? 1 : -1) * w * 0.17, Math.cos(a) * r, Math.sin(a) * r);
    o.rotation.set(a, 0, 0);
    o.updateMatrix();
    tread.setMatrixAt(i, o.matrix);
  }
  wheel.add(tread);
  // Rim, spokes and nut, on the outer face.
  add(wheel, new THREE.CylinderGeometry(0.6 * r, 0.6 * r, w * 0.8, 20, 1, true), mat.metal, 0, 0, 0, 0, 0, Math.PI / 2);
  add(wheel, new THREE.CylinderGeometry(0.58 * r, 0.58 * r, 0.02, 20), mat.black, side * h * 0.3, 0, 0, 0, 0, Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    add(wheel, new THREE.BoxGeometry(0.04, r * 0.56, r * 0.16), mat.trim, side * h * 0.5, Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3, a);
  }
  add(wheel, new THREE.CylinderGeometry(0.13 * r, 0.16 * r, 0.1, 6), mat.metal, side * h * 0.6, 0, 0, 0, 0, -side * Math.PI / 2);
  return wheel;
}

function numberTexture(number, ring) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, 128, 128);
  c.strokeStyle = ring;
  c.lineWidth = 10;
  c.beginPath();
  c.arc(64, 64, 57, 0, 7);
  c.stroke();
  c.fillStyle = '#16324a';
  c.font = 'italic 900 84px "Trebuchet MS", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(number, 60, 69, 96);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
