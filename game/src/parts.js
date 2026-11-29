// parts.js — the Breakwright part catalogue.
//
// Every tool on the toolbar spawns one of these. Each part knows its price
// (missions run on a budget), its material (how the renderer textures it)
// and how to build itself in the world. Bodies are plain rectangles, rings
// and discs from physics.js; the character comes from size, mass and trim.

export const PARTS = {
  crate: {
    label: 'Crate', key: '1', cost: 10, hint: 'A sturdy wooden crate. Stacks well, breaks falls.',
    make(world, x, y, angle) {
      const s = 44;
      return world.addBody(rect(s, s), x, y, angle, { kind: 'crate', material: 'wood', mass: 7, fric: 0.75 });
    },
  },
  plank: {
    label: 'Plank', key: '2', cost: 12, hint: 'A long wooden plank. Bridge decks and ramps.',
    make(world, x, y, angle) {
      return world.addBody(rect(118, 16), x, y, angle, { kind: 'plank', material: 'wood', mass: 6, fric: 0.7 });
    },
  },
  beam: {
    label: 'Steel beam', key: '3', cost: 16, hint: 'Heavy steel I-beam. Strong, slow to fall.',
    make(world, x, y, angle) {
      return world.addBody(rect(132, 20), x, y, angle, { kind: 'beam', material: 'steel', mass: 15, fric: 0.55 });
    },
  },
  block: {
    label: 'Stone block', key: '4', cost: 12, hint: 'A dense stone cube. Ballast and battering weight.',
    make(world, x, y, angle) {
      const s = 40;
      return world.addBody(rect(s, s), x, y, angle, { kind: 'block', material: 'stone', mass: 13, fric: 0.85 });
    },
  },
  wheel: {
    label: 'Wheel', key: '5', cost: 14, hint: 'A rubber-tyred wheel. Rolls true, grips the ground.',
    make(world, x, y) {
      return world.addCircle(x, y, 21, { kind: 'wheel', material: 'tyre', mass: 8, fric: 0.9, slideFric: 0.015, grip: 0.005 });
    },
  },
  ball: {
    label: 'Wrecking ball', key: '6', cost: 8, hint: 'A loose iron ball. Cheap chaos.',
    make(world, x, y) {
      return world.addCircle(x, y, 16, { kind: 'ball', material: 'iron', mass: 12, fric: 0.4, slideFric: 0.08, grip: 0.06 });
    },
  },
  balloon: {
    label: 'Balloon', key: '7', cost: 10, hint: 'Lifts whatever it is tied to. Rope it to a crate.',
    make(world, x, y) {
      const b = world.addCircle(x, y, 17, { kind: 'balloon', material: 'balloon', mass: 0.5, fric: 0.2, slideFric: 0.05, grip: 0.3, grav: -2.6 });
      return b;
    },
  },
  rocket: {
    label: 'Rocket', key: '8', cost: 25, hint: 'Burns for three seconds along its nose. Aim with R.',
    make(world, x, y, angle) {
      const body = world.addBody(rect(26, 64), x, y, angle, { kind: 'rocket', material: 'rocket', mass: 9, fric: 0.5 });
      body.data.fuel = 3;
      body.data.burning = false;
      body.data.thrust = 6000;
      return body;
    },
  },
  bomb: {
    label: 'Bomb', key: '9', cost: 20, hint: 'Detonates with the Blast tool, or when struck hard.',
    make(world, x, y) {
      const b = world.addCircle(x, y, 15, { kind: 'bomb', material: 'bomb', mass: 6, fric: 0.5, slideFric: 0.3 });
      b.data.armed = true;
      return b;
    },
  },
};

export const LINK_TYPES = {
  rope: { label: 'Rope', key: 'Q', cost: 4, hint: 'Ties two parts. Pulls only, snaps under strain.' },
  spring: { label: 'Spring', key: 'W', cost: 6, hint: 'A bouncy link. Pushes and pulls, very forgiving.' },
  weld: { label: 'Weld', key: 'E', cost: 8, hint: 'A rigid weld bar. Strongest link, shows its stress.' },
};

// Local rectangle corners, counter-clockwise, with the rest angle between
// the first two corners noted so the world can report the body's facing.
export function rect(w, h) {
  const x = w / 2, y = h / 2;
  return [[-x, -y], [x, -y], [x, y], [-x, y]];
}

// The particle of `body` nearest a point — where links and drags attach.
export function nearestParticle(body, x, y) {
  let best = null, bd = Infinity;
  for (const p of body.parts) {
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

// Body under a point, topmost last-drawn first.
export function bodyAt(world, x, y) {
  for (let i = world.bodies.length - 1; i >= 0; i--) {
    const b = world.bodies[i];
    if (b.circle) {
      if (Math.hypot(b.cx - x, b.cy - y) <= b.circle + 4) return b;
    } else {
      let inside = true, sign = 0;
      const pts = b.parts;
      for (let k = 0; k < pts.length; k++) {
        const a = pts[k], c = pts[(k + 1) % pts.length];
        const cross = (c.x - a.x) * (y - a.y) - (c.y - a.y) * (x - a.x);
        if (cross !== 0) {
          const s = cross > 0 ? 1 : -1;
          if (sign === 0) sign = s;
          else if (s !== sign) { inside = false; break; }
        }
      }
      if (inside) return b;
      for (const p of pts) if (Math.hypot(p.x - x, p.y - y) < 12) return b;
    }
  }
  return null;
}
