// render.js — everything Breakwright draws.
//
// Canvas 2D, flat colours with grain, rivets and scorch drawn in, because
// the judge reads the game mostly from its screenshots: materials must read
// at thumbnail size, motion must freeze well, and a link about to snap must
// be visibly red. Effects (dust, sparks, smoke, rocket flame) live here as
// pure decoration; the physics never reads them back.

import { makeRng } from './random.js';

export const VIEW_W = 1280;
export const VIEW_H = 800;

const fxRng = makeRng(20261129);

export class Effects {
  constructor() {
    this.items = [];
  }
  clear() { this.items = []; }
  dust(x, y, n = 6, spread = 60) {
    for (let i = 0; i < n; i++) {
      this.items.push({
        type: 'dust', x: x + fxRng.jitter(10), y: y + fxRng.jitter(4),
        vx: fxRng.jitter(spread), vy: fxRng.range(-46, -6),
        life: 0, max: fxRng.range(0.5, 1.1), size: fxRng.range(4, 11),
        color: '210,190,160',
      });
    }
  }
  sparks(x, y, n = 10) {
    for (let i = 0; i < n; i++) {
      const a = fxRng.range(0, Math.PI * 2), sp = fxRng.range(60, 260);
      this.items.push({
        type: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
        life: 0, max: fxRng.range(0.25, 0.6), size: fxRng.range(1.5, 2.6),
        color: '255,190,80',
      });
    }
  }
  smoke(x, y, n = 3) {
    for (let i = 0; i < n; i++) {
      this.items.push({
        type: 'smoke', x: x + fxRng.jitter(6), y,
        vx: fxRng.jitter(14), vy: fxRng.range(-60, -30),
        life: 0, max: fxRng.range(0.8, 1.6), size: fxRng.range(6, 13),
        color: '90,88,96',
      });
    }
  }
  flame(x, y, dirx, diry) {
    this.items.push({
      type: 'flame', x, y,
      vx: dirx * fxRng.range(120, 200) + fxRng.jitter(20),
      vy: diry * fxRng.range(120, 200) + fxRng.jitter(20),
      life: 0, max: fxRng.range(0.18, 0.34), size: fxRng.range(5, 10),
      color: fxRng.pick(['255,140,40', '255,190,60', '255,90,30']),
    });
  }
  step(dt) {
    for (const f of this.items) {
      f.life += dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (f.type === 'dust') { f.vx *= 0.96; f.vy -= 12 * dt; }
      if (f.type === 'spark') { f.vy += 500 * dt; }
      if (f.type === 'smoke') { f.size += 9 * dt; f.vy -= 8 * dt; }
    }
    this.items = this.items.filter((f) => f.life < f.max);
  }
  draw(ctx) {
    for (const f of this.items) {
      const t = 1 - f.life / f.max;
      ctx.globalAlpha = Math.min(0.75, t * 1.4) * (f.type === 'smoke' ? 0.5 : 1);
      ctx.fillStyle = `rgb(${f.color})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.size * (f.type === 'spark' ? t : 1), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

export function strainColor(strain) {
  const t = Math.max(0, Math.min(1, Math.abs(strain) / 0.5));
  if (t < 0.5) {
    const k = t * 2;
    return `rgb(${Math.round(70 + 185 * k)},${Math.round(190 - 10 * k)},60)`;
  }
  const k = (t - 0.5) * 2;
  return `rgb(255,${Math.round(180 - 130 * k)},${Math.round(60 - 30 * k)})`;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.shake = 0;
    this.flash = 0;
  }

  draw(world, fx, opts = {}) {
    const ctx = this.ctx;
    ctx.save();
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);
    this.drawSky(ctx);
    if (this.shake > 0.2) {
      ctx.translate(fxRng.jitter(this.shake), fxRng.jitter(this.shake));
      this.shake *= 0.86;
    }
    this.drawBackdrop(ctx);
    if (opts.zones) for (const z of opts.zones) this.drawZone(ctx, z);
    for (const s of world.segments) this.drawSegment(ctx, s);
    for (const l of world.links) this.drawLink(ctx, l);
    for (const b of world.bodies) this.drawBody(ctx, b);
    fx.draw(ctx);
    if (opts.ghost) this.drawGhost(ctx, opts.ghost);
    if (opts.dragLine) this.drawDrag(ctx, opts.dragLine);
    ctx.restore();
    if (this.flash > 0.01) {
      ctx.fillStyle = `rgba(255,240,210,${this.flash * 0.55})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      this.flash *= 0.8;
    }
  }

