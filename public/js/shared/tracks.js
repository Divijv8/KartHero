// Every map's layout. Points are [x, z, height], in racing order; the start line is at the
// first. Fractions (boxRows, pads, open, tunnel) run from 0 to 1 around the lap.
//   bank    how much the road leans into its bends
//   open    stretches without walls, where karts can fall off
//   tunnel  covered stretches
//   humps   jumps: raised-cosine bumps at a fraction, in metres

export const TRACKS = [
  {
    id: 'meadow',
    name: 'Meadow Loop',
    blurb: 'Rolling hills and fast, open bends',
    roadHalf: 8,
    wallHalf: 12,
    scale: 1.35,
    bank: 1.5,
    points: [
      [0, -20, 0], [0, 25, 0], [0, 65, 5.4], [-28, 102, 12.6], [-78, 104, 14.4], [-108, 72, 9], [-92, 32, 0], [-66, -2, -3.6],
      [-76, -44, 3.6], [-118, -62, 12.6], [-146, -98, 16.2], [-122, -140, 10.8], [-70, -148, 1.8], [-22, -122, -1.8], [0, -70, 0],
    ],
    humps: [{ s: 0.04, height: 2.8, length: 46 }],
    boxRows: [0.16, 0.36, 0.6, 0.91],
    boostPads: [
      { s: 0.1, lateral: 0 }, { s: 0.24, lateral: -2 }, { s: 0.375, lateral: 2 }, { s: 0.47, lateral: 2.5 },
      { s: 0.57, lateral: -2 }, { s: 0.69, lateral: 0 }, { s: 0.83, lateral: -2.5 }, { s: 0.97, lateral: 2 },
    ],
  },
  {
    id: 'frost',
    name: 'Frostpeak Pass',
    blurb: 'Climb the hairpins, then plunge down the mountain',
    roadHalf: 8,
    wallHalf: 11.5,
    scale: 1.36,
    bank: 2.2,
    points: [
      [0, -40, 0], [0, 35, 0], [0, 92, 3], [-18, 132, 8], [-52, 140, 13], [-80, 116, 18], [-91, 72, 22], [-92, 36, 24], [-96.7, 24.7, 25],
      [-108, 20, 26], [-119.3, 24.7, 27], [-124, 36, 28], [-126, 84, 33], [-126, 128, 37], [-131, 140, 38], [-143, 145, 39], [-155, 140, 40], [-160, 128, 41],
      [-161, 88, 42], [-164, 46, 41], [-176, 4, 36], [-182, -50, 27], [-168, -98, 19], [-130, -120, 14], [-90, -124, 9], [-50, -120, 4], [-20, -108, 1], [-3, -82, 0],
    ],
    tunnel: [[0.63, 0.71]],
    humps: [{ s: 0.09, height: 2.5, length: 44 }, { s: 0.57, height: 2.6, length: 44 }],
    boxRows: [0.05, 0.3, 0.55, 0.87],
    boostPads: [
      { s: 0.03, lateral: 0 }, { s: 0.12, lateral: 0 }, { s: 0.2, lateral: 2 }, { s: 0.27, lateral: -2 },
      { s: 0.4, lateral: 0 }, { s: 0.54, lateral: 0 }, { s: 0.64, lateral: 0 }, { s: 0.73, lateral: 2 },
      { s: 0.82, lateral: -2 }, { s: 0.92, lateral: 2 },
    ],
  },
  {
    id: 'sky',
    name: 'Skyline Ribbon',
    blurb: 'A road in the clouds. Some edges have no rail',
    roadHalf: 8,
    wallHalf: 9.3,
    scale: 1.15,
    bank: 4,
    points: [
      [0, 0, 20], [0, 60, 22], [-28, 112, 28], [-86, 128, 35], [-138, 94, 38], [-138, 38, 37], [-98, -6, 35], [-50, -46, 34],
      [0, -82, 34], [56, -108, 33], [112, -116, 30], [152, -156, 26], [140, -212, 23], [84, -236, 20], [26, -214, 19], [0, -158, 19], [0, -80, 20],
    ],
    open: [[0.06, 0.13], [0.36, 0.5], [0.84, 0.9]],
    humps: [{ s: 0.04, height: 2.5, length: 44 }, { s: 0.45, height: 2.7, length: 46 }],
    boxRows: [0.15, 0.33, 0.56, 0.8],
    boostPads: [
      { s: 0.012, lateral: 0 }, { s: 0.12, lateral: 0 }, { s: 0.24, lateral: -2 }, { s: 0.36, lateral: 0 },
      { s: 0.49, lateral: 0 }, { s: 0.63, lateral: 2 }, { s: 0.76, lateral: -2 }, { s: 0.885, lateral: 0 },
    ],
  },
  {
    id: 'canyon',
    name: 'Redrock Canyon',
    blurb: 'Dips, crests and jumps through the desert',
    roadHalf: 8.5,
    wallHalf: 13,
    scale: 1.25,
    bank: 2,
    points: [
      [0, 0, 0], [8, 60, 1.4], [40, 108, 12.6], [94, 126, 4.2], [138, 96, -5.6], [140, 44, 7], [168, 0, -4.2],
      [218, -20, 5.6], [242, -70, 15.4], [214, -118, 7], [160, -122, -5.6], [112, -94, 4.2], [66, -112, -4.2], [16, -136, 2.8], [-16, -100, 4.2], [-10, -50, 0],
    ],
    humps: [{ s: 0.06, height: 2.6, length: 44 }, { s: 0.755, height: 2.4, length: 44 }, { s: 0.94, height: 2.6, length: 44 }],
    boxRows: [0.11, 0.32, 0.55, 0.8],
    boostPads: [
      { s: 0.025, lateral: 0 }, { s: 0.14, lateral: 2 }, { s: 0.27, lateral: -2.5 }, { s: 0.4, lateral: 0 },
      { s: 0.53, lateral: 2 }, { s: 0.66, lateral: 0 }, { s: 0.86, lateral: -2 },
    ],
  },
  {
    id: 'neon',
    name: 'Neon City',
    blurb: 'Night streets with tight corners: use the brakes',
    roadHalf: 7.5,
    wallHalf: 9.5,
    scale: 1.15,
    bank: 0,
    points: [
      [0, -40, 0], [0, 30, 0], [0, 96, 0], [-7, 112, 0], [-24, 119, 0], [-60, 120, 3], [-100, 120, 8], [-114, 112, 10], [-120, 96, 10],
      [-120, 60, 10], [-120, 24, 7], [-112, 9, 5], [-96, 3, 4], [-76, 0, 2], [-62, -8, 0], [-58, -24, 0], [-66, -39, 0], [-84, -44, 0], [-112, -46, 1],
      [-146, -48, 5], [-164, -54, 7], [-172, -70, 8], [-172, -96, 9], [-166, -112, 8], [-150, -120, 6], [-110, -124, 2], [-60, -124, 0], [-22, -124, 0], [-6, -116, 0], [0, -100, 0],
    ],
    humps: [{ s: 0.08, height: 2.2, length: 44 }, { s: 0.8, height: 2.2, length: 44 }],
    boxRows: [0.05, 0.31, 0.58, 0.85],
    boostPads: [
      { s: 0.03, lateral: 0 }, { s: 0.22, lateral: 0 }, { s: 0.35, lateral: 2 },
      { s: 0.57, lateral: 0 }, { s: 0.76, lateral: -2 }, { s: 0.94, lateral: 0 },
    ],
  },
];

/**
 * A plain, flat, endless straight for trying things out. Not part of the races: solo driving
 * only. At the end the kart is moved back to the start without a break (see kart.js).
 */
export const TEST_TRACK = {
  id: 'test',
  name: 'Test Straight',
  blurb: 'A flat 3 km straight that repeats, for testing. Free drive only',
  straight: 3000,
  roadHalf: 10,
  wallHalf: 11.5,
  boxRows: [],
  boostPads: [],
};
