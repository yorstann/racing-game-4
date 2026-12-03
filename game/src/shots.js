// Teluk Senja Grand Prix — staged scenes for the screenshots. Each one runs
// the real race forward with the autopilot from a fixed seed, so the frame is
// what a real race looks like, and the same seed always gives the same frame.

import { SEG_LEN, MAX_SPEED, PLAYER_CARS } from './config.js';
import { buildTrack } from './track.js';
import { createWorld, stepWorld, autopilotInput, STEP } from './world.js';
import { buildResults } from './race.js';
import { SCREEN_TITLE, SCREEN_RACE, SCREEN_RESULTS } from './hud.js';

/** Run the autopilot forward `seconds` of race time (countdown included). */
function fastForward(world, seconds, pace = 1) {
  const events = [];
  const steps = Math.ceil(seconds / STEP);
  for (let i = 0; i < steps; i++) {
    stepWorld(world, autopilotInput(world, pace), STEP, events);
    if (world.raceOver) break;
  }
  return events;
}

/** Distance along the lap where the named section starts. */
function sectionStart(track, name) {
  for (const seg of track.segments) {
    if (seg.name === name) return seg.index * SEG_LEN;
  }
  return 0;
}

/**
 * Set up the named scene and return the world, screen and camera hints.
 * Scenes: cover (mid-pack on the beach straight), hairpin (the Kail hook),
 * boost (the boost straight at full speed), finish (the results table),
 * cockpit (the in-car view, mid-pack on the beach straight).
 */
export function stageShot(name, seed, carIndex = 0) {
  const track = buildTrack(seed);
  const world = createWorld(track, seed, PLAYER_CARS[carIndex] ?? PLAYER_CARS[0]);
  if (name === 'cover') {
    // 6 seconds in at a cruising pace: still on the beach straight, so the
    // road runs straight into the sunset bay and the whole pack stays in
    // frame (at 12 s the field is in the left-bending Kail hairpin and the
    // road curve pushes the outer cars out of the picture).
    fastForward(world, 6, 0.65);
    // v4: pull every rival into a tight band ahead of the player so the
    // cover shows 4–5 rival cars + the sunset bay in one frame (the same
    // staging trick the hairpin scene uses), never a bare title screen.
    // The band sits 8–18 segments ahead: close enough to read as a pack,
    // far enough that no rival renders huge and cropped at the frame edge.
    // Lanes are five distinct lines so no rival hides behind another.
    // Kept central: at 12 s the pack is in the left-bending Kail hairpin,
    // so a far-left lane would clip out of the frame.
    const lanes = [-0.25, 0.5, 0.0, 0.7, 0.3];
    world.cars.slice(1).forEach((car, i) => {
      car.z = world.player.z + SEG_LEN * (8 + i * 2.5);
      car.x = lanes[i % lanes.length];
    });
    return { world, screen: SCREEN_RACE, view: { fov: 1.12 } };
  }
  if (name === 'cockpit') {
    // 12 seconds in at a cruising pace: the pack is still together ahead
    // through the windshield — and the slowest rival is pulled back to just
    // behind the player so the rear-view mirror shows a car (same staging
    // trick the hairpin/boost scenes use).
    fastForward(world, 12, 0.65);
    const back = world.cars[world.cars.length - 1];
    back.z = world.player.z - SEG_LEN * 6;
    back.x = world.player.x + 0.3;
    return { world, screen: SCREEN_RACE, view: { fov: 1.05, cockpit: true } };
  }
  if (name === 'hairpin') {
    // Jump the field to the exit of the Kail hairpin and let the autopilot
    // power out of it.
    const z = sectionStart(track, 'KAIT') + 75 * SEG_LEN;
    for (const car of world.cars) car.z = z + (car.z % (SEG_LEN * 2));
    world.position = world.player.z;
    world.running = true;
    world.countdownMs = 0;
    fastForward(world, 1.0);
    return { world, screen: SCREEN_RACE, view: { fov: 1.0 } };
  }
  if (name === 'boost') {
    // Onto the boost straight at speed, flame on, speed lines out.
    const z = sectionStart(track, 'BOOST');
    for (const car of world.cars) {
      car.z = z + (car.z % (SEG_LEN * 5));
      car.speed = MAX_SPEED * 0.85;
    }
    world.position = world.player.z;
    world.running = true;
    world.countdownMs = 0;
    fastForward(world, 2.5);
    return { world, screen: SCREEN_RACE, view: { fov: 1.0 } };
  }
  if (name === 'finish') {
    // A whole race, autopilot at the wheel, to the results table.
    fastForward(world, 400);
    if (!world.raceOver) {
      // The autopilot was still racing: close the race out for the shot.
      world.player.finished = true;
      world.player.finishMs = world.raceMs;
      for (const car of world.cars) {
        if (!car.finished) { car.finished = true; car.finishMs = world.raceMs + 4000; }
      }
      world.raceOver = true;
      world.results = buildResults(world);
    }
    return { world, screen: SCREEN_RESULTS, view: { fov: 1.0 } };
  }
  return { world, screen: SCREEN_TITLE, view: { fov: 1.0 } };
}
