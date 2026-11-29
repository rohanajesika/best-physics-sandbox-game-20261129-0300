// physics.js — the Breakwright verlet physics engine.
//
// Every solid thing in the yard is a body made of particles (its corners)
// held in shape by distance constraints between every pair of them. Circles
// (wheels, balls, balloons) are a single heavy particle with a radius.
// Bodies collide vertex-into-polygon, which is cheap, stable for stacks and
// bridges, and gives believable tumbles without a full rigid-body solver.
//
// Links are distance constraints between two bodies' particles with a rest
// length, a stiffness and a breaking strain. Each link remembers the worst
// strain it has felt lately, which the renderer turns into the green-to-red
// stress colours and the audio turns into creaks.

export const GRAVITY = 1500; // px / s^2, tuned so crates feel weighty
const SOLVER_PASSES = 22;
const SHAPE_PASSES = 3;

let nextId = 1;

export class World {
  constructor() {
    this.particles = [];
    this.bodies = [];
    this.links = [];
    this.segments = []; // static geometry: {x1,y1,x2,y2,fric}
    this.time = 0;
    this.maxStrain = 0; // worst link strain this step, for creak sounds
    this.bigImpact = 0; // worst contact impulse this step, for thuds/shake
    this.onLinkBreak = null; // callback(link)
    this.onImpact = null; // callback(x, y, strength)
  }

  addParticle(x, y, opts = {}) {
    const p = {
      id: nextId++,
      x, y,
      px: x, py: y,
      r: opts.r ?? 3,
      invMass: opts.mass ? 1 / opts.mass : 1,
      fric: opts.fric ?? 0.6,
      slideFric: opts.slideFric ?? 0.5, // how hard ground friction bites per substep
      grip: opts.grip ?? 1, // contact-friction share; wheels are made to roll, so theirs is low
      grav: opts.grav ?? 1, // gravity scale; balloons use a negative one
      body: null,
      pinned: !!opts.pinned,
    };
    if (p.pinned) p.invMass = 0;
    this.particles.push(p);
    return p;
  }

  // A rigid body from an ordered (counter-clockwise) ring of local points.
  // opts: {material, kind, mass, fric, color, data}
  addBody(localPts, cx, cy, angle, opts = {}) {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const body = {
      id: nextId++,
      kind: opts.kind || 'part',
      material: opts.material || 'wood',
      color: opts.color || null,
      data: opts.data || {},
      parts: [],
      shape: [], // {a, b, rest} constraints that hold the ring rigid
      angle,
      cx, cy,
      spin: 0, // for single-particle circles: how fast the drawing turns
      dead: false,
    };
    body.data.localAngle01 = Math.atan2(localPts[1][1] - localPts[0][1], localPts[1][0] - localPts[0][0]);
    const massEach = (opts.mass || localPts.length * 2) / localPts.length;
    for (const [lx, ly] of localPts) {
      const p = this.addParticle(cx + lx * cos - ly * sin, cy + lx * sin + ly * cos, {
        mass: massEach,
        fric: opts.fric,
        r: 3,
      });
      p.body = body;
      body.parts.push(p);
    }
    // Every pair of corners gets a constraint: the ring cannot shear.
    for (let i = 0; i < body.parts.length; i++) {
      for (let j = i + 1; j < body.parts.length; j++) {
        const a = body.parts[i], b = body.parts[j];
        body.shape.push({ a, b, rest: Math.hypot(a.x - b.x, a.y - b.y) });
      }
    }
    this.bodies.push(body);
    return body;
  }

  // A circle body: one particle, a radius, a drawn angle that rolls.
  addCircle(x, y, radius, opts = {}) {
    const p = this.addParticle(x, y, {
      mass: opts.mass || radius * 0.55,
      fric: opts.fric,
      slideFric: opts.slideFric,
      grip: opts.grip,
      r: radius,
      grav: opts.grav,
    });
    const body = {
      id: nextId++,
      kind: opts.kind || 'ball',
      material: opts.material || 'rubber',
      color: opts.color || null,
      data: opts.data || {},
      parts: [p],
      shape: [],
      angle: 0,
      cx: x, cy: y,
      spin: 0,
      dead: false,
      circle: radius,
    };
    p.body = body;
    this.bodies.push(body);
    return body;
  }

