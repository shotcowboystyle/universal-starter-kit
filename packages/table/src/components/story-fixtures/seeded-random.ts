/**
 * Seeded PRNG (mulberry32). Story fixtures must produce byte-identical rows on
 * every page load: `Math.random()` redraws derived values per capture, which
 * flaps the visual baselines. Determinism at the source keeps every pixel
 * under comparison, where a screenshot mask or delay would not.
 */
export const seededRandom = (seed: number) => {
  let state = seed;
  return () => {
    // oxlint-disable-next-line eslint/no-bitwise, unicorn/prefer-math-trunc -- mulberry32 needs int32 wrap-around, which Math.trunc does not do
    state = (state + 0x6d_2b_79_f5) | 0;
    // oxlint-disable-next-line eslint/no-bitwise -- mulberry32 is defined in 32-bit integer ops
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    // oxlint-disable-next-line eslint/no-bitwise -- mulberry32 is defined in 32-bit integer ops
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    // oxlint-disable-next-line eslint/no-bitwise -- mulberry32 is defined in 32-bit integer ops
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};
