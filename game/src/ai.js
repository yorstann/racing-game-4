// Teluk Senja Grand Prix — the rivals: five AI drivers that race the road,
// brake for corners, change lanes to overtake and stay close to the player
// (rubber-banding) so the field is a fight for the whole race.

import { MAX_SPEED, SEG_LEN } from './config.js';
import { segmentAt } from './track.js';
import { raceDistance } from './physics.js';

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

/** A rival's pace target: skill, corner ahead, and how far it is from you. */
export function rivalTargetSpeed(car, track, playerDist, raceMs, rng) {
  const seg = segmentAt(track, car.z + SEG_LEN * 14);
  const ahead = segmentAt(track, car.z + SEG_LEN * 40);
  // Brake early for the corner ahead: sharper curve, earlier and harder.
  const corner = Math.max(Math.abs(seg.curve), Math.abs(ahead.curve));
  const cornerCap = MAX_SPEED * (1 - corner * 0.085);
  // Rubber-band: a rival behind you speeds up, one ahead eases off, so the
  // pack never strings out into a procession.
  const gap = raceDistance(car, track) - playerDist;
  const band = clamp(-gap / (track.length * 0.06), -0.12, 0.14);
  // A little per-driver wobble so no two rivals drive identically.
  const wobble = Math.sin(raceMs / 3400 + car.z * 0.00013) * 0.03;
  return clamp(
    MAX_SPEED * car.topMul * car.skill * (1 + band + wobble),
    MAX_SPEED * 0.45,
    cornerCap,
  );
}

/** Steer one rival for a step: hold a racing line, dodge slower cars ahead. */
export function driveRival(car, dt, track, player, others, raceMs, rng) {
  const seg = segmentAt(track, car.z + SEG_LEN * 6);
  // Racing line: drift to the inside of the corner ahead.
  const look = segmentAt(track, car.z + SEG_LEN * 22);
  const line = clamp(-look.curve * 0.16, -0.55, 0.55);
  let targetX = line + Math.sin(car.z * 0.0004 + car.number) * 0.12;
  // Overtake: if a slower car is right ahead, pick the clear side.
  for (const other of others) {
    if (other === car || other.finished) continue;
    const dz = other.z - car.z;
    if (dz > 0 && dz < SEG_LEN * 10 && Math.abs(other.x - car.x) < 0.7) {
      targetX = other.x > 0 ? -0.6 : 0.6;
    }
  }
  // Never run the player off the road on purpose; give room.
  if (player && Math.abs(player.z - car.z) < SEG_LEN * 6 && Math.abs(player.x - targetX) < 0.55) {
    targetX = player.x > 0 ? targetX - 0.5 : targetX + 0.5;
  }
  const steer = clamp(targetX - car.x, -1, 1);
  car.x += steer * dt * 1.9;

  const target = rivalTargetSpeed(car, track, raceDistance(player, track), raceMs, rng);
  const accel = MAX_SPEED * 0.5 * car.accelMul;
  if (car.speed < target) car.speed = Math.min(target, car.speed + accel * dt);
  else car.speed = Math.max(target, car.speed - MAX_SPEED * 0.6 * dt);

  car.offRoad = Math.abs(car.x) > 1;
  if (car.offRoad) car.speed = Math.min(car.speed, MAX_SPEED * 0.5);
  car.z += car.speed * dt;
  return seg;
}
