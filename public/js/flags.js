// Flags flown from the karts: original mascots, or the player's own letter, number or emoji.
import * as THREE from 'three';

const W = 256;
const H = 170;

// Each mascot is drawn around (0, 0), about 120 units tall.
const dot = (c, x, y, rx, ry, color) => {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  c.fill();
};
const shape = (c, color, points) => {
  c.fillStyle = color;
  c.beginPath();
  points.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x, y));
  c.closePath();
  c.fill();
};
const eyes = (c, x, y, size = 8, color = '#1b1d26') => {
  for (const s of [-1, 1]) {
    dot(c, s * x, y, size, size * 1.15, color);
    dot(c, s * x + size * 0.3, y - size * 0.4, size * 0.32, size * 0.32, '#fff');
  }
};
const smile = (c, y, width, color = '#1b1d26', line = 5) => {
  c.strokeStyle = color;
  c.lineWidth = line;
  c.lineCap = 'round';
  c.beginPath();
  c.arc(0, y - width * 0.5, width, Math.PI * 0.25, Math.PI * 0.75);
  c.stroke();
};

export const MASCOTS = {
  fox: {
    name: 'Fox', back: '#16324a',
    draw(c) {
      for (const s of [-1, 1]) {
        shape(c, '#f07a22', [[s * 16, -30], [s * 52, -62], [s * 56, -8]]);
        shape(c, '#3a2218', [[s * 30, -34], [s * 48, -50], [s * 50, -20]]);
      }
      shape(c, '#f07a22', [[-58, -14], [-30, -36], [30, -36], [58, -14], [40, 26], [0, 58], [-40, 26]]);
      for (const s of [-1, 1]) shape(c, '#fff3e2', [[s * 56, -8], [s * 14, 14], [0, 56], [s * 40, 26]]);
      eyes(c, 24, -4);
      dot(c, 0, 48, 10, 8, '#1b1d26');
    },
  },
  bear: {
    name: 'Bear', back: '#f2c14e',
    draw(c) {
      for (const s of [-1, 1]) {
        dot(c, s * 40, -40, 20, 20, '#6b4226');
        dot(c, s * 40, -40, 10, 10, '#d9a679');
      }
      dot(c, 0, 2, 58, 54, '#7d4f2e');
      dot(c, 0, 24, 30, 25, '#e6bd92');
      eyes(c, 25, -8);
      dot(c, 0, 12, 12, 9, '#1b1d26');
      smile(c, 36, 12);
    },
  },
  cat: {
    name: 'Cat', back: '#e86aa6',
    draw(c) {
      for (const s of [-1, 1]) {
        shape(c, '#3b3f52', [[s * 12, -36], [s * 50, -64], [s * 56, -4]]);
        shape(c, '#f7a8c8', [[s * 28, -38], [s * 46, -50], [s * 49, -20]]);
      }
      dot(c, 0, 6, 56, 48, '#3b3f52');
      for (const s of [-1, 1]) {
        dot(c, s * 24, -2, 14, 15, '#ffe27a');
        dot(c, s * 24, -2, 5, 13, '#1b1d26');
        c.strokeStyle = '#fff';
        c.lineWidth = 3;
        for (const y of [18, 28]) {
          c.beginPath();
          c.moveTo(s * 18, y);
          c.lineTo(s * 62, y + (y - 22) * 0.9);
          c.stroke();
        }
      }
      shape(c, '#f7a8c8', [[-9, 14], [9, 14], [0, 24]]);
      smile(c, 36, 10, '#fff', 4);
    },
  },
  shark: {
    name: 'Shark', back: '#ffd23d',
    draw(c) {
      shape(c, '#4b7fae', [[0, -66], [34, -34], [-34, -34]]);
      dot(c, 0, 0, 58, 46, '#4b7fae');
      dot(c, 0, 20, 44, 34, '#e9f2f8');
      eyes(c, 34, -10, 8);
      dot(c, 0, 26, 34, 18, '#8f1f2d');
      for (let i = -3; i <= 3; i++) {
        shape(c, '#fff', [[i * 9 - 5, 10 + Math.abs(i) * 1.6], [i * 9 + 5, 10 + Math.abs(i) * 1.6], [i * 9, 23]]);
        shape(c, '#fff', [[i * 8 - 4, 43 - Math.abs(i) * 2], [i * 8 + 4, 43 - Math.abs(i) * 2], [i * 8, 33]]);
      }
    },
  },
  frog: {
    name: 'Frog', back: '#fff3d6',
    draw(c) {
      for (const s of [-1, 1]) dot(c, s * 32, -34, 23, 23, '#4fae4a');
      dot(c, 0, 8, 62, 46, '#4fae4a');
      dot(c, 0, 28, 46, 24, '#a9de7d');
      for (const s of [-1, 1]) {
        dot(c, s * 32, -36, 15, 15, '#fff');
        dot(c, s * 32, -34, 7, 8, '#1b1d26');
        dot(c, s * 44, 14, 9, 7, '#f49ab0');
      }
      smile(c, 18, 32, '#1f5a26', 6);
    },
  },
  robot: {
    name: 'Robot', back: '#2b2f3a',
    draw(c) {
      c.fillStyle = '#c9d0d8';
      c.fillRect(-4, -66, 8, 22);
      dot(c, 0, -66, 9, 9, '#ff4a3d');
      c.beginPath();
      c.roundRect(-56, -46, 112, 98, 22);
      c.fillStyle = '#c9d0d8';
      c.fill();
      c.beginPath();
      c.roundRect(-44, -30, 88, 40, 16);
      c.fillStyle = '#13202e';
      c.fill();
      for (const s of [-1, 1]) {
        dot(c, s * 21, -10, 12, 12, '#39e6ff');
        dot(c, s * 60, 2, 8, 16, '#8a939e');
      }
      c.fillStyle = '#5b6470';
      for (let i = -2; i <= 2; i++) c.fillRect(i * 13 - 4, 22, 8, 18);
    },
  },
  ghost: {
    name: 'Ghost', back: '#7a4fd0',
    draw(c) {
      c.fillStyle = '#f7f5ff';
      c.beginPath();
      c.arc(0, -10, 50, Math.PI, 0);
      c.lineTo(50, 54);
      for (let i = 0; i < 4; i++) c.quadraticCurveTo(50 - i * 25 - 12.5, i % 2 ? 62 : 28, 50 - (i + 1) * 25, 54);
      c.closePath();
      c.fill();
      eyes(c, 19, -12, 11);
      dot(c, 0, 18, 10, 13, '#1b1d26');
      for (const s of [-1, 1]) dot(c, s * 34, 10, 9, 6, '#ffb3d1');
    },
  },
  dragon: {
    name: 'Dragon', back: '#8f1f2d',
    draw(c) {
      for (const s of [-1, 1]) {
        shape(c, '#f5e2b8', [[s * 20, -36], [s * 46, -68], [s * 42, -24]]);
        shape(c, '#1d7f5f', [[s * 46, -18], [s * 70, -30], [s * 54, 10]]);
      }
      shape(c, '#25a37a', [[-50, -22], [-26, -44], [26, -44], [50, -22], [46, 10], [32, 52], [-32, 52], [-46, 10]]);
      for (let i = 0; i < 3; i++) shape(c, '#ffc83d', [[-9, -20 - i * 14], [9, -20 - i * 14], [0, -36 - i * 14]]);
      for (const s of [-1, 1]) {
        shape(c, '#ffe27a', [[s * 12, -2], [s * 38, -14], [s * 34, 6]]);
        dot(c, s * 27, -2, 4, 7, '#1b1d26');
        dot(c, s * 14, 30, 6, 5, '#0f4a38');
        shape(c, '#fff', [[s * 22, 44], [s * 32, 44], [s * 27, 60]]);
      }
    },
  },
};

