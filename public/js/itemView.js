// Draws supply pods, rockets, mines, oil, shields, shock pulses and explosions.
import * as THREE from 'three';

const std = (color, roughness = 0.4, metalness = 0, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const glow = (color, opacity, extra = {}) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, ...extra });

function boltShape() {
  const s = new THREE.Shape();
  [[0.1, 0.62], [-0.32, -0.08], [-0.04, -0.08], [-0.14, -0.62], [0.32, 0.12], [0.04, 0.12]].forEach(([x, y], i) => s[i ? 'lineTo' : 'moveTo'](x, y));
  return s;
}

let shared = null; // geometry and materials, built once

export function createItemView(scene, race) {
  // Supply pods: a solid six-sided capsule with gold caps and a glowing bolt
  // emblem that pokes through both flat faces (front and back).
  const count = Math.max(1, race.boxes.length);
  shared ??= { parts: [
    [new THREE.ExtrudeGeometry(boltShape(), { depth: 1.5, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 }).translate(0, 0, -0.75), std('#ffb300', 0.3, 0.2, { emissive: '#ff8a00', emissiveIntensity: 0.9 })],
    // Rotated 30° so a flat face (apothem ~0.74) points along ±z, where the bolt emerges.
    [new THREE.CylinderGeometry(0.85, 0.85, 1.5, 6, 1, true).rotateY(Math.PI / 6), std('#1fb8ff', 0.35, 0.15, { emissive: '#0a5a8a', emissiveIntensity: 0.6 })],
    [new THREE.CylinderGeometry(0.62, 0.92, 0.26, 6).rotateY(Math.PI / 6).translate(0, 0.86, 0), std('#ffc83d', 0.3, 0.5)],
    [new THREE.CylinderGeometry(0.92, 0.62, 0.26, 6).rotateY(Math.PI / 6).translate(0, -0.86, 0), std('#ffc83d', 0.3, 0.5)],
  ], builders: { rocket: buildRocket(), mine: buildMine(), oil: buildOil() }, sphere: new THREE.SphereGeometry(1, 24, 16), ring: new THREE.TorusGeometry(1, 0.05, 8, 64).rotateX(Math.PI / 2), mesh: new THREE.IcosahedronGeometry(1.01, 2) };
  const pods = shared.parts.map(([geometry, material], i) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    mesh.castShadow = i === 2;
    mesh.visible = race.boxes.length > 0;
    scene.add(mesh);
    return mesh;
  });

  const { builders, sphere, ring } = shared;
  const live = new Map(); // object id -> mesh
  const effects = []; // short-lived meshes: { mesh, age, life, update }
  const shields = new Map(); // racer id -> mesh
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  let clock = 0;

  function effect(geometry, color, x, y, z, life, update) {
    const mesh = new THREE.Mesh(geometry, glow(color, 0.8));
    mesh.position.set(x, y, z);
    scene.add(mesh);
    effects.push({ mesh, age: 0, life, update });
  }

  return {
    explode(x, y, z, big = true) {
      effect(sphere, '#ff8a2a', x, y + 0.8, z, 0.45, (mesh, t) => {
        mesh.scale.setScalar(0.6 + (big ? 4.5 : 2.4) * Math.sqrt(t));
        mesh.material.opacity = 0.75 * (1 - t);
      });
      effect(ring, '#fff0c0', x, y + 0.4, z, 0.5, (mesh, t) => {
        mesh.scale.setScalar(1 + (big ? 7 : 3.5) * t);
        mesh.material.opacity = 0.8 * (1 - t);
      });
    },
    pulse(x, y, z, radius) {
      for (const [color, delay] of [['#58e6ff', 0], ['#b48cff', 0.25]]) {
        effect(ring, color, x, y + 0.7, z, 0.6, (mesh, t) => {
          const k = Math.max(0, (t - delay) / (1 - delay));
          mesh.scale.set(0.5 + radius * k, 12 * (1 - k) + 1, 0.5 + radius * k);
          mesh.material.opacity = 0.9 * (1 - k);
        });
      }
      effect(sphere, '#58e6ff', x, y + 0.8, z, 0.5, (mesh, t) => {
        mesh.scale.setScalar(radius * t);
        mesh.material.opacity = 0.22 * (1 - t);
      });
    },
    /** roots: racer id -> the kart's scene object. */
    update(dt, roots, particles) {
      clock += dt;
      race.boxes.forEach((box, i) => {
        const size = box.wait > 0 ? Math.max(0, 1 - box.wait / 0.4) : 1;
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, clock * 1.7 + i);
        m.compose(pos.set(box.x, box.y + 1.35 + Math.sin(clock * 2.4 + i) * 0.16, box.z), q, scale.setScalar(size));
        for (const mesh of pods) mesh.setMatrixAt(i, m);
      });
      for (const mesh of pods) mesh.instanceMatrix.needsUpdate = true;

      const seen = new Set();
      for (const o of race.objects) {
        seen.add(o.id);
        let mesh = live.get(o.id);
        if (!mesh) {
          mesh = builders[o.kind].clone();
          scene.add(mesh);
          live.set(o.id, mesh);
        }
        mesh.position.set(o.x, o.y + (o.kind === 'rocket' ? 0.8 : 0.08), o.z);
        mesh.rotation.set(-Math.atan(o.slope), o.yaw, o.kind === 'rocket' ? 0 : -Math.atan(o.bank), 'YXZ');
        if (o.kind === 'rocket') {
          mesh.children[0].rotation.z = clock * 9;
          const flame = mesh.getObjectByName('flame');
          flame.scale.z = 0.7 + Math.random() * 0.6;
          if (Math.random() < dt * 70) particles.smoke(o.x - Math.sin(o.yaw) * 1.2, o.y + 0.4, o.z - Math.cos(o.yaw) * 1.2);
        } else if (o.kind === 'mine') {
          mesh.getObjectByName('light').material.color.set(Math.sin(clock * 11) > 0 ? '#ff2a1f' : '#4a0d0a');
        } else {
          mesh.scale.setScalar(Math.min(1, 0.2 + o.age * 3));
        }
      }
      for (const [id, mesh] of live) {
        if (seen.has(id)) continue;
        scene.remove(mesh);
        live.delete(id);
      }

      for (const racer of race.racers) {
        let shield = shields.get(racer.id);
        if (racer.shield > 0 && !shield) {
          shield = new THREE.Mesh(sphere, glow('#4fb8ff', 0.16));
          shield.add(new THREE.Mesh(shared.mesh, glow('#aee4ff', 0.09, { wireframe: true })));
          shield.position.y = 0.8;
          roots[racer.id].add(shield);
          shields.set(racer.id, shield);
        }
        if (!shield) continue;
        shield.visible = racer.shield > 0 && (racer.shield > 2 || Math.sin(clock * 22) > -0.3); // flickers before it ends
        shield.scale.setScalar(2 + Math.sin(clock * 6) * 0.05);
        shield.rotation.y = clock;
      }

      for (let i = effects.length - 1; i >= 0; i--) {
        const e = effects[i];
        e.age += dt;
        if (e.age >= e.life) {
          scene.remove(e.mesh);
          e.mesh.material.dispose();
          effects.splice(i, 1);
        } else e.update(e.mesh, e.age / e.life);
      }
    },
    dispose() {
      for (const mesh of [...pods, ...live.values(), ...effects.map((e) => e.mesh)]) scene.remove(mesh);
      for (const mesh of shields.values()) mesh.removeFromParent();
      for (const mesh of pods) mesh.dispose();
    },
  };
}