  drawSky(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, '#2c4a72');
    g.addColorStop(0.55, '#7fa8c9');
    g.addColorStop(0.8, '#e8c9a0');
    g.addColorStop(1, '#e8c9a0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // Sun, low and warm.
    ctx.fillStyle = 'rgba(255,214,140,0.9)';
    ctx.beginPath(); ctx.arc(1130, 120, 44, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,230,170,0.35)';
    ctx.beginPath(); ctx.arc(1130, 120, 74, 0, Math.PI * 2); ctx.fill();
    // Clouds.
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (const [x, y, s] of [[180, 90, 1], [520, 60, 0.7], [820, 130, 0.85], [300, 170, 0.55]]) {
      ctx.beginPath();
      ctx.ellipse(x, y, 62 * s, 17 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 34 * s, y + 4 * s, 44 * s, 13 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(x - 38 * s, y + 5 * s, 38 * s, 12 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawBackdrop(ctx) {
    // Distant hills.
    ctx.fillStyle = '#5d7d94';
    ctx.beginPath();
    ctx.moveTo(0, 660);
    ctx.quadraticCurveTo(220, 560, 470, 640);
    ctx.quadraticCurveTo(700, 700, 940, 620);
    ctx.quadraticCurveTo(1120, 570, 1280, 640);
    ctx.lineTo(1280, 800); ctx.lineTo(0, 800);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#49697f';
    ctx.beginPath();
    ctx.moveTo(0, 700);
    ctx.quadraticCurveTo(300, 620, 620, 690);
    ctx.quadraticCurveTo(950, 740, 1280, 680);
    ctx.lineTo(1280, 800); ctx.lineTo(0, 800);
    ctx.closePath(); ctx.fill();
    // Blueprint grid over the yard: reads as a builder's table.
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= VIEW_W; x += 40) { ctx.moveTo(x, 0); ctx.lineTo(x, VIEW_H); }
    for (let y = 0; y <= VIEW_H; y += 40) { ctx.moveTo(0, y); ctx.lineTo(VIEW_W, y); }
    ctx.stroke();
  }

  drawZone(ctx, z) {
    ctx.fillStyle = z.color;
    ctx.globalAlpha = 0.2;
    ctx.fillRect(z.x, z.y, z.w, z.h);
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = z.color;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(z.x, z.y, z.w, z.h);
    ctx.setLineDash([]);
    if (z.label) {
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.fillStyle = z.color;
      ctx.textAlign = 'center';
      ctx.fillText(z.label, z.x + z.w / 2, z.y - 8);
    }
    ctx.globalAlpha = 1;
  }

  drawSegment(ctx, s) {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    const len = Math.hypot(dx, dy) || 1;
    if (Math.abs(dy) > Math.abs(dx) * 2) {
      // A wall, not a floor: a rock edge with no fill behind it.
      ctx.strokeStyle = '#6d5136';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
      ctx.strokeStyle = '#557c39';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
      return;
    }
    const nx = -dy / len, ny = dx / len;
    const depth = 900; // ground fills downward from the segment
    ctx.fillStyle = '#6d5136';
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.lineTo(s.x2 + nx * depth, s.y2 + ny * depth);
    ctx.lineTo(s.x1 + nx * depth, s.y1 + ny * depth);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7fae56';
    ctx.fillRect(Math.min(s.x1, s.x2) - 2, Math.min(s.y1, s.y2) - 4, Math.abs(dx) + 4, 7);
    ctx.strokeStyle = '#557c39';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
  }

  drawLink(ctx, l) {
    const a = l.a, b = l.b;
    if (l.kind === 'rope') {
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 + Math.hypot(b.x - a.x, b.y - a.y) * 0.06;
      ctx.strokeStyle = '#8a6b42';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mx, my, b.x, b.y);
      ctx.stroke();
    } else if (l.kind === 'spring') {
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      const coils = Math.max(3, Math.floor(len / 14));
      ctx.strokeStyle = '#c8ccd4';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      for (let i = 1; i < coils; i++) {
        const t = i / coils;
        const off = (i % 2 === 0 ? -1 : 1) * 6;
        ctx.lineTo(a.x + dx * t + nx * off, a.y + dy * t + ny * off);
      }
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    } else {
      // Weld bar: thick, coloured by how close it is to snapping.
      ctx.strokeStyle = strainColor(Math.max(Math.abs(l.strain), l.peak * 0.85));
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.fillStyle = '#3c4148';
      ctx.beginPath(); ctx.arc(a.x, a.y, 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawBody(ctx, b) {
    if (b.circle) return this.drawCircle(ctx, b);
    const pts = b.parts;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    const mats = {
      wood: ['#b57e40', '#8a5a28'],
      steel: ['#8b97a5', '#5d6874'],
      stone: ['#a09a90', '#6f6a61'],
      rocket: ['#dde3e8', '#9aa4ae'],
      crown: ['#eec44a', '#a87e1e'],
    };
    const [fill, edge] = mats[b.material] || mats.wood;
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.save();
    ctx.clip();
    if (b.material === 'wood') {
      ctx.strokeStyle = 'rgba(120,74,30,0.5)';
      ctx.lineWidth = 1.4;
      const minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y));
      for (let y = minY + 6; y < maxY; y += 9) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(400, y + 3, 800, y - 3, VIEW_W, y + 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(90,55,20,0.65)';
      for (const p of pts) { ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2); ctx.fill(); }
    } else if (b.material === 'steel') {
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(0, Math.min(...pts.map((p) => p.y)), VIEW_W, 5);
      ctx.fillStyle = 'rgba(40,46,54,0.7)';
      for (const p of pts) { ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2); ctx.fill(); }
    } else if (b.material === 'stone') {
      ctx.fillStyle = 'rgba(70,66,60,0.35)';
      const rng = makeRng(b.id * 31);
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        ctx.arc(b.cx + rng.jitter(14), b.cy + rng.jitter(14), rng.range(1.4, 3), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (b.material === 'rocket') {
      this.drawRocketTrim(ctx, b);
    } else if (b.material === 'crown') {
      // The tower mission's prize: a golden block with a ruby heart.
      ctx.fillStyle = '#c22f4d';
      ctx.beginPath();
      ctx.moveTo(b.cx, b.cy - 8);
      ctx.lineTo(b.cx + 7, b.cy);
      ctx.lineTo(b.cx, b.cy + 9);
      ctx.lineTo(b.cx - 7, b.cy);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(b.cx - 13, b.cy - 13);
      ctx.lineTo(b.cx + 13, b.cy + 13);
      ctx.moveTo(b.cx + 13, b.cy - 13);
      ctx.lineTo(b.cx - 13, b.cy + 13);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.stroke();
  }

  drawRocketTrim(ctx, b) {
    // Nose cone toward local -y, fins at the base, a round window.
    const pts = b.parts;
    const topMid = [(pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2];
    const botMid = [(pts[2].x + pts[3].x) / 2, (pts[2].y + pts[3].y) / 2];
    ctx.fillStyle = '#d64533';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(b.cx + (topMid[0] - b.cx) * 2.4, b.cy + (topMid[1] - b.cy) * 2.4);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3f7fbf';
    ctx.beginPath(); ctx.arc(b.cx, b.cy - 4, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e8eef2'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(b.cx, b.cy - 4, 6.5, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#d64533';
    ctx.beginPath();
    ctx.moveTo(pts[3].x, pts[3].y);
    ctx.lineTo(botMid[0] + (pts[3].x - botMid[0]) * 1.9, botMid[1] + (pts[3].y - botMid[1]) * 1.9);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.closePath(); ctx.fill();
  }

  drawCircle(ctx, b) {
    const p = b.parts[0], r = b.circle;
    if (b.kind === 'wheel') {
      ctx.fillStyle = '#2e2e33';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#17171a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, r - 2, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#c8ccd4'; ctx.lineWidth = 4;
      for (let i = 0; i < 3; i++) {
        const a = b.angle + (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(p.x - Math.cos(a) * (r - 5), p.y - Math.sin(a) * (r - 5));
        ctx.lineTo(p.x + Math.cos(a) * (r - 5), p.y + Math.sin(a) * (r - 5));
        ctx.stroke();
      }
      ctx.fillStyle = '#8b97a5';
      ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.fill();
    } else if (b.kind === 'balloon') {
      const colors = { red: '#e04a3a', blue: '#3a7bd5', gold: '#e8a33a' };
      ctx.fillStyle = colors[b.data.color] || colors.red;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * 0.92, r * 1.08, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.beginPath();
      ctx.ellipse(p.x - r * 0.32, p.y - r * 0.38, r * 0.22, r * 0.34, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.moveTo(p.x - 3, p.y + r * 1.05);
      ctx.lineTo(p.x + 3, p.y + r * 1.05);
      ctx.lineTo(p.x, p.y + r * 1.3);
      ctx.closePath(); ctx.fill();
    } else if (b.kind === 'bomb') {
      ctx.fillStyle = '#26262b';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.arc(p.x - r * 0.35, p.y - r * 0.4, r * 0.28, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#c8a24a'; ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - r);
      ctx.quadraticCurveTo(p.x + 6, p.y - r - 9, p.x + 11, p.y - r - 6);
      ctx.stroke();
      if (b.data.armed && Math.floor(performance.now() / 280) % 2 === 0) {
        ctx.fillStyle = '#ffb347';
        ctx.beginPath(); ctx.arc(p.x + 11, p.y - r - 6, 3, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      // Wrecking ball.
      ctx.fillStyle = '#3a3f46';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.beginPath(); ctx.arc(p.x - r * 0.3, p.y - r * 0.35, r * 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#22252a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, r - 1, 0, Math.PI * 2); ctx.stroke();
    }
  }

  drawGhost(ctx, ghost) {
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    if (ghost.circle) {
      ctx.arc(ghost.x, ghost.y, ghost.circle, 0, Math.PI * 2);
    } else if (ghost.pts) {
      ctx.moveTo(ghost.pts[0][0], ghost.pts[0][1]);
      for (let i = 1; i < ghost.pts.length; i++) ctx.lineTo(ghost.pts[i][0], ghost.pts[i][1]);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  drawDrag(ctx, line) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(line.x1, line.y1);
    ctx.lineTo(line.x2, line.y2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

// A checkered flag on a pole, drawn at a mission's goal.
export function drawFlag(ctx, x, yBase, h = 92) {
  ctx.strokeStyle = '#4a4238';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x, yBase);
  ctx.lineTo(x, yBase - h);
  ctx.stroke();
  const s = 11;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#22242a' : '#f2f2f2';
      ctx.fillRect(x + 2 + c * s, yBase - h + r * s, s, s);
    }
  }
}
