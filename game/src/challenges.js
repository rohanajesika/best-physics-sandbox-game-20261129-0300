// challenges.js — Breakwright's three missions, plus the free yard.
//
// Free-play sandboxes are everywhere in this field; missions are the
// difference. Each mission hands the player a physics problem with a
// budget, a clear goal zone and a score: bridge a gorge for a rolling cart,
// bring a tower's crown down, and fly or drive a machine to a flag on a
// plateau. The free yard stays for pure play, pre-loaded with a starter
// stack so the first screen is already alive.

import { PARTS } from './parts.js';

export const GROUND_Y = 680;

function setVelocity(body, vx, vy, dt) {
  for (const p of body.parts) {
    p.px = p.x - vx * dt;
    p.py = p.y - vy * dt;
  }
}

function weld(world, bodyA, bodyB) {
  // Three welds between the nearest particle pairs: two straight struts
  // plus a cross brace, so the joint resists rotation as well as stretch.
  // A one-particle body (a wheel) lends its single particle to all three;
  // that triangle is what makes an axle an axle.
  const pairs = [];
  for (const pa of bodyA.parts) {
    for (const pb of bodyB.parts) {
      pairs.push([Math.hypot(pa.x - pb.x, pa.y - pb.y), pa, pb]);
    }
  }
  pairs.sort((m, n) => m[0] - n[0]);
  const used = new Set();
  let first = null;
  let made = 0;
  for (const [, pa, pb] of pairs) {
    const key = pa.id + ':' + pb.id;
    if (used.has(key)) continue;
    if (made < 2 && first) {
      if (bodyA.parts.length > 1 && pa === first[0]) continue;
      if (bodyB.parts.length > 1 && pb === first[1]) continue;
    }
    world.addLink(pa, pb, { kind: 'weld', breakStrain: 1.4 });
    used.add(key);
    if (!first) first = [pa, pb];
    if (++made === 3) break;
  }
}

// The little test cart the bridge mission rolls across the gorge.
export function buildCart(world, x, y) {
  const chassis = PARTS.plank.make(world, x, y, 0);
  chassis.data.cart = true;
  const wheelL = PARTS.wheel.make(world, x - 38, y + 26);
  const wheelR = PARTS.wheel.make(world, x + 38, y + 26);
  wheelL.data.cart = true;
  wheelR.data.cart = true;
  weld(world, chassis, wheelL);
  weld(world, chassis, wheelR);
  const cargo = PARTS.crate.make(world, x, y - 34, 0);
  cargo.data.cart = true;
  return { chassis, wheelL, wheelR, cargo };
}