function buildRocket() {
  const group = new THREE.Group();
  const body = new THREE.Group();
  const white = std('#f7f5ee', 0.3);
  const red = std('#e8352e', 0.3);
  body.add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.3, 18).rotateX(Math.PI / 2), white));
  body.add(new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.6, 18).rotateX(Math.PI / 2).translate(0, 0, 0.95), red));
  body.add(new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.16, 18).rotateX(Math.PI / 2).translate(0, 0, 0.35), red));
  for (let i = 0; i < 4; i++) {
    body.add(new THREE.Mesh(new THREE.RoundedBoxGeometry(0.06, 0.42, 0.5, 2, 0.02).translate(0, 0.42, -0.5).rotateZ((i * Math.PI) / 2), red));
  }
  group.add(body);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.26, 1.6, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.8), glow('#ff8a2a', 0.85));
  flame.name = 'flame';
  flame.position.z = -0.65;
  group.add(flame);
  group.traverse((o) => (o.castShadow = o.isMesh && o !== flame));
  return group;
}

function buildMine() {
  const group = new THREE.Group();
  const dark = std('#3a3f47', 0.35, 0.6);
  group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.95, 0.34, 24).translate(0, 0.17, 0), dark));
  group.add(new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.09, 8, 28).rotateX(Math.PI / 2).translate(0, 0.14, 0), std('#ffc83d', 0.4)));
  group.add(new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.32, 0), dark));
  for (let i = 0; i < 6; i++) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.34, 8).rotateZ(-1).translate(0.62, 0.5, 0).rotateY((i / 6) * Math.PI * 2), std('#c9d0d8', 0.25, 0.9));
    group.add(spike);
  }
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), new THREE.MeshBasicMaterial({ color: '#ff2a1f' }));
  light.name = 'light';
  light.position.y = 0.86;
  group.add(light);
  group.traverse((o) => (o.castShadow = o.isMesh));
  return group;
}

function buildOil() {
  const shape = new THREE.Shape();
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const r = 2 + Math.sin(a * 3) * 0.28 + Math.sin(a * 5 + 1) * 0.22;
    shape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  const group = new THREE.Group();
  const puddle = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), std('#15121f', 0.05, 0.55, { transparent: true, opacity: 0.92 }));
  puddle.renderOrder = 1;
  group.add(puddle);
  for (const [x, z, r, color] of [[-0.5, 0.4, 0.7, '#7b4dff'], [0.55, -0.35, 0.5, '#2fd0c0'], [0.2, 0.75, 0.35, '#ff5fb0']]) {
    group.add(new THREE.Mesh(new THREE.CircleGeometry(r, 24).rotateX(-Math.PI / 2).translate(x, 0.015, z), glow(color, 0.22)));
  }
  return group;
}
