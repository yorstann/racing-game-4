// Teluk Senja Grand Prix — pseudo-3D sunset bay racer.
// An OutRun-style road renderer: canvas 2D perspective projection, curves,
// hills, roadside palms and grandstands scaling in, parallax sunset sky.
// All art, names and sounds are original.

export const VIEW_W = 1280;
export const VIEW_H = 720;

// Road geometry (world units).
export const SEG_LEN = 200;        // length of one road segment
export const RUMBLE = 3;           // rumble-strip segments per colour band
export const LANES = 3;            // drivable lanes across the road
export const ROAD_W = 2100;        // half-width of the asphalt
export const CAM_HEIGHT = 1080;    // camera height above the road
export const CAM_DEPTH = 0.84;     // 1 / tan(fieldOfView / 2)
export const DRAW_DIST = 220;      // segments drawn ahead
export const FOG_DENSITY = 5;      // fog steps over the draw distance
export const MAX_SPEED = SEG_LEN * 60; // px/s at full throttle
export const TOTAL_LAPS = 3;
export const PLAYER_Z = CAM_HEIGHT * CAM_DEPTH; // camera sits this far behind the player car

// Track sections: [segments, curve, hill]. Curve: -6..6 (negative = left).
// The lap: beach straight, right sweeper, crest, the Kail hairpin, Ombak
// S-curves, the lagoon bridge, the boost straight, final sweeper home.
export const SECTIONS = [
  { n: 150, curve: 0, hill: 0, name: 'PANTAI' },      // beach straight, start/finish
  { n: 120, curve: 2, hill: 12, name: 'SWEEPER' },   // gentle right, rising
  { n: 60, curve: 1, hill: -22, name: 'CREST' },     // crest and drop
  { n: 100, curve: -5, hill: 0, name: 'KAIT' },      // the hairpin hook
  { n: 60, curve: 4, hill: 6, name: 'OMBAK' },       // S-curves, part 1
  { n: 60, curve: -4, hill: 0, name: 'OMBAK' },      // S-curves, part 2
  { n: 60, curve: 3, hill: -6, name: 'OMBAK' },      // S-curves, part 3
  { n: 140, curve: 0, hill: 14, name: 'LAGUNA' },    // lagoon bridge, rising
  { n: 60, curve: 0, hill: -14, name: 'LAGUNA' },    // bridge, falling
  { n: 180, curve: 0, hill: 0, name: 'BOOST' },      // boost straight
  { n: 120, curve: -2, hill: 0, name: 'FINISH' },    // final sweeper home
];

// Boost pads: segment ranges along the lap that fire the player's boost.
export const BOOST_ZONES = [
  { from: 0.02, to: 0.05 },
  { from: 0.62, to: 0.66 },
  { from: 0.86, to: 0.90 },
];

// The three cars the player can pick: they play differently.
export const PLAYER_CARS = [
  {
    id: 'kilau', name: 'Kilau', shape: 'coupe',
    body: '#ff5a2a', roof: '#d63d12', trim: '#ffd166', number: '7',
    topSpeed: 1.0, accel: 1.0, grip: 1.0,
    blurb: 'Balanced — quick everywhere, forgiving in the hairpin.',
  },
  {
    id: 'badai', name: 'Badai', shape: 'dart',
    body: '#22d3ee', roof: '#0e7490', trim: '#ffffff', number: '21',
    topSpeed: 1.09, accel: 0.86, grip: 0.88,
    blurb: 'Top speed — fastest on the straights, slides wide in corners.',
  },
  {
    id: 'karang', name: 'Karang', shape: 'pickup',
    body: '#a3e635', roof: '#4d7c0f', trim: '#1f2937', number: '33',
    topSpeed: 0.93, accel: 1.14, grip: 1.18,
    blurb: 'Grip — rockets out of corners, holds the line on sand.',
  },
];

// The four rivals: each a different silhouette, colour and pace.
export const AI_DEFS = [
  { name: 'Rani', shape: 'coupe', color: '#19b8a6', roof: '#0e7d70', trim: '#ffffff', number: '12', skill: 0.97 },
  { name: 'Bimo', shape: 'dart', color: '#8b5cf6', roof: '#6a3fd4', trim: '#ffffff', number: '23', skill: 0.94 },
  { name: 'Sari', shape: 'pickup', color: '#f5c518', roof: '#c79a08', trim: '#1f2937', number: '41', skill: 0.91 },
  { name: 'Dara', shape: 'coupe', color: '#f472b6', roof: '#be185d', trim: '#ffffff', number: '55', skill: 0.88 },
  { name: 'Laras', shape: 'dart', color: '#f97316', roof: '#9a3412', trim: '#ffffff', number: '88', skill: 0.85 },
];

export const PALETTE = {
  skyTop: '#1a0f3d', skyMid: '#7b2d8b', skyLow: '#ff9a52', horizon: '#ffb347',
  skyGold: '#ffd166', ridgeFar: '#5a2f7e', ridgeNear: '#3a2060',
  sunCore: '#fff3b0', sunGlow: '#ffb347',
  roadLight: '#4a4e57', roadDark: '#43474f',
  roadWear: 'rgba(0, 0, 0, 0.20)', skid: 'rgba(12, 12, 16, 0.30)',
  grassLight: '#7fae5c', grassDark: '#6b9a4c',
  sandLight: '#eccf96', sandDark: '#dcbd7d',
  sea: '#2e7f9e', seaDeep: '#1f5f7d', seaFoam: '#cfeef5',
  rumbleLight: '#f2ead8', rumbleDark: '#d94f3d',
  lane: '#e8e4d2', boost: '#22d3ee', boostGlow: '#a5f3fc',
  palmTrunk: '#8a6b46', palmLeaf: '#2f7d4f', palmLeaf2: '#3a9a5f',
  grandstand: '#5b4a8a', grandstandRoof: '#ffd166',
  crowdA: '#ff5a2a', crowdB: '#22d3ee', crowdC: '#f5c518', crowdD: '#f472b6',
  hotel: '#4b3a6e', hotelWin: '#ffd166', hotelWinLit: '#fff3b0',
  dash: '#171a21', dashTop: '#262b36', dashTrim: '#ff9a52',
  gaugeFace: '#0d0f14', gaugeTick: '#e8e4d2', needle: '#ff5a2a',
  wheel: '#1d2027', wheelTrim: '#3a4152',
};

export const fmtTime = (ms) => {
  if (ms == null || !Number.isFinite(ms)) return '--:--.---';
  const total = Math.max(0, Math.round(ms));
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const rem = total % 1000;
  return `${m}:${String(s).padStart(2, '0')}.${String(rem).padStart(3, '0')}`;
};

export const kmh = (speed) => Math.round((speed / MAX_SPEED) * 312);

export const ordinal = (n) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);