export const MISSIONS = [
  {
    id: 'bridge',
    name: 'Bridge the Gap',
    tagline: 'Span the gorge, then roll the cart across.',
    objective: 'Build a bridge over the gorge inside the budget, then press ROLL THE CART. The whole cart must reach the far cliff.',
    budget: 220,
    setup(world, game) {
      world.addSegment(0, 560, 430, 560, 0.9);
      world.addSegment(850, 560, 1280, 560, 0.9);
      // Stone ledges rise from the gorge floor to y 580 — the ruins of
      // an older bridge, one under each deck joint, wide enough that
      // every deck corner finds stone. A deck laid across rests on
      // the ledges and the cliff edges, so no span sags or twists.
      world.addSegment(400, 580, 580, 580, 0.9);
      world.addSegment(630, 580, 730, 580, 0.9);
      world.addSegment(745, 580, 890, 580, 0.9);
      world.addSegment(0, 700, 1280, 700, 0.7);
      world.addSegment(0, 200, 0, 700, 0.5);
      world.addSegment(1280, 200, 1280, 700, 0.5);
      const cart = buildCart(world, 250, 513);
      game.mission = { cart, rolled: false, timer: 0 };
      return [
        { x: 862, y: 470, w: 400, h: 90, color: '#7fe08a', label: 'FAR CLIFF' },
        { x: 442, y: 612, w: 396, h: 80, color: '#e05a4a', label: 'THE GORGE' },
      ];
    },
    actionLabel: 'ROLL THE CART',
    action(world, game) {
      if (game.mission.rolled) return;
      game.mission.rolled = true;
      game.state = 'running';
      const { chassis, wheelL, wheelR, cargo } = game.mission.cart;
      for (const b of [chassis, wheelL, wheelR, cargo]) setVelocity(b, 300, 0, 1 / 60);
      game.say('The cart is rolling. Hold your breath.');
    },
    update(world, game, dt) {
      if (game.state !== 'running') return;
      game.mission.timer += dt;
      const { chassis, cargo } = game.mission.cart;
      const cartParts = [chassis, cargo, game.mission.cart.wheelL, game.mission.cart.wheelR];
      if (cartParts.every((b) => b.cx > 872)) {
        game.win(1000 + Math.max(0, this.budget - game.spent) * 2 - Math.floor(game.mission.timer) * 6);
      } else if (chassis.cy > 648 || cargo.cy > 666) {
        game.lose('The cart is in the gorge. Clear the wreck and build stronger.');
      } else if (game.mission.timer > 40) {
        game.lose('The cart stalled mid-crossing. A nudge of design, then roll again.');
      }
    },
  },
  {
    id: 'tower',
    name: 'Topple the Tower',
    tagline: 'Bring the golden crown down to the ground.',
    objective: 'The crown sits on a tower of crates. Spend the budget on bombs, balls and rockets and bring the crown down to earth.',
    budget: 130,
    setup(world, game) {
      world.addSegment(0, GROUND_Y, 1280, GROUND_Y, 0.9);
      world.addSegment(0, 220, 0, GROUND_Y, 0.5);
      world.addSegment(1280, 220, 1280, GROUND_Y, 0.5);
      const bx = 940;
      const levels = 5;
      for (let i = 0; i < levels; i++) {
        const y = GROUND_Y - 23 - i * 46;
        PARTS.crate.make(world, bx - 48, y, 0);
        PARTS.crate.make(world, bx + 48, y, 0);
        if (i < levels - 1) PARTS.plank.make(world, bx, y - 32, 0);
      }
      const crown = PARTS.block.make(world, bx, GROUND_Y - 23 - levels * 46 - 6, 0);
      crown.data.crown = true;
      crown.material = 'crown';
      game.mission = { crown, timer: 0, startY: crown.cy };
      return [
        { x: 60, y: GROUND_Y - 40, w: 500, h: 34, color: '#7fe08a', label: 'GROUND LEVEL' },
      ];
    },
    actionLabel: 'DETONATE BOMBS',
    action(world, game) {
      game.detonateAll();
    },
    update(world, game, dt) {
      game.mission.timer += dt;
      const crown = game.mission.crown;
      if (crown.cy > GROUND_Y - 44) {
        game.win(800 + Math.max(0, this.budget - game.spent) * 2 - Math.floor(game.mission.timer) * 3);
      }
    },
  },
  {
    id: 'rocket',
    name: 'Rocket to the Flag',
    tagline: 'Build a machine. Reach the flag on the plateau.',
    objective: 'Wheels, planks, balloons, a rocket: build any machine you like and get a part of it into the flag zone on the plateau.',
    budget: 260,
    setup(world, game) {
      world.addSegment(0, GROUND_Y, 900, GROUND_Y, 0.9);
      world.addSegment(900, GROUND_Y, 1030, 486, 0.75);
      world.addSegment(1030, 486, 1280, 486, 0.9);
      world.addSegment(0, 220, 0, GROUND_Y, 0.5);
      world.addSegment(1280, 220, 1280, 486, 0.5);
      const pod = PARTS.crate.make(world, 150, GROUND_Y - 24, 0);
      pod.data.pod = true;
      game.mission = { timer: 0 };
      return [
        { x: 1060, y: 356, w: 190, h: 124, color: '#7fe08a', label: 'FLAG ZONE' },
      ];
    },
    flag: { x: 1150, y: 486 },
    actionLabel: 'IGNITE ROCKETS',
    action(world, game) {
      let lit = 0;
      for (const b of world.bodies) {
        if (b.kind === 'rocket' && b.data.fuel > 0) {
          b.data.burning = true;
          lit++;
        }
      }
      game.state = 'running';
      game.say(lit ? 'Ignition! Watch her climb.' : 'No rockets placed yet. The Rocket tool is on the toolbar.');
    },
    update(world, game, dt) {
      if (game.state !== 'running') return;
      game.mission.timer += dt;
      for (const b of world.bodies) {
        if (b.kind === 'bomb' || b.kind === 'balloon') continue;
        if (b.cx > 1060 && b.cx < 1250 && b.cy > 340 && b.cy < 486) {
          game.win(900 + Math.max(0, this.budget - game.spent) * 2 - Math.floor(game.mission.timer) * 4);
          return;
        }
      }
      if (game.mission.timer > 40) {
        game.lose('The flag still waits. Rebuild, refuel, ignite again.');
      }
    },
  },
];

export const FREE_YARD = {
  id: 'free',
  name: 'Free Yard',
  tagline: 'No budget, no goal. Just physics.',
  objective: 'The whole catalogue is free here. Stack it, link it, blow it up.',
  budget: Infinity,
  setup(world, game) {
    world.addSegment(0, GROUND_Y, 1280, GROUND_Y, 0.9);
    world.addSegment(0, 220, 0, GROUND_Y, 0.5);
    world.addSegment(1280, 220, 1280, GROUND_Y, 0.5);
    world.addSegment(120, GROUND_Y, 330, 560, 0.8); // a starter ramp
    for (let i = 0; i < 3; i++) PARTS.crate.make(world, 900 + i * 6, GROUND_Y - 23 - i * 46, 0);
    PARTS.plank.make(world, 900, GROUND_Y - 162, 0.12);
    PARTS.ball.make(world, 300, 470);
    const balloon = PARTS.balloon.make(world, 620, 430);
    balloon.data.color = 'blue';
    const crate = PARTS.crate.make(world, 620, GROUND_Y - 23, 0);
    world.addLink(balloon.parts[0], crate.parts[0], { kind: 'rope', rest: 210 });
    game.mission = {};
    return [];
  },
  actionLabel: 'DETONATE BOMBS',
  action(world, game) {
    game.detonateAll();
  },
  update() {},
};

export function starsFor(mission, score) {
  if (score <= 0) return 0;
  const base = { bridge: [1050, 1250], tower: [850, 1000], rocket: [950, 1150] }[mission.id];
  if (!base) return 1;
  if (score >= base[1]) return 3;
  if (score >= base[0]) return 2;
  return 1;
}
