// Teluk Senja Grand Prix — the interface: HUD, countdown lights, title
// screen with car choice, pause and results. The HUD stays at the edges so
// the road is never covered.

import { VIEW_W, VIEW_H, TOTAL_LAPS, PLAYER_CARS, PALETTE, fmtTime, kmh, ordinal, MAX_SPEED } from './config.js';
import { drawCarRear } from './render.js';
import { segmentAt } from './track.js';
import { raceDistance } from './physics.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNT = 'count';
export const SCREEN_RACE = 'race';
export const SCREEN_PAUSE = 'pause';
export const SCREEN_RESULTS = 'results';

/** Minimap outline: sample the road's lateral drift once per track. */
export function buildMinimap(track) {
  const pts = [];
  let x = 0;
  let dx = 0;
  let minX = 0;
  let maxX = 0;
  for (let i = 0; i < track.count; i += 8) {
    const seg = track.segments[i];
    pts.push({ x, z: seg.index });
    x += dx;
    dx += seg.curve * 8;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  }
  const span = Math.max(1, maxX - minX);
  return pts.map((p) => ({ x: (p.x - minX) / span, t: p.z / track.count }));
}

function panel(ctx, x, y, w, h, alpha = 0.72) {
  ctx.fillStyle = `rgba(16, 14, 28, ${alpha})`;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 209, 102, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

/** The in-race HUD: lap, position, speed, boost, minimap, lap times. */
export function drawHud(ctx, world, view, tSec) {
  const { player, track } = world;
  const place = view.place;
  const speed = kmh(player.speed);

  // Top-left: lap + current section of the track.
  const seg = segmentAt(track, world.position);
  panel(ctx, 16, 14, 210, 64);
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`LAP ${Math.min(player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 30, 44);
  ctx.fillStyle = '#e8e4d2';
  ctx.font = '15px sans-serif';
  ctx.fillText(`TELUK SENJA · ${seg.name}`, 30, 66);

  // Top-centre: live position + gap to the leader.
  panel(ctx, VIEW_W / 2 - 90, 14, 180, 84);
  ctx.fillStyle = place === 1 ? '#ffd166' : '#ffffff';
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(ordinal(place), VIEW_W / 2, 46);
  ctx.fillStyle = '#e8e4d2';
  ctx.font = '13px sans-serif';
  ctx.fillText(`POSITION · OF ${world.cars.length}`, VIEW_W / 2, 66);
  // Gap in seconds to the leader — or to 2nd when leading — live. At (near-)
  // standstill a seconds gap is meaningless (it would read +1200.0s on the
  // grid), so show a dash until the car is rolling.
  const myDist = raceDistance(player, track);
  let gapText;
  if (player.speed < MAX_SPEED * 0.02) {
    gapText = place === 1 ? 'LEADING' : 'GAP —';
  } else if (place === 1) {
    let second = -Infinity;
    for (const car of world.cars) {
      if (car === player) continue;
      second = Math.max(second, raceDistance(car, track));
    }
    gapText = second > -Infinity
      ? `LEADING · +${((myDist - second) / Math.max(player.speed, 1)).toFixed(1)}s`
      : 'LEADING';
  } else {
    let leader = myDist;
    for (const car of world.cars) {
      if (car === player) continue;
      leader = Math.max(leader, raceDistance(car, track));
    }
    gapText = `GAP TO LEADER +${((leader - myDist) / Math.max(player.speed, 1)).toFixed(1)}s`;
  }
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(gapText, VIEW_W / 2, 86);

  // Top-right: speed + boost meter.
  panel(ctx, VIEW_W - 226, 14, 210, 64);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`${speed}`, VIEW_W - 66, 46);
  ctx.fillStyle = '#e8e4d2';
  ctx.font = '15px sans-serif';
  ctx.fillText('km/h', VIEW_W - 30, 46);
  const boostW = 180;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(VIEW_W - 211, 56, boostW, 8);
  ctx.fillStyle = player.boosting ? PALETTE.boost : '#ffd166';
  ctx.fillRect(VIEW_W - 211, 56, boostW * view.boostFill, 8);
  ctx.fillStyle = player.boosting ? PALETTE.boostGlow : '#ffd166';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(player.boosting ? 'BOOST!' : player.drafting ? 'SLIPSTREAM' : 'BOOST READY', VIEW_W - 211, 76);

  // Bottom-left: minimap with the cars as dots.
  const mm = view.minimap;
  const mw = 190;
  const mh = 110;
  const mx = 16;
  const my = VIEW_H - mh - 16;
  panel(ctx, mx, my, mw, mh, 0.66);
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('TRACK MAP', mx + 10, my + 16);
  ctx.strokeStyle = 'rgba(232, 228, 210, 0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < mm.length; i++) {
    const px = mx + 14 + mm[i].x * (mw - 28);
    const py = my + 28 + mm[i].t * (mh - 40);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();
  for (const car of world.cars) {
    const frac = (((car.z % track.length) + track.length) % track.length) / track.length;
    const idx = Math.floor(frac * mm.length) % mm.length;
    const px = mx + 14 + mm[idx].x * (mw - 28);
    const py = my + 28 + mm[idx].t * (mh - 40);
    ctx.fillStyle = car === player ? '#ffffff' : car.color;
    ctx.beginPath();
    ctx.arc(px, py, car === player ? 5 : 4, 0, Math.PI * 2);
    ctx.fill();
    if (car === player) {
      ctx.strokeStyle = '#ff5a2a';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Bottom-right: lap times.
  panel(ctx, VIEW_W - 226, VIEW_H - 92, 210, 76);
  ctx.font = '13px sans-serif';
  ctx.textAlign = 'left';
  const rows = [
    ['CURRENT', fmtTime(world.raceMs - player.lapStartMs)],
    ['LAST', fmtTime(player.lapTimes[player.lapTimes.length - 1])],
    ['BEST', fmtTime(player.bestLapMs)],
  ];
  rows.forEach(([label, value], i) => {
    ctx.fillStyle = '#ffd166';
    ctx.fillText(label, VIEW_W - 212, VIEW_H - 68 + i * 22);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'right';
    ctx.fillText(value, VIEW_W - 30, VIEW_H - 68 + i * 22);
    ctx.textAlign = 'left';
  });

  // Centre flash (LAP 2, FINAL LAP, FINISH!).
  if (world.flash && tSec < world.flashUntil) {
    ctx.font = 'bold 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillText(world.flash, VIEW_W / 2 + 3, 203);
    ctx.fillStyle = '#ffd166';
    ctx.fillText(world.flash, VIEW_W / 2, 200);
  }

  // Camera toggle: cockpit view (C) or chase view.
  const cbX = VIEW_W - 226;
  const cbY = 86;
  const cbW = 210;
  const cbH = 34;
  ctx.fillStyle = view.cockpit ? 'rgba(255, 90, 42, 0.9)' : 'rgba(16, 14, 28, 0.72)';
  ctx.beginPath();
  ctx.roundRect(cbX, cbY, cbW, cbH, 9);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 209, 102, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 15px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(view.cockpit ? 'CHASE VIEW [C]' : 'COCKPIT VIEW [C]', cbX + cbW / 2, cbY + 23);
  return [{ id: 'cockpit', x: cbX, y: cbY, w: cbW, h: cbH }];
}

/** Countdown lights: three dots, then GO. */
export function drawCountdown(ctx, world) {
  const n = Math.ceil(world.countdownMs / 1000);
  const cx = VIEW_W / 2;
  const cy = VIEW_H * 0.34;
  ctx.fillStyle = 'rgba(16, 14, 28, 0.66)';
  ctx.beginPath();
  ctx.roundRect(cx - 150, cy - 56, 300, 112, 16);
  ctx.fill();
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < n ? '#ff2d2d' : 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.arc(cx - 84 + i * 84, cy, 30, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(n > 0 ? 'GET READY' : 'GO!', cx, cy + 92);
}

/** Title screen: pick a car, then start. Drawn over the live road. */
export function drawTitle(ctx, view, tSec) {
  ctx.fillStyle = 'rgba(20, 10, 40, 0.45)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 64px sans-serif';
  ctx.fillText('TELUK SENJA', VIEW_W / 2, 108);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText('GRAND PRIX', VIEW_W / 2, 148);
  ctx.fillStyle = '#e8e4d2';
  ctx.font = '18px sans-serif';
  ctx.fillText('A sunset bay race · 3 laps · 6 drivers · boost pads · slipstream · cockpit view (C)', VIEW_W / 2, 182);

  // Car cards.
  const cards = [];
  const cw = 250;
  const ch = 210;
  const gap = 30;
  const total = PLAYER_CARS.length * cw + (PLAYER_CARS.length - 1) * gap;
  const x0 = (VIEW_W - total) / 2;
  PLAYER_CARS.forEach((car, i) => {
    const x = x0 + i * (cw + gap);
    const y = 220;
    const selected = view.carIndex === i;
    ctx.fillStyle = selected ? 'rgba(255, 209, 102, 0.92)' : 'rgba(16, 14, 28, 0.82)';
    ctx.beginPath();
    ctx.roundRect(x, y, cw, ch, 14);
    ctx.fill();
    ctx.strokeStyle = selected ? '#ff5a2a' : 'rgba(255,255,255,0.3)';
    ctx.lineWidth = selected ? 4 : 1.5;
    ctx.stroke();
    drawCarRear(ctx, { ...car, color: car.body }, x + cw / 2, y + 96, 150, tSec, {});
    ctx.fillStyle = selected ? '#1f2937' : '#ffffff';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(`${i + 1} · ${car.name} #${car.number}`, x + cw / 2, y + 148);
    ctx.fillStyle = selected ? '#4b3621' : '#e8e4d2';
    ctx.font = '13px sans-serif';
    ctx.fillText(car.blurb, x + cw / 2, y + 176, cw - 20);
    cards.push({ id: `car-${i}`, x, y, w: cw, h: ch });
  });

  // Start button.
  const bw = 320;
  const bh = 64;
  const bx = VIEW_W / 2 - bw / 2;
  const by = 480;
  ctx.fillStyle = '#ff5a2a';
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 12);
  ctx.fill();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('START RACE', VIEW_W / 2, by + 42);
  cards.push({ id: 'start', x: bx, y: by, w: bw, h: bh });

  // Sound toggle.
  const sw = 200;
  const sh = 40;
  const sx = VIEW_W / 2 - sw / 2;
  const sy = 560;
  ctx.fillStyle = 'rgba(16, 14, 28, 0.82)';
  ctx.beginPath();
  ctx.roundRect(sx, sy, sw, sh, 10);
  ctx.fill();
  ctx.fillStyle = '#e8e4d2';
  ctx.font = '16px sans-serif';
  ctx.fillText(view.soundOn ? 'SOUND: ON (M)' : 'SOUND: OFF (M)', VIEW_W / 2, sy + 26);
  cards.push({ id: 'sound', x: sx, y: sy, w: sw, h: sh });

  ctx.fillStyle = '#e8e4d2';
  ctx.font = '15px sans-serif';
  ctx.fillText('Arrows / WASD drive · Space brake · P pause · R restart · 1/2/3 pick a car · Enter start · C cockpit view', VIEW_W / 2, 636);
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('NEW: in-car cockpit view — press C anytime while racing, or tap COCKPIT VIEW', VIEW_W / 2, 664);
  return cards;
}

