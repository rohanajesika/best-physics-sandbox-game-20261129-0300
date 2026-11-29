// main.js — Breakwright's boot, HUD and heartbeat.
//
// Owns the game state (which mission, the budget, the score, the message
// line), the fixed-step loop with its slow-motion dramatics, and every
// sound and effect the physics asks for. The toolbar's hands live in
// tools.js, the missions in challenges.js, the staged screenshots in
// shots.js; this file is the foreman that connects them.

import { World } from './physics.js';
import { PARTS, LINK_TYPES } from './parts.js';
import { Renderer, Effects, drawFlag, VIEW_W, VIEW_H } from './render.js';
import { SoundKit } from './audio.js';
import { Tools } from './tools.js';
import { MISSIONS, FREE_YARD, starsFor } from './challenges.js';
import { runShot } from './shots.js';

const STEP = 1 / 60;
const canvas = document.getElementById('game');
const params = new URLSearchParams(location.search);
const shotName = params.get('shot');

const renderer = new Renderer(canvas);
const fx = new Effects();
const sound = new SoundKit();

const game = {
  world: new World(),
  missionDef: null,
  mission: {},
  zones: [],
  spent: 0,
  score: null,
  state: 'building', // building | running | won | lost
  paused: false,
  slowmo: false,
  autoSlow: 0,
  time: 0,
  pendingBlasts: [],
  say(text, cls) {
    const el = document.getElementById('message');
    el.textContent = text;
    el.className = cls || '';
  },
  canAfford(cost) {
    return this.spent + cost <= (this.missionDef ? this.missionDef.budget : Infinity);
  },
  spend(cost) {
    this.spent += cost;
    refreshHud();
  },
  refund(cost) {
    if (this.state !== 'building') return;
    this.spent = Math.max(0, this.spent - (cost || 0));
    refreshHud();
  },
  detonate(bomb) {
    if (!bomb || bomb.dead || !bomb.data.armed) return;
    bomb.data.armed = false;
    this.pendingBlasts.push(bomb);
  },
  detonateAll() {
    for (const b of [...this.world.bodies]) if (b.kind === 'bomb') this.detonate(b);
    if (!this.pendingBlasts.length) this.say('No bombs on the field. The Bomb tool is on the toolbar.');
  },
  win(score) {
    if (this.state === 'won') return;
    this.state = 'won';
    this.score = Math.max(0, Math.round(score));
    const stars = starsFor(this.missionDef, this.score);
    document.getElementById('stars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    sound.jingle(true);
    this.say(`Solved! Score ${this.score}. ${stars === 3 ? 'A masterwork of applied gravity.' : 'Reset to chase a cleaner, cheaper solution.'}`, 'won');
    refreshHud();
  },
  lose(text) {
    if (this.state !== 'running') return;
    this.state = 'lost';
    sound.jingle(false);
    this.say(text, 'lost');
    refreshHud();
  },
};

// --- Detonations, impacts, snaps: the physics asks, main performs. -------

function performBlast(bomb) {
  const world = game.world;
  const cx = bomb.cx, cy = bomb.cy;
  world.blast(cx, cy, 160, 26);
  fx.sparks(cx, cy, 22);
  fx.smoke(cx, cy, 7);
  fx.dust(cx, cy, 10, 90);
  renderer.shake = 13;
  renderer.flash = 0.85;
  sound.explosion();
  for (const b of [...world.bodies]) {
    if (b.kind === 'balloon' && Math.hypot(b.cx - cx, b.cy - cy) < 110) {
      world.removeBody(b);
      sound.pop();
      fx.dust(b.cx, b.cy, 5, 40);
    }
  }
  world.removeBody(bomb);
  game.autoSlow = Math.max(game.autoSlow, 0.5);
}

function wireWorldCallbacks() {
  const world = game.world;
  let dustThrottle = 0;
  world.onImpact = (x, y, strength) => {
    if (strength > 6.2) {
      for (const b of world.bodies) {
        if (b.kind === 'bomb' && b.data.armed && Math.hypot(b.cx - x, b.cy - y) < 30) game.detonate(b);
      }
    }
    if (strength > 3.4 && game.time > dustThrottle) {
      dustThrottle = game.time + 0.09;
      fx.dust(x, y, 2, 30);
    }
  };
  world.onLinkBreak = (link) => {
    sound.snap();
    fx.dust((link.a.x + link.b.x) / 2, (link.a.y + link.b.y) / 2, 3, 26);
  };
}

// --- Missions --------------------------------------------------------------

const ALL_MODES = [...MISSIONS, FREE_YARD];
let currentMode = 0;

function loadMode(index) {
  currentMode = index;
  const def = ALL_MODES[index];
  game.missionDef = def;
  game.world = new World();
  wireWorldCallbacks();
  fx.clear();
  game.spent = 0;
  game.score = null;
  game.state = 'building';
  game.time = 0;
  game.pendingBlasts = [];
  document.getElementById('stars').textContent = '';
  game.zones = def.setup(game.world, game);
  for (const b of game.world.bodies) b.data.locked = true; // the mission's own pieces
  document.querySelectorAll('.tab').forEach((el, i) => el.classList.toggle('active', i === index));
  document.getElementById('objective').textContent = def.objective;
  document.getElementById('actionBtn').textContent = def.actionLabel;
  game.say(`${def.name} — ${def.tagline}`);
  refreshHud();
}

function refreshHud() {
  const def = game.missionDef;
  document.getElementById('budget').textContent = def && def.budget !== Infinity ? String(def.budget) : '∞';
  document.getElementById('spent').textContent = String(game.spent);
  document.getElementById('score').textContent = game.score === null ? '–' : String(game.score);
}

// --- Toolbar ---------------------------------------------------------------

const tools = new Tools(canvas, game.world, {
  unlockAudio: () => sound.unlock(),
  canAfford: (cost) => game.canAfford(cost),
  onSpend: (cost) => game.spend(cost),
  onPlace: (body) => { sound.place(); fx.dust(body.cx, body.cy + 10, 2, 20); },
  onErase: (body) => { game.refund(body.data.cost); sound.click(); },
  onLink: () => sound.place(),
  detonate: (bomb) => game.detonate(bomb),
  onAirBlast: (x, y) => { fx.dust(x, y, 6, 50); sound.thud(4); },
});
// Tools must always point at the live world, even after a mission reload.
const liveTools = tools;
Object.defineProperty(liveTools, 'world', { get: () => game.world });

function buildToolbar() {
  const bar = document.getElementById('toolbar');
  const add = (id, label, sub, cost) => {
    const btn = document.createElement('button');
    btn.className = 'tool';
    btn.dataset.tool = id;
    btn.innerHTML = `<span>${label}</span>${cost !== undefined ? `<span class="cost">${cost}</span>` : `<small>${sub || ''}</small>`}`;
    btn.addEventListener('click', () => { sound.unlock(); sound.click(); selectTool(id); });
    bar.appendChild(btn);
    return btn;
  };
  add('drag', 'Drag', 'V');
  add('erase', 'Erase', 'X');
  add('blast', 'Blast', 'B');
  const sep1 = document.createElement('div'); sep1.className = 'sep'; bar.appendChild(sep1);
  for (const [id, def] of Object.entries(PARTS)) add(id, def.label, def.key, def.cost);
  const sep2 = document.createElement('div'); sep2.className = 'sep'; bar.appendChild(sep2);
  for (const [id, def] of Object.entries(LINK_TYPES)) add(id, def.label, def.key, def.cost);
  selectTool('drag');
}

function selectTool(id) {
  tools.setTool(id);
  document.querySelectorAll('.tool').forEach((el) => el.classList.toggle('active', el.dataset.tool === id));
  const def = PARTS[id] || LINK_TYPES[id];
  const hints = {
    drag: 'Drag: haul any part around by a corner. Precise, free, and the secret to good bridges.',
    erase: 'Erase: click a part you placed to remove it. Refunded while you are still building.',
    blast: 'Blast: click a bomb to set it off, or click anywhere for a puff of air.',
  };
  document.getElementById('hint').textContent = def ? def.hint : hints[id] || '';
}

// --- Tabs and buttons --------------------------------------------------------

function buildTabs() {
  const tabs = document.getElementById('tabs');
  ALL_MODES.forEach((def, i) => {
    const btn = document.createElement('button');
    btn.className = 'tab';
    btn.textContent = def.id === 'free' ? 'Free Yard' : `Mission ${i + 1}: ${def.name}`;
    btn.addEventListener('click', () => { sound.unlock(); loadMode(i); });
    tabs.appendChild(btn);
  });
}

function buildButtons() {
  document.getElementById('actionBtn').addEventListener('click', () => {
    sound.unlock();
    if (game.state === 'won' || game.state === 'lost') { loadMode(currentMode); return; }
    game.missionDef.action(game.world, game);
    if (game.state === 'building') game.state = 'running';
    refreshHud();
  });
  document.getElementById('resetBtn').addEventListener('click', () => loadMode(currentMode));
  document.getElementById('clearBtn').addEventListener('click', () => {
    for (const b of [...game.world.bodies]) {
      if (!b.data.locked) game.world.removeBody(b);
    }
    if (game.state === 'building') { game.spent = 0; refreshHud(); }
    game.say('Your parts are cleared. The mission pieces stay.');
  });
  const pauseBtn = document.getElementById('pauseBtn');
  pauseBtn.addEventListener('click', () => {
    game.paused = !game.paused;
    pauseBtn.textContent = game.paused ? 'Resume' : 'Pause';
    pauseBtn.classList.toggle('on', game.paused);
  });
  const slowBtn = document.getElementById('slowBtn');
  slowBtn.addEventListener('click', () => {
    game.slowmo = !game.slowmo;
    slowBtn.classList.toggle('on', game.slowmo);
  });
  const soundBtn = document.getElementById('soundBtn');
  soundBtn.addEventListener('click', () => {
    sound.unlock();
    sound.enabled = !sound.enabled;
    soundBtn.textContent = `Sound: ${sound.enabled ? 'on' : 'off'}`;
  });
}

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === ' ') {
    e.preventDefault();
    document.getElementById('actionBtn').click();
    return;
  }
  if (k === 'r') { tools.rotate(); return; }
  if (k === 'v') selectTool('drag');
  else if (k === 'x') selectTool('erase');
  else if (k === 'b') selectTool('blast');
  else if (k === 'p') document.getElementById('pauseBtn').click();
  else {
    for (const [id, def] of Object.entries(PARTS)) if (def.key.toLowerCase() === k) selectTool(id);
    for (const [id, def] of Object.entries(LINK_TYPES)) if (def.key.toLowerCase() === k) selectTool(id);
  }
});

