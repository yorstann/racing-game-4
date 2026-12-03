// Teluk Senja Grand Prix — the road itself: segments baked from the
// section list, with curve, elevation, roadside sprites and boost pads.

import { SECTIONS, SEG_LEN, RUMBLE, BOOST_ZONES } from './config.js';
import { makeRng } from './random.js';

function easeInOut(a, b, t) {
  return a + (b - a) * (Math.pow(t, 2) * (3 - 2 * t));
}

function lastY(segments) {
  return segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y;
}

/**
 * Add one road section: `n` segments of `curve` and a hill that rises from
 * the previous elevation to `hill` (total elevation change over the section).
 */
function addSection(segments, { n, curve, hill, name }, startY) {
  const y0 = lastY(segments);
  const y1 = startY + hill;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    segments.push({
      index: segments.length,
      curve,
      name,
      p1: { world: { y: y0 + (y1 - y0) * easeInOut(0, 1, t), z: segments.length * SEG_LEN }, camera: {}, screen: {} },
      p2: { world: { y: y0 + (y1 - y0) * easeInOut(0, 1, (i + 1) / n), z: (segments.length + 1) * SEG_LEN }, camera: {}, screen: {} },
      sprites: [],
      cars: [],
      boost: false,
      fog: 0,
      clip: 0,
    });
  }
  return y1;
}

/** Scatter roadside sprites along the lap: palms, billboards, grandstands. */
function addSprites(segments, rng) {
  const count = segments.length;
  const put = (seg, kind, offset, variant) => {
    segments[((seg % count) + count) % count].sprites.push({ kind, offset, variant });
  };
  // Start/finish gantry: an arch over the road at the line, so the finish
  // line means something in every shot that crosses it. Segment 2, not 0:
  // the sprite pass skips n=0, so a gantry on segment 0 would never draw.
  put(2, 'gantry', 0, 0);
  // Beach boats on the lagoon water and umbrellas on the beach straight.
  for (let i = 0; i < 4; i++) {
    put(620 + i * 45, 'boat', i % 2 ? -3.8 : 3.8, i % 2);
    put(700 + i * 40, 'boat', i % 2 ? 3.8 : -3.8, (i + 1) % 2);
  }
  for (let i = 0; i < 5; i++) put(20 + i * 26, 'umbrella', i % 2 ? -3.2 : 3.2, i % 3);
  // Grandstand + flags + crowd at the start/finish straight.
  for (let i = 0; i < 6; i++) {
    put(8 + i * 14, 'grandstand', -2.4, i % 2);
    put(12 + i * 14, 'grandstand', 2.4, (i + 1) % 2);
  }
  for (let i = 0; i < 10; i++) put(4 + i * 12, 'flag', i % 2 ? -1.7 : 1.7, i % 3);
  // Billboards naming the circuit, spaced around the lap.
  const boards = [
    { seg: 60, text: 'TELUK SENJA' }, { seg: 260, text: 'KAIT HAIRPIN' },
    { seg: 430, text: 'OMBAK S-CURVES' }, { seg: 640, text: 'LAGUNA BRIDGE' },
    { seg: 850, text: 'BOOST STRAIGHT' }, { seg: 1010, text: 'SENJA GP' },
  ];
  for (const b of boards) {
    put(b.seg, 'billboard', -2.2, b.text);
    put(b.seg + 40, 'billboard', 2.2, b.text);
  }
  // Palms everywhere else, denser on the beach and bridge.
  for (let i = 0; i < count; i += 1) {
    if (i % 7 === 0 && rng.next() < 0.8) put(i, 'palm', rng.next() < 0.5 ? -2.6 - rng.next() : 2.6 + rng.next(), Math.floor(rng.next() * 3));
    if (i % 11 === 0 && rng.next() < 0.5) put(i, 'palm', rng.next() < 0.5 ? -3.4 - rng.next() : 3.4 + rng.next(), Math.floor(rng.next() * 3));
  }
  // Crowd pockets after the hairpin and on the bridge.
  for (let i = 0; i < 8; i++) {
    put(380 + i * 9, 'crowd', -2.1, i % 4);
    put(660 + i * 9, 'crowd', 2.1, (i + 2) % 4);
  }
  // Beachfront hotels along the start/finish straight, alternating sides.
  for (let i = 0; i < 5; i++) {
    put(30 + i * 28, 'hotel', i % 2 ? -3.6 : 3.6, i % 3);
  }
  // Floodlights down the boost straight.
  for (let i = 0; i < 10; i++) {
    put(860 + i * 16, 'lamp', i % 2 ? -1.9 : 1.9, i % 2);
  }
}

/** Mark the boost-pad segments from the lap-fraction zones. */
function addBoostPads(segments) {
  const count = segments.length;
  for (const zone of BOOST_ZONES) {
    const from = Math.floor(zone.from * count);
    const to = Math.floor(zone.to * count);
    for (let i = from; i <= to; i++) segments[i % count].boost = true;
  }
}

export function buildTrack(seed = 7) {
  const rng = makeRng(seed);
  const segments = [];
  let y = 0;
  for (const section of SECTIONS) y = addSection(segments, section, y);
  // Close the loop: the last segment's elevation must meet the first.
  const dy = segments[0].p1.world.y - segments[segments.length - 1].p2.world.y;
  for (const s of segments) { s.p1.world.y += dy; s.p2.world.y += dy; }
  addSprites(segments, rng);
  addBoostPads(segments);
  return {
    segments,
    count: segments.length,
    length: segments.length * SEG_LEN,
  };
}

/** Segment index for a distance along the lap, wrapped. */
export function segmentAt(track, z) {
  const n = Math.floor(z / SEG_LEN) % track.count;
  return track.segments[(n + track.count) % track.count];
}

/** Fraction of the lap (0..1) for a distance along it. */
export function lapFraction(track, z) {
  return (((z % track.length) + track.length) % track.length) / track.length;
}