/** Pause overlay. */
export function drawPause(ctx) {
  ctx.fillStyle = 'rgba(10, 8, 24, 0.6)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 56px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2 - 20);
  ctx.fillStyle = '#e8e4d2';
  ctx.font = '20px sans-serif';
  ctx.fillText('P resume · R restart · Enter resume', VIEW_W / 2, VIEW_H / 2 + 24);
}

/** Results: the table and the story of the race. */
export function drawResults(ctx, results, tSec) {
  ctx.fillStyle = 'rgba(10, 8, 24, 0.72)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = results.playerWon ? '#ffd166' : '#ffffff';
  ctx.font = 'bold 54px sans-serif';
  ctx.fillText(results.playerWon ? 'YOU WIN THE BAY!' : 'RACE COMPLETE', VIEW_W / 2, 96);
  ctx.fillStyle = '#e8e4d2';
  ctx.font = '19px sans-serif';
  ctx.fillText(results.story, VIEW_W / 2, 134);

  const tw = 640;
  const tx = VIEW_W / 2 - tw / 2;
  const ty = 170;
  ctx.fillStyle = 'rgba(16, 14, 28, 0.9)';
  ctx.beginPath();
  ctx.roundRect(tx, ty, tw, 300, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 209, 102, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('POS', tx + 24, ty + 34);
  ctx.fillText('DRIVER', tx + 90, ty + 34);
  ctx.fillText('TOTAL', tx + 330, ty + 34);
  ctx.fillText('BEST LAP', tx + 450, ty + 34);
  ctx.fillText('TOP SPEED', tx + 540, ty + 34);
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.beginPath();
  ctx.moveTo(tx + 24, ty + 48);
  ctx.lineTo(tx + tw - 24, ty + 48);
  ctx.stroke();
  results.rows.forEach((row, i) => {
    const y = ty + 82 + i * 42;
    const isPlayer = i === results.playerPlace - 1;
    ctx.font = isPlayer ? 'bold 19px sans-serif' : '19px sans-serif';
    ctx.fillStyle = isPlayer ? '#ffd166' : '#ffffff';
    ctx.fillText(`${i + 1}${['st', 'nd', 'rd', 'th', 'th'][i] ?? 'th'}`, tx + 24, y);
    ctx.fillStyle = row.color;
    ctx.beginPath();
    ctx.arc(tx + 78, y - 6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isPlayer ? '#ffd166' : '#ffffff';
    ctx.fillText(`${row.name} #${row.number}`, tx + 96, y);
    ctx.fillText(row.total == null ? '+1 LAP' : fmtTime(row.total), tx + 330, y);
    ctx.fillText(fmtTime(row.bestLap), tx + 450, y);
    ctx.fillText(`${row.topSpeed} km/h`, tx + 540, y);
  });

  const bw = 320;
  const bh = 60;
  const bx = VIEW_W / 2 - bw / 2;
  const by = 520;
  ctx.fillStyle = '#ff5a2a';
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 12);
  ctx.fill();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('RACE AGAIN', VIEW_W / 2, by + 39);
  return [{ id: 'again', x: bx, y: by, w: bw, h: bh }];
}