// --- The loop ------------------------------------------------------------------

let last = performance.now();
let accumulator = 0;

function frame(now) {
  requestAnimationFrame(frame);
  let elapsed = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!game.paused) {
    let scale = game.slowmo ? 0.35 : 1;
    if (game.autoSlow > 0) { scale = Math.min(scale, 0.42); game.autoSlow -= elapsed; }
    accumulator += elapsed * scale;
    let steps = 0;
    while (accumulator >= STEP && steps < 5) {
      tools.applyDrag();
      game.world.step(STEP);
      game.time += STEP;
      accumulator -= STEP;
      steps++;
      for (const bomb of game.pendingBlasts.splice(0)) performBlast(bomb);
      if (game.missionDef) game.missionDef.update(game.world, game, STEP);
      // Rocket exhaust.
      for (const b of game.world.bodies) {
        if (b.kind === 'rocket' && b.data.burning && b.data.fuel > 0) {
          const tail = b.parts[2];
          fx.flame(tail.x, tail.y, -Math.sin(b.angle), Math.cos(b.angle));
          if (Math.random() < 0.3) fx.smoke(tail.x, tail.y + 8, 1);
        }
      }
    }
    if (steps === 5) accumulator = 0;
    fx.step(elapsed * scale);
    sound.thud(game.world.bigImpact);
    sound.creak(game.world.maxStrain);
  }
  const flag = game.missionDef && game.missionDef.flag;
  renderer.draw(game.world, fx, { zones: game.zones, ghost: tools.ghost(), dragLine: tools.dragLine() });
  if (flag) drawFlag(renderer.ctx, flag.x, flag.y);
}