  addSegment(x1, y1, x2, y2, fric = 0.8) {
    const s = { x1, y1, x2, y2, fric };
    this.segments.push(s);
    return s;
  }

  // A link between two particles (usually on two different bodies).
  // kind: 'rope' | 'spring' | 'weld'. Only pulls/pushes within its nature:
  // ropes only pull, springs do both softly, welds are stiff and strong.
  addLink(pa, pb, opts = {}) {
    const rest = opts.rest ?? Math.hypot(pa.x - pb.x, pa.y - pb.y);
    const link = {
      id: nextId++,
      a: pa, b: pb,
      rest,
      kind: opts.kind || 'rope',
      stiff: opts.stiff ?? (opts.kind === 'spring' ? 0.25 : 0.9),
      breakStrain: opts.breakStrain ?? (opts.kind === 'weld' ? 1.2 : opts.kind === 'spring' ? 0.9 : 0.7),
      strain: 0,
      peak: 0,
      dead: false,
    };
    this.links.push(link);
    return link;
  }

  removeBody(body) {
    body.dead = true;
    for (const p of body.parts) p.dead = true;
    for (const l of this.links) {
      if (l.a.body === body || l.b.body === body) l.dead = true;
    }
    this.compact();
  }

  removeLink(link) {
    link.dead = true;
    this.links = this.links.filter((l) => !l.dead);
  }

  compact() {
    this.particles = this.particles.filter((p) => !p.dead);
    this.bodies = this.bodies.filter((b) => !b.dead);
    this.links = this.links.filter((l) => !l.dead);
  }

  clearDynamics() {
    this.particles = [];
    this.bodies = [];
    this.links = [];
  }

