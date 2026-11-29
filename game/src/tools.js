// tools.js — the toolbar's hands: placing, dragging, linking, erasing.
//
// One Tools object owns the pointer. It never touches the score or the
// budget itself; it asks main (through hooks) before spending, and reports
// what it placed, linked or removed so main can keep the books and the
// sounds. The drag tool holds a body by its nearest corner particle with a
// stiff invisible hand, which is what makes precise placement possible.

import { PARTS, LINK_TYPES, nearestParticle, bodyAt, rect } from './parts.js';

export class Tools {
  constructor(canvas, world, hooks) {
    this.canvas = canvas;
    this.world = world;
    this.hooks = hooks;
    this.tool = 'drag';
    this.angle = 0;
    this.mouse = { x: 0, y: 0, down: false, inside: false };
    this.drag = null; // {particle, dx, dy}
    this.linkFrom = null; // particle chosen as a link's first end
    this.attach();
  }

  setTool(tool) {
    this.tool = tool;
    this.linkFrom = null;
    this.drag = null;
  }

  rotate() {
    this.angle += Math.PI / 12;
    if (this.angle >= Math.PI * 2) this.angle -= Math.PI * 2;
  }

  toWorld(evt) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: ((evt.clientX - r.left) / r.width) * this.canvas.width,
      y: ((evt.clientY - r.top) / r.height) * this.canvas.height,
    };
  }

  attach() {
    const c = this.canvas;
    c.addEventListener('pointermove', (e) => {
      const p = this.toWorld(e);
      this.mouse.x = p.x;
      this.mouse.y = p.y;
      this.mouse.inside = true;
    });
    c.addEventListener('pointerleave', () => { this.mouse.inside = false; });
    c.addEventListener('pointerdown', (e) => {
      this.hooks.unlockAudio();
      const p = this.toWorld(e);
      this.mouse.x = p.x;
      this.mouse.y = p.y;
      this.mouse.down = true;
      this.press(p.x, p.y);
    });
    window.addEventListener('pointerup', () => {
      this.mouse.down = false;
      this.drag = null;
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  press(x, y) {
    const world = this.world;
    if (this.tool === 'drag') {
      const body = bodyAt(world, x, y);
      if (body) {
        const p = nearestParticle(body, x, y);
        this.drag = { particle: p, dx: p.x - x, dy: p.y - y };
      }
      return;
    }
    if (this.tool === 'erase') {
      const body = bodyAt(world, x, y);
      if (body && !body.data.locked) {
        world.removeBody(body);
        this.hooks.onErase(body);
      }
      return;
    }
    if (this.tool === 'blast') {
      const body = bodyAt(world, x, y);
      if (body && body.kind === 'bomb') this.hooks.detonate(body);
      else {
        world.blast(x, y, 80, 3.5);
        this.hooks.onAirBlast(x, y);
      }
      return;
    }
    if (LINK_TYPES[this.tool]) {
      const body = bodyAt(world, x, y);
      if (!body) { this.linkFrom = null; return; }
      const p = nearestParticle(body, x, y);
      if (!this.linkFrom) {
        this.linkFrom = p;
        this.hooks.say(`${LINK_TYPES[this.tool].label}: first end fixed. Click the second part.`);
      } else {
        if (p.body === this.linkFrom.body && p === this.linkFrom) { this.linkFrom = null; return; }
        const def = LINK_TYPES[this.tool];
        if (!this.hooks.canAfford(def.cost)) { this.hooks.say('Over budget. Erase something or pick a cheaper link.'); this.linkFrom = null; return; }
        const link = world.addLink(this.linkFrom, p, { kind: this.tool });
        link.data = { cost: def.cost };
        this.hooks.onSpend(def.cost);
        this.hooks.onLink(link);
        this.linkFrom = null;
      }
      return;
    }
    if (PARTS[this.tool]) {
      const def = PARTS[this.tool];
      if (!this.hooks.canAfford(def.cost)) {
        this.hooks.say(`Over budget: a ${def.label} costs ${def.cost}. Erase something first.`);
        return;
      }
      const body = def.make(world, x, y, this.angle);
      body.data.cost = def.cost;
      if (body.kind === 'balloon') body.data.color = ['red', 'blue', 'gold'][world.bodies.length % 3];
      this.hooks.onSpend(def.cost);
      this.hooks.onPlace(body);
    }
  }

  // Called by main before every physics step: the drag hand pulls its
  // particle toward the pointer, firmly but not infinitely stiff.
  applyDrag() {
    if (!this.drag || !this.mouse.down) return;
    const p = this.drag.particle;
    if (p.dead || p.invMass === 0) { this.drag = null; return; }
    const tx = this.mouse.x + this.drag.dx;
    const ty = this.mouse.y + this.drag.dy;
    p.x += (tx - p.x) * 0.4;
    p.y += (ty - p.y) * 0.4;
    p.px += (tx - p.x) * 0.1;
    p.py += (ty - p.y) * 0.1;
  }

  ghost() {
    if (!this.mouse.inside) return null;
    const { x, y } = this.mouse;
    if (PARTS[this.tool]) {
      const def = PARTS[this.tool];
      if (this.tool === 'wheel' || this.tool === 'ball' || this.tool === 'bomb') {
        return { x, y, circle: this.tool === 'wheel' ? 21 : this.tool === 'bomb' ? 15 : 16 };
      }
      if (this.tool === 'balloon') return { x, y, circle: 17 };
      const dims = { crate: [44, 44], plank: [118, 16], beam: [132, 20], block: [40, 40], rocket: [26, 64] }[this.tool];
      if (!dims) return null;
      const cos = Math.cos(this.angle), sin = Math.sin(this.angle);
      const pts = rect(dims[0], dims[1]).map(([lx, ly]) => [x + lx * cos - ly * sin, y + lx * sin + ly * cos]);
      return { x, y, pts };
    }
    if (LINK_TYPES[this.tool] && this.linkFrom) {
      return null; // the drag-line renderer draws the pending link instead
    }
    return null;
  }

  dragLine() {
    if (LINK_TYPES[this.tool] && this.linkFrom) {
      return { x1: this.linkFrom.x, y1: this.linkFrom.y, x2: this.mouse.x, y2: this.mouse.y };
    }
    if (this.drag) {
      return { x1: this.drag.particle.x, y1: this.drag.particle.y, x2: this.mouse.x, y2: this.mouse.y };
    }
    return null;
  }
}