// --- Shot mode: staged, frozen, deterministic ---------------------------------

if (shotName) {
  // The staged scenes still wear the full UI: toolbar, tabs and HUD are
  // part of what the screenshots must show.
  buildTabs();
  buildToolbar();
  buildButtons();
  const defsByShot = { cover: MISSIONS[0], collapse: MISSIONS[1], rocket: MISSIONS[2], build: FREE_YARD };
  const def = defsByShot[shotName] || MISSIONS[0];
  game.missionDef = def;
  document.getElementById('objective').textContent = def.objective;
  document.getElementById('actionBtn').textContent = def.actionLabel;
  const tabIndex = ALL_MODES.indexOf(def);
  document.querySelectorAll('.tab').forEach((el, i) => el.classList.toggle('active', i === tabIndex));
  game.say(`${def.name} — ${def.tagline}`);
  refreshHud();
  game.world = new World();
  game.zones = runShot(game.world, fx, shotName, Number(params.get('seed') || 7));
  const draw = () => {
    renderer.draw(game.world, fx, { zones: game.zones });
    if (shotName === 'rocket') drawFlag(renderer.ctx, 1150, 486);
    window.__shotReady = true;
  };
  requestAnimationFrame(draw);
} else {
  buildTabs();
  buildToolbar();
  buildButtons();
  loadMode(0);
  requestAnimationFrame(frame);
}

export { game };