const VALID = /^custom:.{1,24}$/su;
/** A flag is a mascot's key or "custom:" and the player's characters. */
export const isFlag = (v) => typeof v === 'string' && (Object.hasOwn(MASCOTS, v) || VALID.test(v));

/** The first one or two visible characters; an emoji counts as one. */
export function firstCharacters(text) {
  const clean = text.trim().replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, '');
  const parts = window.Intl?.Segmenter
    ? [...new Intl.Segmenter().segment(clean)].map((s) => s.segment)
    : [...clean];
  return parts.slice(0, 2).join('').slice(0, 24);
}

/** Draw a flag to fill a canvas. */
export function drawFlag(canvas, flag, color = '#e8352e') {
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  const mascot = MASCOTS[flag];
  c.fillStyle = mascot?.back ?? color;
  c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(255,255,255,.9)';
  c.lineWidth = 10;
  c.strokeRect(5, 5, W - 10, H - 10);
  c.translate(W / 2, H / 2);
  if (mascot) {
    mascot.draw(c);
    return;
  }
  const text = flag.slice('custom:'.length);
  c.font = '900 112px "Trebuchet MS", "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineWidth = 14;
  c.lineJoin = 'round';
  c.strokeStyle = 'rgba(22,30,44,.85)';
  c.strokeText(text, 0, 6, W - 40);
  c.fillStyle = '#fff';
  c.fillText(text, 0, 6, W - 40);
}

