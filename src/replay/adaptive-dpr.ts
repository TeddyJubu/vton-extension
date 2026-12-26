export function createAdaptiveDpr(native: number) {
  const max = Math.min(2, native);
  const min = Math.min(0.75, max);
  let ratio = max;
  let slow = 0;
  let fast = 0;
  return {
    get ratio() { return ratio; },
    sample(durationMs: number) {
      slow = durationMs > 16.7 ? slow + 1 : 0;
      fast = durationMs < 8 ? fast + 1 : 0;
      if (slow === 8) ratio = Math.max(min, ratio - 0.25);
      if (fast === 45) ratio = Math.min(max, ratio + 0.25);
      if (slow === 8 || fast === 45) slow = fast = 0;
      return ratio;
    },
  };
}
