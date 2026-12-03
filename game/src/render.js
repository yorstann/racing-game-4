// Teluk Senja Grand Prix — the pseudo-3D renderer: perspective projection
// of the road, roadside sprites, rival cars, the player's car, particles,
// speed lines and camera shake. Canvas 2D only, no libraries, no network.

import {
  VIEW_W, VIEW_H, SEG_LEN, ROAD_W, CAM_HEIGHT, CAM_DEPTH, DRAW_DIST,
  FOG_DENSITY, MAX_SPEED, RUMBLE, PALETTE, kmh,
} from './config.js';
import { drawSky } from './scenery.js';
import { segmentAt } from './track.js';
import { makeRng } from './random.js';

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function fogAlpha(n) { return 1 / Math.exp((n * n * FOG_DENSITY)); }

/** Lighten (pct > 0) or darken (pct < 0) a #rrggbb colour. */
function shade(hex, pct) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(((n >> 16) & 255) + Math.round(255 * pct), 0, 255);
  const g = clamp(((n >> 8) & 255) + Math.round(255 * pct), 0, 255);
  const b = clamp((n & 255) + Math.round(255 * pct), 0, 255);
  return `rgb(${r}, ${g}, ${b})`;
}

/** Deterministic asphalt/ground grain: a seeded speckle tile, reused as a
 * pattern fill at low alpha so flat bands read as real surfaces. */
let grainPattern = null;
function grain(ctx) {
  if (grainPattern) return grainPattern;
  const rng = makeRng(13579);
  const tile = document.createElement('canvas');
  tile.width = 128;
  tile.height = 128;
  const t = tile.getContext('2d');
  t.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 420; i++) {
    const v = rng.next();
    t.fillStyle = v < 0.5 ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.45)';
    t.fillRect(rng.next() * 128, rng.next() * 128, 1 + rng.next() * 2, 1 + rng.next() * 2);
  }
  grainPattern = ctx.createPattern(tile, 'repeat');
  return grainPattern;
}

/** Project a road point into screen space. */
function project(p, camX, camY, camZ, depth) {
  p.camera.x = (p.world.x || 0) - camX;
  p.camera.y = (p.world.y || 0) - camY;
  p.camera.z = (p.world.z || 0) - camZ;
  p.screen.scale = depth / Math.max(1, p.camera.z);
  p.screen.x = Math.round(VIEW_W / 2 + p.screen.scale * p.camera.x * (VIEW_W / 2));
  p.screen.y = Math.round(VIEW_H / 2 - p.screen.scale * p.camera.y * (VIEW_H / 2));
  p.screen.w = Math.round(p.screen.scale * ROAD_W * (VIEW_W / 2));
}