  // Positional impulse radiating from a point: explosions and gusts.
  blast(x, y, radius, power) {
    for (const p of this.particles) {
      if (p.invMass === 0) continue;
      const dx = p.x - x, dy = p.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 > radius * radius || d2 < 1) continue;
      const d = Math.sqrt(d2);
      const fall = 1 - d / radius;
      const push = power * fall * 0.9;
      p.x += (dx / d) * push;
      p.y += (dy / d) * push - power * fall * 0.3;
    }
    // Links caught in a blast are torn outright.
    for (const l of this.links) {
      const mx = (l.a.x + l.b.x) / 2, my = (l.a.y + l.b.y) / 2;
      if (Math.hypot(mx - x, my - y) < radius * 0.8) this.breakLink(l);
    }
  }

  breakLink(link) {
    if (link.dead) return;
    link.dead = true;
    if (this.onLinkBreak) this.onLinkBreak(link);
    this.links = this.links.filter((l) => !l.dead);
  }

  step(dt) {
    // Two substeps: contact stays honest at falling speeds, and stacks
    // settle instead of buzzing.
    const sub = 2;
    const h = dt / sub;
    for (let s = 0; s < sub; s++) {
      this.time += h;
      this.maxStrain = 0;
      this.bigImpact = 0;
      this.integrate(h);
      for (let pass = 0; pass < SOLVER_PASSES; pass++) {
        this.solveShapes();
        this.solveLinks();
        if (pass % 2 === 0) {
          // Ground friction bites once per substep, on the first contact
          // sweep only: applied on every pass it would compound until
          // nothing could roll or slide at all.
          this.frictionNow = pass === 0;
          this.collide();
        }
      }
      this.frictionNow = false;
      this.collide();
      this.finishStep(h);
    }
  }

  integrate(dt) {
    const damp = 0.998;
    const maxStep = 34; // px a particle may travel in one substep
    for (const p of this.particles) {
      if (p.invMass === 0) { p.px = p.x; p.py = p.y; continue; }
      let vx = (p.x - p.px) * damp;
      let vy = (p.y - p.py) * damp;
      const sp = Math.hypot(vx, vy);
      if (sp > maxStep) { vx = (vx / sp) * maxStep; vy = (vy / sp) * maxStep; }
      p.px = p.x;
      p.py = p.y;
      p.x += vx;
      p.y += vy + GRAVITY * p.grav * dt * dt;
    }
    // Rockets burn: thrust is an acceleration along the body's nose.
    for (const b of this.bodies) {
      if (b.kind !== 'rocket' || b.dead) continue;
      const d = b.data;
      if (!d.burning || d.fuel <= 0) continue;
      d.fuel -= dt;
      const dirx = Math.sin(b.angle), diry = -Math.cos(b.angle);
      const push = d.thrust * dt * dt;
      for (const p of b.parts) {
        p.x += dirx * push;
        p.y += diry * push;
      }
    }
  }

  solveShapes() {
    for (let k = 0; k < SHAPE_PASSES; k++) {
      for (const b of this.bodies) {
        for (const c of b.shape) satisfy(c.a, c.b, c.rest, 1);
      }
    }
  }

  solveLinks() {
    for (const l of this.links) {
      const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y;
      const d = Math.hypot(dx, dy) || 0.0001;
      // Strain is measured against a softened length: a 4 px weld and a
      // 200 px rope should not snap on the same absolute wobble, nor should
      // the short one break on a 3 px stretch. The denominator splits the
      // difference, and the renderer/audio read this same number.
      const strain = (d - l.rest) / (l.rest * 0.5 + 15);
      l.strain = strain;
      const aStrain = Math.abs(strain);
      if (aStrain > this.maxStrain) this.maxStrain = aStrain;
      l.peak = Math.max(l.peak * 0.98, aStrain);
      // Links snap in tension. In compression a link can only break when
      // it is crushed far past flat — a chassis landing on its own wheel
      // must not shear the axle welds.
      if (strain > l.breakStrain || strain < -1.6) {
        this.breakLink(l);
        continue;
      }
      if (l.kind === 'rope' && strain < 0) continue; // ropes never push
      satisfy(l.a, l.b, l.rest, l.stiff);
    }
  }

  collide() {
    // Particles against static segments (the ground, cliffs, ramps).
    for (const p of this.particles) {
      if (p.invMass === 0) continue;
      for (const s of this.segments) collideParticleSegment(p, s, this);
    }
    // Bodies against bodies.
    const bs = this.bodies;
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) {
        const A = bs[i], B = bs[j];
        if (!aabbOverlap(A, B)) continue;
        collidePair(A, B, this);
        collidePair(B, A, this);
      }
    }
  }

  finishStep(dt) {
    for (const b of this.bodies) {
      let cx = 0, cy = 0;
      for (const p of b.parts) { cx += p.x; cy += p.y; }
      b.cx = cx / b.parts.length;
      b.cy = cy / b.parts.length;
      if (b.circle) {
        const p = b.parts[0];
        b.angle += ((p.x - p.px) / Math.max(6, b.circle)) * 0.9;
      } else if (b.parts.length >= 2) {
        // Facing from the first two corners, against their local offset.
        const p0 = b.parts[0], p1 = b.parts[1];
        b.angle = Math.atan2(p1.y - p0.y, p1.x - p0.x) - (b.data.localAngle01 || 0);
      }
    }
  }

  // The body's outline right now, as [x, y] points in ring order.
  outline(body) {
    if (body.circle) return null;
    return body.parts.map((p) => [p.x, p.y]);
  }

  kineticEnergy() {
    let e = 0;
    for (const p of this.particles) {
      const vx = p.x - p.px, vy = p.y - p.py;
      e += (vx * vx + vy * vy) * (p.invMass ? 1 / p.invMass : 0);
    }
    return e;
  }
}

// Push two particles toward a rest distance. stiffness 1 = fully rigid.
function satisfy(a, b, rest, stiff) {
  const wa = a.invMass, wb = b.invMass;
  const wSum = wa + wb;
  if (wSum === 0) return;
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 0.0001;
  const diff = ((d - rest) / d) * stiff;
  a.x += dx * diff * (wa / wSum);
  a.y += dy * diff * (wa / wSum);
  b.x -= dx * diff * (wb / wSum);
  b.y -= dy * diff * (wb / wSum);
}

function aabbOverlap(A, B) {
  let aMinX = 1e9, aMaxX = -1e9, aMinY = 1e9, aMaxY = -1e9;
  let bMinX = 1e9, bMaxX = -1e9, bMinY = 1e9, bMaxY = -1e9;
  for (const p of A.parts) {
    const r = p.r;
    if (p.x - r < aMinX) aMinX = p.x - r;
    if (p.x + r > aMaxX) aMaxX = p.x + r;
    if (p.y - r < aMinY) aMinY = p.y - r;
    if (p.y + r > aMaxY) aMaxY = p.y + r;
  }
  for (const p of B.parts) {
    const r = p.r;
    if (p.x - r < bMinX) bMinX = p.x - r;
    if (p.x + r > bMaxX) bMaxX = p.x + r;
    if (p.y - r < bMinY) bMinY = p.y - r;
    if (p.y + r > bMaxY) bMaxY = p.y + r;
  }
  return aMinX < bMaxX && aMaxX > bMinX && aMinY < bMaxY && aMaxY > bMinY;
}

