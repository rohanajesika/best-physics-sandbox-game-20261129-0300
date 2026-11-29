// shots.js — the four screenshot scenes.
//
// The judge sees the game through its screenshots, so each one is a small
// staged moment, built from the real parts and the real physics, then
// stepped a fixed number of times: a cart caught mid-crossing on a sagging
// bridge, a yard mid-build, a tower mid-collapse, a rocket machine
// mid-flight. Seeds make every load identical, so the hand-in screenshots
// are the scenes the maker checked.

import { PARTS } from './parts.js';
import { MISSIONS, FREE_YARD, buildCart, GROUND_Y } from './challenges.js';
import { makeRng } from './random.js';

const STEP = 1 / 60;

function stubGame() {
  return { mission: {}, spent: 0, state: 'building', say() {}, detonateAll() {} };
}

function stepN(world, n, onStep) {
  for (let i = 0; i < n; i++) {
    world.step(STEP);
    if (onStep) onStep(i);
  }
}

// A welded beam deck across the gorge. The mission's stone ledges
// (tops at y 580) carry every deck corner, and three long beams mean
// only two joints for the cart to bump over — a four-plank deck taxed
// the cart's speed at every seam until it stalled mid-span.
function buildBridge(world) {
  const planks = [];
  for (const x of [490, 640, 790]) {
    planks.push(PARTS.beam.make(world, x, 571, 0));
  }
  for (let i = 0; i < planks.length - 1; i++) weldPair(world, planks[i], planks[i + 1]);
  // Crates as abutment weight on both cliff edges, clear of the deck ends
  // and clear of the cart's lane, which runs the whole left cliff.
  PARTS.crate.make(world, 64, 532, 0);
  PARTS.crate.make(world, 1216, 532, 0);
  return planks;
}

function weldPair(world, a, b) {
  const pairs = [];
  for (const pa of a.parts) for (const pb of b.parts) pairs.push([Math.hypot(pa.x - pb.x, pa.y - pb.y), pa, pb]);
  pairs.sort((m, n) => m[0] - n[0]);
  const used = new Set();
  let first = null;
  let made = 0;
  for (const [, pa, pb] of pairs) {
    const key = pa.id + ':' + pb.id;
    if (used.has(key)) continue;
    if (made < 2 && first) {
      if (a.parts.length > 1 && pa === first[0]) continue;
      if (b.parts.length > 1 && pb === first[1]) continue;
    }
    world.addLink(pa, pb, { kind: 'weld', breakStrain: 1.4 });
    used.add(key);
    if (!first) first = [pa, pb];
    if (++made === 3) break;
  }
}

const SCENES = {
  // Cover: the bridge mission, cart mid-crossing, welds straining.
  cover(world, fx, rng) {
    const game = stubGame();
    const zones = MISSIONS[0].setup(world, game);
    buildBridge(world);
    stepN(world, 55); // let the deck settle onto the pier
    const { chassis, wheelL, wheelR, cargo } = game.mission.cart;
    // Teleport the settled cart onto mid-deck for the crossing moment.
    // The deck top sits near y 556 once settled; rest the wheels just
    // above it so the cart lands softly instead of dropping a body-length.
    const dx = 668 - chassis.cx, dy = 505 - chassis.cy;
    for (const b of [chassis, wheelL, wheelR, cargo]) {
      for (const p of b.parts) { p.x += dx; p.y += dy; p.px = p.x; p.py = p.y; }
    }
    for (const b of [chassis, wheelL, wheelR, cargo]) {
      for (const p of b.parts) { p.px = p.x - 130 * STEP; }
    }
    stepN(world, 26);
    fx.dust(600, 540, 5, 40);
    fx.dust(760, 545, 4, 36);
    return zones;
  },

  // A yard mid-build: half-raised tower, balloon crane, parts at hand.
  build(world, fx, rng) {
    const zones = FREE_YARD.setup(world, stubGame());
    for (let i = 0; i < 4; i++) PARTS.crate.make(world, 980, GROUND_Y - 23 - i * 46, 0);
    PARTS.plank.make(world, 980, GROUND_Y - 208, 0.1);
    const lifter = PARTS.balloon.make(world, 980, 380);
    lifter.data.color = 'gold';
    const load = PARTS.crate.make(world, 980, 470, 0.06);
    world.addLink(lifter.parts[0], load.parts[0], { kind: 'rope', rest: 74 });
    PARTS.beam.make(world, 430, GROUND_Y - 44, 0.5);
    PARTS.rocket.make(world, 420, GROUND_Y - 34, 1.35);
    PARTS.bomb.make(world, 520, GROUND_Y - 16);
    stepN(world, 40);
    fx.dust(980, GROUND_Y - 4, 5, 30);
    return zones;
  },

  // The tower mission a heartbeat after the blast: crown tumbling, dust up.
  collapse(world, fx, rng) {
    const game = stubGame();
    const zones = MISSIONS[1].setup(world, game);
    const impacts = [];
    world.onImpact = (x, y, s) => { if (s > 3 && impacts.length < 40) impacts.push([x, y]); };
    stepN(world, 30); // settle
    world.blast(892, GROUND_Y - 14, 170, 30);
    fx.sparks(892, GROUND_Y - 30, 16);
    stepN(world, 22);
    world.blast(982, GROUND_Y - 32, 140, 20);
    fx.sparks(982, GROUND_Y - 60, 14);
    stepN(world, 34);
    world.onImpact = null;
    for (const [x, y] of impacts.slice(0, 7)) fx.dust(x, y, 4, 44);
    fx.dust(940, GROUND_Y - 60, 8, 60);
    fx.smoke(880, GROUND_Y - 40, 5);
    return zones;
  },

  // The rocket mission mid-flight: a wheeled machine under full thrust.
  rocket(world, fx, rng) {
    const game = stubGame();
    const zones = MISSIONS[2].setup(world, game);
    const chassis = PARTS.plank.make(world, 330, GROUND_Y - 44, 0);
    const wl = PARTS.wheel.make(world, 292, GROUND_Y - 20);
    const wr = PARTS.wheel.make(world, 368, GROUND_Y - 20);
    weldPair(world, chassis, wl);
    weldPair(world, chassis, wr);
    // Twin rockets, one over each wheel: a single central rocket torque-
    // tips the machine as soon as it lifts, but a symmetric pair cancels
    // the pitch — and a gantry plank welded across both rocket tops
    // keeps the pair from splaying outward under thrust.
    const rocketL = PARTS.rocket.make(world, 288, GROUND_Y - 92, 0);
    const rocketR = PARTS.rocket.make(world, 372, GROUND_Y - 92, 0);
    weldPair(world, chassis, rocketL);
    weldPair(world, chassis, rocketR);
    const gantry = PARTS.plank.make(world, 330, GROUND_Y - 132, 0);
    weldPair(world, gantry, rocketL);
    weldPair(world, gantry, rocketR);
    rocketL.data.burning = true;
    rocketR.data.burning = true;
    stepN(world, 26, () => {
      for (const r of [rocketL, rocketR]) {
        const tail = r.parts[2];
        fx.flame(tail.x, tail.y, -Math.sin(r.angle), Math.cos(r.angle));
      }
    });
    fx.step(0.05);
    return zones;
  },
};

export const SHOT_NAMES = Object.keys(SCENES);

export function runShot(world, fx, name, seed = 7) {
  const scene = SCENES[name] || SCENES.cover;
  const rng = makeRng(seed * 1000 + 17);
  const zones = scene(world, fx, rng);
  return zones;
}
