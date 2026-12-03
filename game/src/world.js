// Teluk Senja Grand Prix — the race world: cars, timing, particles and the
// fixed-step advance. Owns the countdown, the finish and the autopilot that
// drives for screenshots and headless playtests.

import { AI_DEFS, MAX_SPEED, SEG_LEN, TOTAL_LAPS } from './config.js';
import { buildTrack, segmentAt } from './track.js';
import { makeRng } from './random.js';
import { makeCar, drivePlayer, bumpCars, raceDistance } from './physics.js';
import { driveRival } from './ai.js';
import { lapCheck, positionOf, buildResults, stepCountdown } from './race.js';

const STEP = 1 / 60;

/** A fresh race: player on the grid, rivals staggered ahead, 3-2-1 to go. */
export function createWorld(track, seed, playerDef) {
  const rng = makeRng(seed);
  const cars = [];
  const grid = [
    { def: playerDef, z: 0, x: -0.45 },
    { def: AI_DEFS[0], z: SEG_LEN * 1.2, x: 0.45 },
    { def: AI_DEFS[1], z: SEG_LEN * 2.4, x: -0.45 },
    { def: AI_DEFS[2], z: SEG_LEN * 3.6, x: 0.45 },
    { def: AI_DEFS[3], z: SEG_LEN * 4.8, x: -0.45 },
    { def: AI_DEFS[4], z: SEG_LEN * 6.0, x: 0.45 },
  ];
  for (const slot of grid) {
    const car = makeCar(slot.def, slot.z, slot.x);
    car.prevFrac = 0;
    car.topSpeedKmh = 0;
    cars.push(car);
  }
  const player = cars[0];
  const state = {
    track, cars, player, rng,
    playerDef,
    position: 0, // player z along the lap (camera follows this)
    timeMs: 0, raceMs: 0,
    running: false, countdownMs: 3600,
    raceOver: false, results: null,
    particles: [], shake: 0, flash: null, flashUntil: 0,
    lastLapShown: 1, overtakesSeen: 0, lastPlace: 6,
  };
  return state;
}

/** Spawn dust / spray particles behind the player car (screen space). */
function spawnParticles(state, kind, n) {
  const cx = 640 + (state.rng.next() - 0.5) * 40;
  const cy = 640;
  for (let i = 0; i < n; i++) {
    state.particles.push({
      x: cx + (state.rng.next() - 0.5) * 90,
      y: cy + (state.rng.next() - 0.5) * 16,
      vx: (state.rng.next() - 0.5) * 40,
      vy: -30 - state.rng.next() * 50,
      life: 0.5 + state.rng.next() * 0.5,
      age: 0,
      size: 3 + state.rng.next() * 6,
      color: kind === 'dust' ? 'rgba(220, 189, 125, 0.8)' : 'rgba(165, 243, 252, 0.9)',
    });
  }
  if (state.particles.length > 120) state.particles.splice(0, state.particles.length - 120);
}

/** Advance the world one fixed step. `input` is the player's controls. */
export function stepWorld(state, input, dt, events) {
  state.timeMs += dt * 1000;
  if (!state.running) {
    const mark = stepCountdown(state, dt);
    if (mark === 'count') events.push('count');
    if (mark === 'go') events.push('go');
    return;
  }
  state.raceMs += dt * 1000;

  const seg = drivePlayer(state.player, input, dt, state.track, state.raceMs, events);
  state.position = state.player.z;
  const kmhNow = Math.round((state.player.speed / MAX_SPEED) * 312);
  if (kmhNow > (state.player.topSpeedKmh ?? 0)) state.player.topSpeedKmh = kmhNow;

  // Slipstream: tucked behind a rival, the air drags you faster.
  for (const other of state.cars) {
    if (other === state.player || other.finished) continue;
    const dz = other.z - state.player.z;
    if (dz > 0 && dz < SEG_LEN * 4 && Math.abs(other.x - state.player.x) < 0.35) {
      state.player.drafting = true;
      state.player.speed = Math.min(state.player.speed + MAX_SPEED * 0.22 * dt, MAX_SPEED * 1.08);
      break;
    }
  }

  // Rivals.
  for (const car of state.cars) {
    if (car === state.player || car.finished) continue;
    driveRival(car, dt, state.track, state.player, state.cars, state.raceMs, state.rng);
    const kmhNow = Math.round((car.speed / MAX_SPEED) * 312);
    if (kmhNow > (car.topSpeedKmh ?? 0)) car.topSpeedKmh = kmhNow;
  }

  // Bumps: player vs rivals sharing the same stretch of road.
  for (const other of state.cars) {
    if (other === state.player || other.finished) continue;
    if (Math.abs(other.z - state.player.z) < SEG_LEN * 0.9) {
      bumpCars(state.player, other, events);
      state.shake = Math.min(1, state.shake + 0.5);
    }
  }

  // Laps and positions.
  for (const car of state.cars) lapCheck(car, state, events);
  const place = positionOf(state, state.player);
  if (place < state.lastPlace) {
    state.player.overtakes += state.lastPlace - place;
    events.push('overtake');
  }
  state.lastPlace = place;

  // Effects.
  if (state.player.boosting) spawnParticles(state, 'spray', 2);
  if (state.player.offRoad && state.player.speed > MAX_SPEED * 0.25) spawnParticles(state, 'dust', 3);
  if (state.player.bumped > 0) state.shake = Math.min(1, state.shake + 0.4);
  state.shake = Math.max(0, state.shake - dt * 1.8);
  for (const p of state.particles) {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
  state.particles = state.particles.filter((p) => p.age < p.life);

  // Race end: the player finished, or everyone finished.
  if (state.player.finished && !state.raceOver) {
    state.raceOver = true;
    state.results = buildResults(state);
    events.push('raceOver');
  }
}

/**
 * Autopilot for screenshots and headless play: full throttle, brake for the
 * corner ahead, hold the racing line, aim for the boost pads. `pace` caps
 * the speed (1 = flat out); a lower pace keeps the autopilot mid-pack, so a
 * staged shot can show rivals ahead of it.
 */
export function autopilotInput(state, pace = 1) {
  const car = state.player;
  const look = segmentAt(state.track, car.z + SEG_LEN * 26);
  const near = segmentAt(state.track, car.z + SEG_LEN * 8);
  const corner = Math.max(Math.abs(look.curve), Math.abs(near.curve));
  // Brake only when too fast for the corner ahead (same cap the AI uses).
  const cornerSpeed = MAX_SPEED * (1 - corner * 0.085);
  const brake = car.speed > cornerSpeed * 1.05;
  const line = -look.curve * 0.18;
  const steer = line > car.x + 0.06 ? 1 : line < car.x - 0.06 ? -1 : 0;
  return { up: !brake && car.speed < MAX_SPEED * pace, down: brake, left: steer < 0, right: steer > 0 };
}

export { STEP };