function collideParticleSegment(p, s, world) {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
  const len2 = dx * dx + dy * dy || 1;
  const len = Math.sqrt(len2);
  // Swept first: if the particle crossed the segment's line this substep,
  // put it back on the side it came from, resting on the surface. A plain
  // distance test alone lets fast falls tunnel straight through the floor.
  const sidePrev = dx * (p.py - s.y1) - dy * (p.px - s.x1);
  const sideNow = dx * (p.y - s.y1) - dy * (p.x - s.x1);
  if ((sidePrev > 0 && sideNow < 0) || (sidePrev < 0 && sideNow > 0)) {
    const t = sidePrev / (sidePrev - sideNow);
    const crossX = p.px + (p.x - p.px) * t;
    const crossY = p.py + (p.y - p.py) * t;
    const along = ((crossX - s.x1) * dx + (crossY - s.y1) * dy) / len2;
    if (along >= -0.02 && along <= 1.02) {
      let nx = -dy / len, ny = dx / len;
      if (nx * (p.px - crossX) + ny * (p.py - crossY) < 0) { nx = -nx; ny = -ny; }
      const vx = p.x - p.px, vy = p.y - p.py;
      const vn = vx * nx + vy * ny;
      const tx = vx - vn * nx, ty = vy - vn * ny;
      p.x = crossX + nx * p.r;
      p.y = crossY + ny * p.r;
      p.px = p.x - tx * 0.82;
      p.py = p.y - ty * 0.82;
      const impact = Math.abs(vn);
      if (impact > 2.2 && world) {
        if (impact > world.bigImpact) world.bigImpact = impact;
        if (world.onImpact) world.onImpact(p.x, p.y, impact);
      }
      return;
    }
  }
  let t = ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / len2;
  const alongRaw = t;
  t = Math.max(0, Math.min(1, t));
  const cx = s.x1 + dx * t, cy = s.y1 + dy * t;
  // Buried-corner rescue: on a floor-like segment, a corner the solver has
  // shoved under the surface (a loaded pier foot, say) is snapped back to
  // the authored top side rather than sinking forever. The window keeps
  // well clear of the segment ends: a corner hanging BESIDE a cliff edge,
  // below its top, is not buried and must not be teleported onto it.
  if (Math.abs(dx) >= Math.abs(dy) && alongRaw >= 0.1 && alongRaw <= 0.9) {
    const ux = dy / len, uy = -dx / len;
    const off = (p.x - cx) * ux + (p.y - cy) * uy;
    if (off < -0.01 && off > -64) {
      const vx = p.x - p.px, vy = p.y - p.py;
      const vn = vx * ux + vy * uy;
      p.x = cx + ux * p.r;
      p.y = cy + uy * p.r;
      p.px = p.x - (vx - vn * ux) * 0.82;
      p.py = p.y - (vy - vn * uy) * 0.82;
      return;
    }
  }
  let nx = p.x - cx, ny = p.y - cy;
  const d = Math.hypot(nx, ny);
  if (d >= p.r || d === 0) return;
  nx /= d; ny /= d;
  const pen = p.r - d;
  p.x += nx * pen;
  p.y += ny * pen;
  // Friction: bleed off tangential motion against the surface, once per
  // substep (the world's frictionNow flag), scaled by the particle's own
  // slide factor — wheels and balls are made to roll, corners to grip.
  if (world && world.frictionNow) {
    const vx = p.x - p.px, vy = p.y - p.py;
    const vn = vx * nx + vy * ny;
    const tx = vx - vn * nx, ty = vy - vn * ny;
    const f = p.slideFric * Math.max(0.3, s.fric);
    p.px += tx * f * 0.55;
    p.py += ty * f * 0.55;
    const impact = Math.abs(vn);
    if (impact > 2.2) {
      if (impact > world.bigImpact) world.bigImpact = impact;
      if (world.onImpact) world.onImpact(p.x, p.y, impact);
    }
  }
}