function poly(ctx, x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

function groundColors(seg) {
  if (seg.name === 'LAGUNA') return { light: PALETTE.sea, dark: PALETTE.seaDeep };
  if (seg.name === 'PANTAI' || seg.name === 'BOOST') return { light: PALETTE.sandLight, dark: PALETTE.sandDark };
  return { light: PALETTE.grassLight, dark: PALETTE.grassDark };
}

/** One road slice: ground, rumble, asphalt, lanes, boost glow, fog. */
function renderSegment(ctx, seg, x1, y1, w1, x2, y2, w2, fog) {
  const ground = groundColors(seg);
  const band = Math.floor(seg.index / RUMBLE) % 2 === 0;
  const grass = band ? ground.light : ground.dark;
  const rumble = band ? PALETTE.rumbleLight : PALETTE.rumbleDark;
  const road = band ? PALETTE.roadLight : PALETTE.roadDark;

  ctx.fillStyle = grass;
  ctx.fillRect(0, y2, VIEW_W, y1 - y2);
  // Ground grain: the same speckle tile at very low alpha.
  const pat = grain(ctx);
  if (pat) {
    ctx.save();
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = pat;
    ctx.fillRect(0, y2, VIEW_W, y1 - y2);
    ctx.restore();
  }

  const r1 = w1 / 5;
  const r2 = w2 / 5;
  poly(ctx, x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, rumble);
  poly(ctx, x1 + w1 + r1, y1, x1 + w1, y1, x2 + w2, y2, x2 + w2 + r2, y2, rumble);
  poly(ctx, x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, road);
  // Asphalt grain over the road.
  if (pat) {
    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = pat;
    ctx.beginPath();
    ctx.moveTo(x1 - w1, y1); ctx.lineTo(x1 + w1, y1); ctx.lineTo(x2 + w2, y2); ctx.lineTo(x2 - w2, y2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Dark tyre-wear bands where the wheels run, and a lighter polished centre.
  poly(ctx, x1 - w1 * 0.62, y1, x1 - w1 * 0.28, y1, x2 - w2 * 0.28, y2, x2 - w2 * 0.62, y2, PALETTE.roadWear);
  poly(ctx, x1 + w1 * 0.28, y1, x1 + w1 * 0.62, y1, x2 + w2 * 0.62, y2, x2 + w2 * 0.28, y2, PALETTE.roadWear);
  poly(ctx, x1 - w1 * 0.1, y1, x1 + w1 * 0.1, y1, x2 + w2 * 0.1, y2, x2 - w2 * 0.1, y2, 'rgba(255, 209, 102, 0.05)');

  // Skid marks on hard corners: dark rubber streaks across the asphalt.
  if (Math.abs(seg.curve) >= 4 && seg.index % 3 === 0) {
    poly(ctx, x1 - w1 * 0.5, y1, x1 - w1 * 0.34, y1, x2 - w2 * 0.2, y2, x2 - w2 * 0.36, y2, PALETTE.skid);
    poly(ctx, x1 + w1 * 0.34, y1, x1 + w1 * 0.5, y1, x2 + w2 * 0.36, y2, x2 + w2 * 0.2, y2, PALETTE.skid);
  }

  // Solid edge lines hugging the rumble strip.
  poly(ctx, x1 - w1 * 0.98, y1, x1 - w1 * 0.94, y1, x2 - w2 * 0.94, y2, x2 - w2 * 0.98, y2, 'rgba(232, 228, 210, 0.85)');
  poly(ctx, x1 + w1 * 0.94, y1, x1 + w1 * 0.98, y1, x2 + w2 * 0.98, y2, x2 + w2 * 0.94, y2, 'rgba(232, 228, 210, 0.85)');

  // Lane dashes.
  if (band) {
    const l1 = w1 / 3;
    const l2 = w2 / 3;
    poly(ctx, x1 - l1, y1, x1 - l1 + 2, y1, x2 - l2 + 2, y2, x2 - l2, y2, PALETTE.lane);
    poly(ctx, x1 + l1, y1, x1 + l1 + 2, y1, x2 + l2 + 2, y2, x2 + l2, y2, PALETTE.lane);
  }

  // Boost pad: glowing chevrons across the road, one per few segments so
  // they read as a pad and never merge into a solid block far away.
  if (seg.boost && seg.index % 4 === 0) {
    ctx.fillStyle = 'rgba(34, 211, 238, 0.85)';
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const cw = (w1 + w2) / 2;
    const ch = Math.max(2, (y1 - y2) * 0.7);
    ctx.beginPath();
    ctx.moveTo(cx - cw * 0.7, cy - ch); ctx.lineTo(cx, cy + ch * 0.4); ctx.lineTo(cx + cw * 0.7, cy - ch);
    ctx.lineTo(cx + cw * 0.7, cy + ch * 0.2); ctx.lineTo(cx, cy + ch * 1.4); ctx.lineTo(cx - cw * 0.7, cy + ch * 0.2);
    ctx.closePath();
    ctx.fill();
  }

  // Warm sunset fog: nothing up close, thickening into the horizon.
  if (fog < 0.98) {
    ctx.fillStyle = `rgba(255, 154, 82, ${(1 - fog) * 0.6})`;
    ctx.fillRect(0, y2, VIEW_W, y1 - y2);
  }
}

/** A roadside sprite, drawn scaled by the segment's projection. Sizes are in
 * world units: ux/uy convert one world unit to screen pixels at this depth. */
function drawSprite(ctx, sprite, seg, tSec, scale, destX, destY, clipY) {
  const ux = scale * (VIEW_W / 2);
  const uy = scale * (VIEW_H / 2);
  if (ux < 0.03) return; // too far away to see
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, VIEW_W, clipY);
  ctx.clip();
  const sway = Math.sin(tSec * 1.6 + sprite.variant * 2.1) * 0.06;
  if (sprite.kind === 'palm') {
    const h = 1500 * uy * (1 + sprite.variant * 0.12);
    const topX = destX + sway * h;
    const topY = destY - h;
    // Ground shadow under the palm.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.beginPath();
    ctx.ellipse(destX, destY - 4 * uy, 220 * ux, 42 * uy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.palmTrunk;
    ctx.lineWidth = Math.max(1.5, 60 * ux);
    ctx.beginPath();
    ctx.moveTo(destX, destY);
    ctx.quadraticCurveTo(destX + sway * h * 0.5, destY - h * 0.55, topX, topY);
    ctx.stroke();
    // Trunk rings.
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.lineWidth = Math.max(1, 60 * ux);
    for (let r = 1; r <= 3; r++) {
      const ry = destY - h * (r / 4);
      ctx.beginPath();
      ctx.moveTo(destX - 30 * ux, ry);
      ctx.lineTo(destX + 30 * ux, ry);
      ctx.stroke();
    }
    ctx.strokeStyle = sprite.variant % 2 ? PALETTE.palmLeaf : PALETTE.palmLeaf2;
    ctx.lineWidth = Math.max(1.5, 42 * ux);
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI * 0.12 - (i * Math.PI) / 7 + sway;
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.quadraticCurveTo(
        topX + Math.cos(a) * 380 * ux, topY + Math.sin(a) * 240 * uy - 70 * uy,
        topX + Math.cos(a) * 700 * ux, topY + Math.sin(a) * 470 * uy + 130 * uy,
      );
      ctx.stroke();
    }
    // Coconuts.
    ctx.fillStyle = '#6b4a2b';
    ctx.beginPath();
    ctx.arc(topX - 36 * ux, topY + 36 * uy, 30 * ux, 0, Math.PI * 2);
    ctx.arc(topX + 36 * ux, topY + 44 * uy, 30 * ux, 0, Math.PI * 2);
    ctx.fill();
  } else if (sprite.kind === 'billboard') {
    const bw = 1300 * ux;
    const bh = 480 * uy;
    // Two support legs and a warm glow around the frame.
    ctx.fillStyle = '#2b2e35';
    ctx.fillRect(destX - bw * 0.32, destY - 240 * uy, 52 * ux, 240 * uy);
    ctx.fillRect(destX + bw * 0.32 - 52 * ux, destY - 240 * uy, 52 * ux, 240 * uy);
    ctx.shadowColor = '#ffd166';
    ctx.shadowBlur = 18 * ux;
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(destX - bw / 2, destY - bh - 240 * uy, bw, bh);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = PALETTE.grandstandRoof;
    ctx.lineWidth = Math.max(1, 16 * ux);
    ctx.strokeRect(destX - bw / 2, destY - bh - 240 * uy, bw, bh);
    ctx.fillStyle = '#ffd166';
    ctx.font = `bold ${Math.max(8, 190 * uy)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sprite.variant, destX, destY - bh / 2 - 240 * uy);
  } else if (sprite.kind === 'grandstand') {
    const gw = 3200 * ux;
    const gh = 900 * uy;
    // Base wall + roof shadow.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.fillRect(destX - gw / 2, destY - 60 * uy, gw, 60 * uy);
    ctx.fillStyle = PALETTE.grandstand;
    ctx.fillRect(destX - gw / 2, destY - gh, gw, gh);
    const roofG = ctx.createLinearGradient(0, destY - gh - 110 * uy, 0, destY - gh);
    roofG.addColorStop(0, '#ffe08a');
    roofG.addColorStop(1, PALETTE.grandstandRoof);
    ctx.fillStyle = roofG;
    ctx.fillRect(destX - gw / 2 - 50 * ux, destY - gh - 110 * uy, gw + 100 * ux, 110 * uy);
    const dots = [PALETTE.crowdA, PALETTE.crowdB, PALETTE.crowdC, PALETTE.crowdD];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 9; c++) {
        const bob = Math.sin(tSec * 5 + r * 1.7 + c * 0.9 + sprite.variant) * 22 * uy;
        const px = destX - gw / 2 + 130 * ux + c * (gw - 260 * ux) / 8;
        const py = destY - gh + 170 * uy + r * 180 * uy + bob;
        ctx.fillStyle = dots[(r + c + sprite.variant) % 4];
        ctx.beginPath();
        ctx.arc(px, py, 52 * ux, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(px - 46 * ux, py + 40 * uy, 92 * ux, 100 * uy);
        // A few fans wave their arms.
        if ((r + c) % 4 === 0) {
          ctx.strokeStyle = dots[(r + c + sprite.variant) % 4];
          ctx.lineWidth = Math.max(1.5, 26 * ux);
          ctx.beginPath();
          ctx.moveTo(px + 40 * ux, py + 60 * uy);
          ctx.lineTo(px + 90 * ux, py - 40 * uy + bob * 0.5);
          ctx.stroke();
        }
      }
    }
  } else if (sprite.kind === 'flag') {
    const fh = 800 * uy;
    ctx.strokeStyle = '#e8e4d2';
    ctx.lineWidth = Math.max(1, 18 * ux);
    ctx.beginPath();
    ctx.moveTo(destX, destY);
    ctx.lineTo(destX, destY - fh);
    ctx.stroke();
    const wave = Math.sin(tSec * 6 + sprite.variant * 2) * 55 * ux;
    if (sprite.variant % 3 === 2) {
      // Checkered flag.
      const fw = 320 * ux;
      const fhgt = 200 * uy;
      const cell = fw / 4;
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 4; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#111111' : '#f2ead8';
          ctx.fillRect(destX + c * cell, destY - fh + r * (fhgt / 2), cell, fhgt / 2);
        }
      }
    } else {
      ctx.fillStyle = ['#ff5a2a', '#22d3ee', '#f5c518'][sprite.variant % 3];
      ctx.beginPath();
      ctx.moveTo(destX, destY - fh);
      ctx.quadraticCurveTo(destX + 170 * ux, destY - fh + wave, destX + 320 * ux, destY - fh + 75 * uy + wave);
      ctx.lineTo(destX, destY - fh + 150 * uy);
      ctx.closePath();
      ctx.fill();
    }
  } else if (sprite.kind === 'crowd') {
    for (let i = 0; i < 7; i++) {
      const bob = Math.sin(tSec * 6 + i * 1.3 + sprite.variant) * 28 * uy;
      const x = destX - 380 * ux + i * 130 * ux;
      const col = [PALETTE.crowdA, PALETTE.crowdB, PALETTE.crowdC, PALETTE.crowdD][(i + sprite.variant) % 4];
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(x, destY - 72 * uy + bob, 46 * ux, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(x - 46 * ux, destY - 36 * uy + bob, 92 * ux, 110 * uy);
      // Waving arms.
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.5, 22 * ux);
      ctx.beginPath();
      ctx.moveTo(x + 40 * ux, destY - 10 * uy + bob);
      ctx.lineTo(x + 80 * ux, destY - 90 * uy + bob * 0.6);
      ctx.stroke();
    }
  } else if (sprite.kind === 'hotel') {
    // Beachfront hotel: lit windows glowing in the sunset.
    const hw = 1500 * ux;
    const hh = 1000 * uy;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.fillRect(destX - hw / 2, destY - 40 * uy, hw, 40 * uy);
    ctx.fillStyle = PALETTE.hotel;
    ctx.fillRect(destX - hw / 2, destY - hh, hw, hh);
    ctx.fillStyle = PALETTE.hotelWin;
    ctx.fillRect(destX - hw / 2 - 30 * ux, destY - hh - 60 * uy, hw + 60 * ux, 60 * uy);
    const rows = 3;
    const cols = 5;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lit = (r * cols + c + sprite.variant) % 3 !== 0;
        ctx.fillStyle = lit ? PALETTE.hotelWinLit : 'rgba(20, 16, 40, 0.9)';
        ctx.fillRect(destX - hw / 2 + 110 * ux + c * (hw - 220 * ux) / cols, destY - hh + 130 * uy + r * (hh - 240 * uy) / rows, 130 * ux, 150 * uy);
      }
    }
  } else if (sprite.kind === 'lamp') {
    // Floodlight pole: a warm cone of light over the road.
    const lh = 1100 * uy;
    ctx.strokeStyle = '#3a3f4a';
    ctx.lineWidth = Math.max(1.5, 26 * ux);
    ctx.beginPath();
    ctx.moveTo(destX, destY);
    ctx.lineTo(destX, destY - lh);
    ctx.stroke();
    const glow = ctx.createRadialGradient(destX, destY - lh, 4, destX, destY - lh, 260 * ux);
    glow.addColorStop(0, 'rgba(255, 243, 176, 0.9)');
    glow.addColorStop(1, 'rgba(255, 243, 176, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(destX, destY - lh, 260 * ux, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 243, 176, 0.12)';
    ctx.beginPath();
    ctx.moveTo(destX - 60 * ux, destY - lh);
    ctx.lineTo(destX + 60 * ux, destY - lh);
    ctx.lineTo(destX + 500 * ux, destY);
    ctx.lineTo(destX - 500 * ux, destY);
    ctx.closePath();
    ctx.fill();
  } else if (sprite.kind === 'gantry') {
    // Start/finish arch spanning the road: posts, a beam with the circuit
    // name, and a checkered band under it — the finish line, made visible.
    const roadHalfW = scale * ROAD_W * (VIEW_W / 2);
    const postH = 1150 * uy;
    const beamH = 150 * uy;
    const postW = Math.max(4, 90 * ux);
    const gx0 = destX - roadHalfW * 1.12;
    const gx1 = destX + roadHalfW * 1.12;
    // Posts, gold-capped.
    ctx.fillStyle = '#232833';
    ctx.fillRect(gx0 - postW / 2, destY - postH, postW, postH);
    ctx.fillRect(gx1 - postW / 2, destY - postH, postW, postH);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(gx0 - postW / 2, destY - postH, postW, 14 * uy);
    ctx.fillRect(gx1 - postW / 2, destY - postH, postW, 14 * uy);
    // Beam.
    const beamY = destY - postH;
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(gx0, beamY, gx1 - gx0, beamH);
    ctx.strokeStyle = PALETTE.grandstandRoof;
    ctx.lineWidth = Math.max(1, 10 * ux);
    ctx.strokeRect(gx0, beamY, gx1 - gx0, beamH);
    // Checkered band along the beam's lower edge.
    const cells = 12;
    const cellW = (gx1 - gx0) / cells;
    for (let i = 0; i < cells; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#111111' : '#f2ead8';
      ctx.fillRect(gx0 + i * cellW, beamY + beamH - 34 * uy, cellW, 34 * uy);
    }
    // Circuit name on the beam, centred on the beam's visible stretch: at
    // the start line the road centre sits far right of the frame (the camera
    // looks from the player's left), so text at destX would run off-screen.
    const visX0 = Math.max(0, gx0);
    const visX1 = Math.min(VIEW_W, gx1);
    ctx.fillStyle = '#ffd166';
    ctx.font = `bold ${Math.max(8, 150 * uy)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TELUK SENJA', (visX0 + visX1) / 2, beamY + beamH / 2 - 14 * uy);
  } else if (sprite.kind === 'boat') {
    // A little sailboat on the lagoon water: hull, mast, triangular sail.
    const hullW = 520 * ux;
    const hullH = 130 * uy;
    const mastH = 620 * uy;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
    ctx.beginPath();
    ctx.ellipse(destX, destY - 6 * uy, hullW * 0.6, 26 * uy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = sprite.variant % 2 ? '#f2ead8' : '#ff5a2a';
    ctx.beginPath();
    ctx.moveTo(destX - hullW / 2, destY - hullH);
    ctx.lineTo(destX + hullW / 2, destY - hullH);
    ctx.lineTo(destX + hullW * 0.32, destY);
    ctx.lineTo(destX - hullW * 0.32, destY);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#6b4a2b';
    ctx.lineWidth = Math.max(1.5, 22 * ux);
    ctx.beginPath();
    ctx.moveTo(destX, destY - hullH);
    ctx.lineTo(destX, destY - hullH - mastH);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(destX, destY - hullH - mastH);
    ctx.lineTo(destX, destY - hullH - 30 * uy);
    ctx.lineTo(destX + 300 * ux, destY - hullH - 30 * uy);
    ctx.closePath();
    ctx.fill();
  } else if (sprite.kind === 'umbrella') {
    // Beach umbrella: striped canopy over a pole, with a sand shadow.
    const uw = 480 * ux;
    const uh = 260 * uy;
    const poleH = 520 * uy;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.beginPath();
    ctx.ellipse(destX, destY - 4 * uy, uw * 0.55, 30 * uy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8a6b46';
    ctx.lineWidth = Math.max(1.5, 20 * ux);
    ctx.beginPath();
    ctx.moveTo(destX, destY);
    ctx.lineTo(destX, destY - poleH);
    ctx.stroke();
    const cols = ['#ff5a2a', '#f2ead8', '#22d3ee', '#f2ead8'];
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = cols[(i + sprite.variant) % 4];
      ctx.beginPath();
      ctx.moveTo(destX - uw / 2 + (i * uw) / 4, destY - poleH);
      ctx.quadraticCurveTo(destX - uw / 2 + ((i + 0.5) * uw) / 4, destY - poleH - uh, destX - uw / 2 + ((i + 1) * uw) / 4, destY - poleH);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/** A car seen from behind, drawn at screen position with width w. */
export function drawCarRear(ctx, car, x, y, w, tSec, opts = {}) {
  const h = w * 0.62;
  const bounce = opts.bounce ?? 0;
  const yy = y + bounce;
  ctx.save();
  ctx.translate(x, yy);
  if (opts.tilt) ctx.rotate(opts.tilt);
  // Soft ground shadow, slightly offset by the tilt.
  const shG = ctx.createRadialGradient(0, h * 0.42, 2, 0, h * 0.42, w * 0.55);
  shG.addColorStop(0, 'rgba(0, 0, 0, 0.45)');
  shG.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shG;
  ctx.beginPath();
  ctx.ellipse(0, h * 0.42, w * 0.55, h * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();
  // Wheels with hubcaps.
  ctx.fillStyle = '#15181d';
  const ww = w * 0.14;
  const wh = h * 0.34;
  ctx.fillRect(-w * 0.5, -h * 0.1, ww, wh);
  ctx.fillRect(w * 0.5 - ww, -h * 0.1, ww, wh);
  ctx.fillStyle = '#9aa1ad';
  ctx.beginPath();
  ctx.arc(-w * 0.43, h * 0.07, w * 0.045, 0, Math.PI * 2);
  ctx.arc(w * 0.43, h * 0.07, w * 0.045, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3a4152';
  ctx.beginPath();
  ctx.arc(-w * 0.43, h * 0.07, w * 0.018, 0, Math.PI * 2);
  ctx.arc(w * 0.43, h * 0.07, w * 0.018, 0, Math.PI * 2);
  ctx.fill();
  // Body: vertical paint gradient (sunlit top, shaded skirt) by silhouette.
  const bodyG = ctx.createLinearGradient(0, -h * 0.5, 0, h * 0.3);
  bodyG.addColorStop(0, shade(car.color, 0.28));
  bodyG.addColorStop(0.45, car.color);
  bodyG.addColorStop(1, shade(car.color, -0.3));
  ctx.fillStyle = bodyG;
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = Math.max(1, w * 0.02);
  ctx.beginPath();
  if (car.shape === 'dart') {
    ctx.moveTo(-w * 0.42, h * 0.3);
    ctx.lineTo(-w * 0.3, -h * 0.28);
    ctx.lineTo(-w * 0.12, -h * 0.42);
    ctx.lineTo(w * 0.12, -h * 0.42);
    ctx.lineTo(w * 0.3, -h * 0.28);
    ctx.lineTo(w * 0.42, h * 0.3);
    ctx.closePath();
  } else if (car.shape === 'pickup') {
    ctx.rect(-w * 0.48, -h * 0.34, w * 0.96, h * 0.64);
  } else {
    ctx.moveTo(-w * 0.48, h * 0.3);
    ctx.quadraticCurveTo(-w * 0.5, -h * 0.2, -w * 0.34, -h * 0.36);
    ctx.lineTo(w * 0.34, -h * 0.36);
    ctx.quadraticCurveTo(w * 0.5, -h * 0.2, w * 0.48, h * 0.3);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  // Glossy highlight stripe across the upper body.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.beginPath();
  ctx.moveTo(-w * 0.44, h * 0.02);
  ctx.lineTo(w * 0.44, -h * 0.12);
  ctx.lineTo(w * 0.44, -h * 0.02);
  ctx.lineTo(-w * 0.44, h * 0.12);
  ctx.closePath();
  ctx.fill();
  // Rear window: the sunset reflected in the glass.
  const winG = ctx.createLinearGradient(0, -h * 0.5, 0, -h * 0.28);
  winG.addColorStop(0, '#ffd166');
  winG.addColorStop(0.55, '#ff6b6b');
  winG.addColorStop(1, '#4a2b6e');
  ctx.fillStyle = winG;
  ctx.beginPath();
  if (car.shape === 'pickup') ctx.rect(-w * 0.3, -h * 0.52, w * 0.6, h * 0.26);
  else {
    ctx.moveTo(-w * 0.3, -h * 0.3);
    ctx.lineTo(-w * 0.2, -h * 0.5);
    ctx.lineTo(w * 0.2, -h * 0.5);
    ctx.lineTo(w * 0.3, -h * 0.3);
    ctx.closePath();
  }
  ctx.fill();
  // Sun glint on the glass.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  ctx.moveTo(-w * 0.22, -h * 0.34);
  ctx.lineTo(-w * 0.08, -h * 0.48);
  ctx.lineTo(w * 0.02, -h * 0.48);
  ctx.lineTo(-w * 0.12, -h * 0.34);
  ctx.closePath();
  ctx.fill();
  // Rear wing / spoiler.
  ctx.fillStyle = car.trim;
  const wingY = -h * (car.shape === 'dart' ? 0.52 : 0.44);
  ctx.fillRect(-w * 0.52, wingY, w * 1.04, h * 0.07);
  ctx.fillRect(-w * 0.44, wingY + h * 0.06, w * 0.05, h * 0.12);
  ctx.fillRect(w * 0.39, wingY + h * 0.06, w * 0.05, h * 0.12);
  // Taillights (bright when braking).
  ctx.fillStyle = opts.braking ? '#ff2d2d' : '#c22';
  ctx.shadowColor = '#ff2d2d';
  ctx.shadowBlur = opts.braking ? 14 : 4;
  ctx.fillRect(-w * 0.4, h * 0.08, w * 0.26, h * 0.09);
  ctx.fillRect(w * 0.14, h * 0.08, w * 0.26, h * 0.09);
  ctx.shadowBlur = 0;
  // Number plate.
  ctx.fillStyle = '#f2ead8';
  ctx.fillRect(-w * 0.14, h * 0.1, w * 0.28, h * 0.2);
  ctx.fillStyle = '#111';
  ctx.font = `bold ${Math.max(8, w * 0.16)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(car.number, 0, h * 0.2);
  // Boost flame.
  if (opts.boosting) {
    const fl = (0.6 + Math.sin(tSec * 30) * 0.25) * h * 0.9;
    ctx.fillStyle = 'rgba(34, 211, 238, 0.9)';
    ctx.beginPath();
    ctx.moveTo(-w * 0.12, h * 0.32);
    ctx.lineTo(0, h * 0.32 + fl);
    ctx.lineTo(w * 0.12, h * 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 240, 120, 0.9)';
    ctx.beginPath();
    ctx.moveTo(-w * 0.06, h * 0.32);
    ctx.lineTo(0, h * 0.32 + fl * 0.55);
    ctx.lineTo(w * 0.06, h * 0.32);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Dust / spray particles drifting behind the player car (screen space). */
export function drawParticles(ctx, particles) {
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (1 + p.age * 1.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Speed lines streaking in from the frame edges at high speed. */
export function drawSpeedLines(ctx, speedPct, tSec) {
  if (speedPct < 0.72) return;
  const a = clamp((speedPct - 0.72) / 0.28, 0, 1) * 0.5;
  ctx.strokeStyle = `rgba(255, 255, 255, ${a})`;
  ctx.lineWidth = 2;
  for (let i = 0; i < 14; i++) {
    const side = i % 2 === 0 ? 0 : 1;
    const y = ((i * 97 + tSec * 900) % (VIEW_H * 0.9)) + VIEW_H * 0.05;
    const len = 40 + speedPct * 90;
    const x0 = side === 0 ? 6 : VIEW_W - 6 - len;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + (side === 0 ? len : -len), y + (side === 0 ? 6 : -6));
    ctx.stroke();
  }
}

/** Gauge sweep: 0 at 7:30, full at 4:30, passing 12 o'clock halfway. */
function gaugeAngle(frac) { return (135 + clamp(frac, 0, 1) * 270) * Math.PI / 180; }

/** One analog gauge: face, ticks, numbers, redline arc, needle. */
function drawGauge(ctx, cx, cy, r, frac, label, labels, redlineFrom) {
  ctx.fillStyle = PALETTE.gaugeFace;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3a4152';
  ctx.lineWidth = 4;
  ctx.stroke();
  if (redlineFrom != null) {
    ctx.strokeStyle = '#ff2d2d';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6, gaugeAngle(redlineFrom), gaugeAngle(1));
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const f = i / 4;
    const a = gaugeAngle(f);
    ctx.strokeStyle = PALETTE.gaugeTick;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 10), cy + Math.sin(a) * (r - 10));
    ctx.lineTo(cx + Math.cos(a) * (r - 20), cy + Math.sin(a) * (r - 20));
    ctx.stroke();
    ctx.fillStyle = '#e8e4d2';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(labels[i], cx + Math.cos(a) * (r - 32), cy + Math.sin(a) * (r - 32));
  }
  const na = gaugeAngle(frac);
  ctx.strokeStyle = PALETTE.needle;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(na) * (r - 14), cy + Math.sin(na) * (r - 14));
  ctx.stroke();
  ctx.fillStyle = '#e8e4d2';
  ctx.beginPath();
  ctx.arc(cx, cy, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e8e4d2';
  ctx.font = 'bold 10px sans-serif';
  ctx.fillText(label, cx, cy + r * 0.64);
}

/** The closest rival behind the player (wrapped distance), if any. */
function rivalBehind(world) {
  const { track, cars, player } = world;
  let best = null;
  let bestDz = Infinity;
  for (const car of cars) {
    if (car === player || car.finished) continue;
    const dz = (((player.z - car.z) % track.length) + track.length) % track.length;
    if (dz > 0 && dz < SEG_LEN * 14 && dz < bestDz) { bestDz = dz; best = car; }
  }
  return best ? { car: best, dz: bestDz } : null;
}

/**
 * The cockpit: dashboard, turning steering wheel, working gauges, windshield
 * frame with A-pillars, and a rear-view mirror that shows the nearest rival
 * behind. Drawn over the road render, in screen space.
 */
export function drawCockpit(ctx, world, view, tSec, speedPct) {
  const { player } = world;
  const speed = kmh(player.speed);
  const rpmFrac = clamp(speedPct * 1.12 + 0.08 + Math.sin(tSec * 7) * 0.015, 0, 1);
  const gear = Math.min(6, 1 + Math.floor(speedPct * 5.5));
  const steer = view.steerVis ?? 0;

  // Windshield glare: a faint diagonal streak across the glass.
  const glare = ctx.createLinearGradient(0, 0, VIEW_W, VIEW_H * 0.6);
  glare.addColorStop(0, 'rgba(255, 255, 255, 0.06)');
  glare.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
  glare.addColorStop(1, 'rgba(255, 255, 255, 0.04)');
  ctx.fillStyle = glare;
  ctx.beginPath();
  ctx.moveTo(VIEW_W * 0.15, 0);
  ctx.lineTo(VIEW_W * 0.45, 0);
  ctx.lineTo(VIEW_W * 0.2, VIEW_H * 0.62);
  ctx.lineTo(0, VIEW_H * 0.62);
  ctx.closePath();
  ctx.fill();

  // Header bar + sun-visor strip.
  const headG = ctx.createLinearGradient(0, 0, 0, 70);
  headG.addColorStop(0, '#101218');
  headG.addColorStop(1, '#232833');
  ctx.fillStyle = headG;
  ctx.fillRect(0, 0, VIEW_W, 64);
  ctx.fillStyle = 'rgba(255, 209, 102, 0.14)';
  ctx.fillRect(0, 64, VIEW_W, 10);

  // A-pillars.
  const pilL = ctx.createLinearGradient(0, 0, 180, 0);
  pilL.addColorStop(0, '#14161d');
  pilL.addColorStop(1, '#262b36');
  ctx.fillStyle = pilL;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(64, 0); ctx.lineTo(180, 560); ctx.lineTo(0, 560);
  ctx.closePath();
  ctx.fill();
  const pilR = ctx.createLinearGradient(VIEW_W, 0, VIEW_W - 180, 0);
  pilR.addColorStop(0, '#14161d');
  pilR.addColorStop(1, '#262b36');
  ctx.fillStyle = pilR;
  ctx.beginPath();
  ctx.moveTo(VIEW_W, 0); ctx.lineTo(VIEW_W - 64, 0); ctx.lineTo(VIEW_W - 180, 560); ctx.lineTo(VIEW_W, 560);
  ctx.closePath();
  ctx.fill();

  // Rear-view mirror: live glass showing the nearest rival behind.
  const mx = VIEW_W / 2;
  const my = 100;
  const mw = 280;
  const mh = 64;
  ctx.fillStyle = '#0d1420';
  ctx.beginPath();
  ctx.roundRect(mx - mw / 2, my - mh / 2, mw, mh, 10);
  ctx.fill();
  ctx.strokeStyle = '#3a4152';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(mx - mw / 2 + 5, my - mh / 2 + 5, mw - 10, mh - 10, 7);
  ctx.clip();
  // Glass: a sunset sky gradient so the mirror reads as glass even when
  // the road behind is empty, then the road strip and the rival (if any).
  const glassG = ctx.createLinearGradient(0, my - mh / 2, 0, my + mh / 2);
  glassG.addColorStop(0, '#ff9a52');
  glassG.addColorStop(0.45, '#3a2b55');
  glassG.addColorStop(1, '#14161d');
  ctx.fillStyle = glassG;
  ctx.fillRect(mx - mw / 2 + 5, my - mh / 2 + 5, mw - 10, mh - 10);
  ctx.fillStyle = '#43474f';
  ctx.beginPath();
  ctx.moveTo(mx - 40, my + mh / 2);
  ctx.lineTo(mx - 14, my - mh / 2);
  ctx.lineTo(mx + 14, my - mh / 2);
  ctx.lineTo(mx + 40, my + mh / 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#e8e4d2';
  ctx.fillRect(mx - 2, my - mh / 2 + 5, 4, mh - 10);
  const behind = rivalBehind(world);
  if (behind) {
    const s = clamp(1 - behind.dz / (SEG_LEN * 14), 0.3, 1);
    const cx = mx + clamp((behind.car.x - player.x) * 60, -90, 90);
    const cw = 46 * s + 10;
    const chh = 26 * s + 6;
    ctx.fillStyle = behind.car.color;
    ctx.beginPath();
    ctx.roundRect(cx - cw / 2, my - 6 * s, cw, chh, 4);
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.font = `bold ${Math.max(9, Math.round(12 * s))}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(behind.car.number, cx, my + 14 * s);
  } else {
    ctx.fillStyle = 'rgba(255, 154, 82, 0.5)';
    ctx.fillRect(mx - mw / 2 + 5, my - 8, mw - 10, 3);
  }
  ctx.restore();

  // Side mirrors: a sliver of road at the A-pillar bases.
  for (const side of [-1, 1]) {
    const sx = side < 0 ? 150 : VIEW_W - 150;
    ctx.fillStyle = '#14161d';
    ctx.beginPath();
    ctx.roundRect(sx - 42, 520, 84, 44, 8);
    ctx.fill();
    ctx.strokeStyle = '#3a4152';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#1c2733';
    ctx.beginPath();
    ctx.roundRect(sx - 36, 526, 72, 32, 6);
    ctx.fill();
    ctx.fillStyle = '#2c2f36';
    ctx.fillRect(sx - 20, 528, 40, 28);
  }

  // Dashboard: curved top, warm trim line, air vents.
  const dashG = ctx.createLinearGradient(0, 545, 0, VIEW_H);
  dashG.addColorStop(0, PALETTE.dashTop);
  dashG.addColorStop(1, PALETTE.dash);
  ctx.fillStyle = dashG;
  ctx.beginPath();
  ctx.moveTo(0, VIEW_H);
  ctx.lineTo(0, 600);
  ctx.quadraticCurveTo(VIEW_W / 2, 545, VIEW_W, 600);
  ctx.lineTo(VIEW_W, VIEW_H);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = PALETTE.dashTrim;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 600);
  ctx.quadraticCurveTo(VIEW_W / 2, 545, VIEW_W, 600);
  ctx.stroke();
  for (const vx of [120, 210, 1070, 1160]) {
    ctx.fillStyle = '#0d0f14';
    ctx.beginPath();
    ctx.roundRect(vx - 32, 612, 64, 16, 6);
    ctx.fill();
    ctx.strokeStyle = '#3a4152';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Gauges: tach left, speedo right.
  drawGauge(ctx, 300, 648, 62, rpmFrac, 'RPM x1000', ['0', '2', '4', '6', '8'], 0.75);
  drawGauge(ctx, 980, 648, 62, speedPct, 'km/h', ['0', '80', '160', '240', '320'], null);
  // Digital gear inside the tach (the speedo needle + HUD carry the speed).
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(`D${gear}`, 300, 648 + 16);

  // Boost bar on the dash, clear of the steering wheel.
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(400, 700, 100, 10);
  ctx.fillStyle = player.boosting ? PALETTE.boost : '#ffd166';
  ctx.fillRect(400, 700, 100 * clamp(view.boostFill ?? 0.45, 0, 1), 10);
  ctx.fillStyle = '#e8e4d2';
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(player.boosting ? 'BOOST!' : 'BOOST', 450, 692);

  // Steering wheel: turns with the steering input.
  ctx.save();
  ctx.translate(VIEW_W / 2, 660);
  ctx.rotate(steer * 0.5);
  ctx.strokeStyle = PALETTE.wheel;
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.arc(0, 0, 105, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = PALETTE.wheelTrim;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 97, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = PALETTE.wheel;
  ctx.lineWidth = 14;
  for (const a of [Math.PI / 2, (Math.PI * 7) / 6, (Math.PI * 11) / 6]) {
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 28, Math.sin(a) * 28);
    ctx.lineTo(Math.cos(a) * 100, Math.sin(a) * 100);
    ctx.stroke();
  }
  const hubG = ctx.createRadialGradient(-8, -10, 4, 0, 0, 34);
  hubG.addColorStop(0, '#2e3442');
  hubG.addColorStop(1, '#14161d');
  ctx.fillStyle = hubG;
  ctx.beginPath();
  ctx.arc(0, 0, 32, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PALETTE.wheelTrim;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Render the whole race view. `view` carries camera, shake and particles. */
export function renderRace(ctx, world, view, tSec) {
  const { track, cars, player } = world;
  const speedPct = player.speed / MAX_SPEED;
  const depth = CAM_DEPTH * (view.fov ?? 1) * (player.boosting ? 1.1 : 1);
  const shake = view.shake * 7;
  const shX = shake ? (Math.sin(tSec * 61) + Math.sin(tSec * 47)) * shake * 0.5 : 0;
  const shY = shake ? (Math.cos(tSec * 53) + Math.sin(tSec * 59)) * shake * 0.5 : 0;
  // Cockpit camera: low and forward, at the driver's eyes instead of behind
  // the car — the same road render, a different point of view.
  const camHeight = view.cockpit ? CAM_HEIGHT * 0.42 : CAM_HEIGHT;

  ctx.save();
  ctx.translate(shX, shY);

  // Sky, sun, clouds, birds.
  // The camera position wraps at the lap length; the cars' z keeps growing
  // for lap counting, so the render always uses the wrapped position.
  const camPos = ((world.position % track.length) + track.length) % track.length;
  const baseSeg = segmentAt(track, camPos);
  drawSky(ctx, tSec, speedPct, baseSeg.curve);

  // --- Road projection ---
  const basePercent = (camPos % SEG_LEN) / SEG_LEN;
  const playerSeg = segmentAt(track, camPos + (CAM_HEIGHT * CAM_DEPTH));
  const playerPercent = ((camPos + CAM_HEIGHT * CAM_DEPTH) % SEG_LEN) / SEG_LEN;
  const playerY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPercent);
  let maxY = VIEW_H;
  let x = 0;
  let dx = -(baseSeg.curve * basePercent);

  // Clear per-frame car buckets.
  for (const s of track.segments) s.cars.length = 0;
  for (const car of cars) {
    if (car === player) continue;
    const seg = segmentAt(track, car.z);
    seg.cars.push(car);
  }

  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = track.segments[(baseSeg.index + n) % track.count];
    seg.looped = seg.index < baseSeg.index;
    seg.fog = fogAlpha(n / DRAW_DIST);
    seg.clip = maxY;
    const camZ = camPos - (seg.looped ? track.length : 0);
    project(seg.p1, player.x * ROAD_W - x, playerY + camHeight, camZ, depth);
    project(seg.p2, player.x * ROAD_W - x - dx, playerY + camHeight, camZ, depth);
    x += dx;
    dx += seg.curve;
    if (seg.p1.camera.z <= depth || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    renderSegment(ctx, seg, seg.p1.screen.x, seg.p1.screen.y, seg.p1.screen.w, seg.p2.screen.x, seg.p2.screen.y, seg.p2.screen.w, seg.fog);
    maxY = seg.p1.screen.y;
  }

  // --- Sprites and rival cars, back to front ---
  for (let n = DRAW_DIST - 1; n > 0; n--) {
    const seg = track.segments[(baseSeg.index + n) % track.count];
    for (const sprite of seg.sprites) {
      const scale = seg.p1.screen.scale;
      const destX = seg.p1.screen.x + scale * sprite.offset * ROAD_W * (VIEW_W / 2);
      const destY = seg.p1.screen.y;
      drawSprite(ctx, sprite, seg, tSec, scale, destX, destY, seg.clip);
    }
    for (const car of seg.cars) {
      const scale = seg.p1.screen.scale;
      const destX = seg.p1.screen.x + scale * car.x * ROAD_W * (VIEW_W / 2);
      const destY = seg.p1.screen.y;
      const w = scale * 700 * (VIEW_W / 2);
      if (w < 3 || destY > seg.clip + 4) continue;
      drawCarRear(ctx, car, destX, destY, w, tSec, { braking: car.speed < 100 });
    }
  }

  // --- The player's car (chase view only; in the cockpit you are inside it) ---
  if (!view.cockpit) {
    const steer = view.steerVis;
    const bounce = player.offRoad ? Math.sin(tSec * 34) * 2.2 : Math.sin(tSec * 8) * 0.8;
    const carW = 300;
    const carX = VIEW_W / 2 + steer * 26;
    const carY = VIEW_H - 92;
    // Boost glow: a cyan pool of light under the car while the pad fires.
    if (player.boosting) {
      const glow = ctx.createRadialGradient(carX, carY + 34, 8, carX, carY + 34, 280);
      glow.addColorStop(0, 'rgba(34, 211, 238, 0.55)');
      glow.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.ellipse(carX, carY + 34, 280, 64, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    drawCarRear(ctx, player, carX, carY, carW, tSec, {
      tilt: steer * 0.05,
      bounce,
      braking: view.braking,
      boosting: player.boosting,
    });
  }

  drawParticles(ctx, view.particles);
  drawSpeedLines(ctx, speedPct, tSec);

  // --- Cockpit interior over the road ---
  if (view.cockpit) drawCockpit(ctx, world, view, tSec, speedPct);

  ctx.restore();
  return { speedPct };
}
