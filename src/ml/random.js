// Seeded random numbers, so the dataset, the splits and the folds come out the
// same on every run (mulberry32 generator).

export function createRng(seed) {
  let state = seed >>> 0;
  let spareNormal = null;

  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Box-Muller transform: two uniform numbers give two normal ones.
  function normal(mean = 0, sd = 1) {
    if (spareNormal !== null) {
      const z = spareNormal;
      spareNormal = null;
      return mean + sd * z;
    }
    const u = 1 - next();
    const v = next();
    const r = Math.sqrt(-2 * Math.log(u));
    spareNormal = r * Math.sin(2 * Math.PI * v);
    return mean + sd * r * Math.cos(2 * Math.PI * v);
  }

  function uniform(min, max) {
    return min + (max - min) * next();
  }

  function int(maxExclusive) {
    return Math.floor(next() * maxExclusive);
  }

  return { next, normal, uniform, int };
}

// Fisher-Yates shuffle into a new array.
export function shuffle(items, rng) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