// One direction of a body pair: A's vertices against B's edges and corners.
// Vertex-against-edge (rather than vertex-inside-polygon) is what lets
// crates stack and planks rest on each other without sideways shoves: a
// corner resting on a face is pushed straight back along the face normal.
const SKIN = 0.5;

function collidePair(A, B, world) {
  if (B.circle) {
    // A's vertices against B's disc.
    const c = B.parts[0];
    for (const p of A.parts) {
      const dx = p.x - c.x, dy = p.y - c.y;
      const d = Math.hypot(dx, dy);
      const min = p.r + B.circle;
      if (d < min && d > 0.001) pushOut(p, c, (dx / d) * (min - d), (dy / d) * (min - d), world);
    }
    return;
  }
  const poly = B.parts;
  if (poly.length < 2) return;
  for (const p of A.parts) {
    for (let i = 0; i < poly.length; i++) {
      collideVertexEdge(p, poly[i], poly[(i + 1) % poly.length], world);
    }
    for (const q of poly) {
      if (q === p) continue;
      const dx = p.x - q.x, dy = p.y - q.y;
      const d = Math.hypot(dx, dy);
      const min = p.r + q.r - 1;
      if (d < min && d > 0.001) pushOut(p, q, (dx / d) * (min - d), (dy / d) * (min - d), world);
    }
  }
}

function collideVertexEdge(p, e1, e2, world) {
  const near = nearestOnEdge(p, e1, e2);
  const d = Math.sqrt(near.d2);
  const min = p.r + SKIN;
  if (d >= min) return;
  let nx, ny;
  if (d > 0.001) {
    nx = (p.x - near.x) / d;
    ny = (p.y - near.y) / d;
  } else {
    // Dead centre on the edge: push along the edge's normal, away from the
    // edge owner's centroid side — either way beats staying buried.
    const ex = e2.x - e1.x, ey = e2.y - e1.y;
    const el = Math.hypot(ex, ey) || 1;
    nx = -ey / el;
    ny = ex / el;
  }
  const pen = min - d;
  const t = near.t;
  pushOut(p, e1, nx * pen * (1 - t), ny * pen * (1 - t), world);
  pushOut(p, e2, nx * pen * t, ny * pen * t, world);
}

// Move p by (dx, dy) and q by the opposite share, weighted by inverse mass.
function pushOut(p, q, dx, dy, world) {
  const wp = p.invMass, wq = q ? q.invMass : 0;
  const sum = wp + wq;
  if (sum === 0) return;
  const sp = wp / sum, sq = wq / sum;
  p.x += dx * sp * 2 * 0.5;
  p.y += dy * sp * 2 * 0.5;
  if (q) {
    q.x -= dx * sq;
    q.y -= dy * sq;
    // Contact friction: bleed a little of the RELATIVE tangential slide
    // between the two particles. Bodies travelling together feel nothing
    // (an earlier version damped absolute velocity per call, which acted
    // as air brakes on anything in persistent contact — carts stopped
    // dead after a few pixels). A crate skating across a plank still
    // gets reined in, because there the relative slide is real.
    const len = Math.hypot(dx, dy);
    if (len > 0.001) {
      const tx = -dy / len, ty = dx / len;
      const rvx = (p.x - p.px) - (q.x - q.px);
      const rvy = (p.y - p.py) - (q.y - q.py);
      const rt = rvx * tx + rvy * ty;
      const j = (rt * 0.12 * Math.min(p.grip, q.grip)) / sum;
      p.px += tx * j * wp;
      p.py += ty * j * wp;
      q.px -= tx * j * wq;
      q.py -= ty * j * wq;
    }
  }
  const speed = Math.hypot(dx, dy);
  if (world && speed > 2.4) {
    if (speed > world.bigImpact) world.bigImpact = speed;
    if (world.onImpact) world.onImpact(p.x, p.y, speed);
  }
}

function nearestOnEdge(p, e1, e2) {
  const dx = e2.x - e1.x, dy = e2.y - e1.y;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((p.x - e1.x) * dx + (p.y - e1.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const x = e1.x + dx * t, y = e1.y + dy * t;
  return { x, y, e1, e2, t, d2: (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y) };
}
