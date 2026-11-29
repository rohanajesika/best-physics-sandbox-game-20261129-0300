// audio.js — Breakwright's sound, synthesised with WebAudio.
//
// No audio files ship with the game: thuds are filtered noise bursts whose
// weight follows the impact, creaks are a bending sawtooth whose pitch
// follows the worst link strain, and the explosion is noise plus a falling
// sine. Everything is created lazily on the first user gesture, and the
// whole module is a no-op when sound is muted or unavailable.

export class SoundKit {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.lastThud = 0;
    this.lastCreak = 0;
  }

  unlock() {
    if (this.ctx || typeof window === 'undefined') return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch {
      this.ctx = null;
    }
  }

  get ready() {
    return this.enabled && this.ctx && this.ctx.state !== 'suspended';
  }

  burst({ dur = 0.15, freq = 400, q = 1, gain = 0.2, type = 'lowpass', slideTo = null }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (slideTo) filter.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(t);
  }

  tone({ freq = 220, dur = 0.2, type = 'sine', gain = 0.15, slideTo = null, delay = 0 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  thud(strength) {
    const now = performance.now();
    if (now - this.lastThud < 70) return;
    this.lastThud = now;
    const s = Math.min(1, strength / 9);
    this.burst({ dur: 0.1 + s * 0.12, freq: 160 + s * 240, gain: 0.05 + s * 0.22 });
  }

  creak(strain) {
    const now = performance.now();
    if (now - this.lastCreak < 240 || strain < 0.22) return;
    this.lastCreak = now;
    this.tone({
      freq: 90 + strain * 160, dur: 0.22, type: 'sawtooth',
      gain: 0.015 + strain * 0.03, slideTo: 70 + strain * 120,
    });
  }

  snap() {
    this.burst({ dur: 0.07, freq: 2400, q: 2, gain: 0.16, type: 'bandpass' });
    this.tone({ freq: 320, dur: 0.09, type: 'square', gain: 0.05, slideTo: 90 });
  }

  explosion() {
    this.burst({ dur: 0.7, freq: 900, gain: 0.5, slideTo: 60 });
    this.tone({ freq: 110, dur: 0.6, type: 'sine', gain: 0.4, slideTo: 34 });
  }

  pop() {
    this.burst({ dur: 0.05, freq: 1500, q: 3, gain: 0.2, type: 'bandpass' });
  }

  place() {
    this.tone({ freq: 520, dur: 0.06, type: 'triangle', gain: 0.08 });
  }

  click() {
    this.tone({ freq: 760, dur: 0.04, type: 'triangle', gain: 0.05 });
  }

  jingle(win = true) {
    const notes = win ? [523, 659, 784, 1046] : [392, 330, 262];
    notes.forEach((f, i) => this.tone({ freq: f, dur: 0.22, type: 'triangle', gain: 0.12, delay: i * 0.11 }));
  }
}
