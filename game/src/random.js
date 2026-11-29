// random.js — a tiny seeded random number generator.
//
// The sandbox uses this instead of Math.random wherever a scene is built, so
// the screenshot scenes (and any mission layout that jitters a stack) come out
// the same on every load. mulberry32 is small, fast and good enough for
// placing crates and picking dust colours.

export function makeRng(seed) {
  let state = (seed >>> 0) || 1;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range(min, max) {
      return min + next() * (max - min);
    },
    int(min, max) {
      return Math.floor(min + next() * (max - min + 1));
    },
    pick(list) {
      return list[Math.floor(next() * list.length) % list.length];
    },
    jitter(amount) {
      return (next() * 2 - 1) * amount;
    },
  };
}
