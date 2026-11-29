/** sfc32 PRNG seeded from the first 16 bytes of `seed` (little-endian uint32 ×4, zero-padded). Returns values in [0,1). */
export function rngFromSeed(seed: Uint8Array): () => number {
  const bytes = new Uint8Array(16);
  bytes.set(seed.subarray(0, 16));
  const view = new DataView(bytes.buffer);
  let a = view.getUint32(0, true);
  let b = view.getUint32(4, true);
  let c = view.getUint32(8, true);
  let d = view.getUint32(12, true);

  const next = (): number => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };

  for (let i = 0; i < 15; i++) next();
  return next;
}

/** Fisher–Yates shuffle; returns a new array, input is untouched. */
export function shuffle<T>(items: readonly T[], seed: Uint8Array): T[] {
  const out = [...items];
  const rng = rngFromSeed(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