const COLUMNS = 10;
const ROWS = 4;
const WIDTH = 0.86;
const HEIGHT = 0.57;
const POLE = 1.55;

// Shared by every flag: the pole, and the cloth before it waves.
let parts = null;
function sharedParts() {
  if (parts) return parts;
  const tint = (g, color) => {
    const c = new THREE.Color(color);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  };
  const pole = THREE.mergeGeometries([
    tint(new THREE.CylinderGeometry(0.014, 0.026, POLE, 6).translate(0, POLE / 2, 0), '#e9edf2'),
    tint(new THREE.SphereGeometry(0.045, 10, 6).translate(0, POLE, 0), '#ffc83d'),
  ]);
  const cloth = new THREE.PlaneGeometry(WIDTH, HEIGHT, COLUMNS, ROWS).translate(WIDTH / 2, 0, 0);
  cloth.boundingSphere = new THREE.Sphere(new THREE.Vector3(WIDTH / 2, 0, 0), 0.75); // allows for the wave
  return (parts = { pole, cloth, poleMaterial: new THREE.MeshLambertMaterial({ vertexColors: true }) });
}

/** Cloth that waves in the vertex shader, with the picture readable from both sides. */
function clothMaterial(map, uniforms) {
  const material = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `uniform float flagTime, flagWind;\n${shader.vertexShader}`
      .replace('#include <beginnormal_vertex>', `
        float flagT = position.x / ${WIDTH.toFixed(3)};
        float flagSize = .06 + flagWind * .045;
        float flagPhase = flagTime - flagT * 5.5 + position.y * 1.2;
        float flagLean = (sin(flagPhase) - cos(flagPhase) * flagT * 5.5) * flagSize / ${WIDTH.toFixed(3)};
        vec3 objectNormal = normalize(vec3(-flagLean, 0., 1.));`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = vec3(position.x * (1. - (1. - flagWind) * .12 * flagT), position.y, sin(flagPhase) * flagT * flagSize);`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
        vec2 flagUv = gl_FrontFacing ? vMapUv : vec2(1. - vMapUv.x, vMapUv.y);
        diffuseColor *= texture2D(map, flagUv);`);
  };
  return material;
}

/** A waving flag on a springy pole. Put `root` where the pole is fixed to the kart. */
export function createFlag(flag, color) {
  const shared = sharedParts();
  const root = new THREE.Group();
  const pole = new THREE.Mesh(shared.pole, shared.poleMaterial);
  root.add(pole);
  const canvas = document.createElement('canvas');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const uniforms = { flagTime: { value: 0 }, flagWind: { value: 0 } };
  const cloth = new THREE.Mesh(shared.cloth, clothMaterial(map, uniforms));
  cloth.position.y = POLE - HEIGHT / 2 - 0.05;
  pole.add(cloth);

  let clock = Math.random() * 10;
  let sway = 0;
  let nod = 0;
  let lastSpeed = 0;
  let current = null;

  const api = {
    root,
    set(next) {
      if (next === current) return;
      current = next;
      drawFlag(canvas, next, color);
      map.needsUpdate = true;
    },
    update(kart, dt) {
      const speed = Math.abs(kart.speed);
      const wind = Math.min(1, speed / 30);
      clock += dt * (3 + wind * 13);
      // The pole whips back when speeding up and leans out of bends.
      const accel = dt > 0 ? (kart.speed - lastSpeed) / dt : 0;
      lastSpeed = kart.speed;
      nod += (-0.16 * wind - Math.max(-0.25, Math.min(0.25, accel * 0.005)) - nod) * (1 - Math.exp(-7 * dt));
      sway += (kart.steer * wind * 0.2 - sway) * (1 - Math.exp(-6 * dt));
      pole.rotation.set(nod + Math.sin(clock * 0.9) * 0.015 * (1 + wind), 0, sway + Math.sin(clock * 0.7) * 0.015);
      // Streams back with speed, but stays turned out enough to read from behind.
      cloth.rotation.y = 0.12 + wind * 0.62 + Math.sin(clock * 0.5) * 0.06;
      uniforms.flagTime.value = clock;
      uniforms.flagWind.value = wind;
    },
  };
  api.set(flag);
  return api;
}
