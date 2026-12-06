import { describe, expect, it } from 'vitest';
import { clean, gini, hhi, median, quantile, sum, topShare, weightedMean, wilsonInterval } from '../src/analytics/stats';

/** Deterministic PRNG so the property tests are reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('gini', () => {
  it('is 0 for a perfectly equal distribution', () => {
    expect(gini([5, 5, 5, 5])).toBe(0);
  });

  it('is 0 for empty, single, and all-zero input', () => {
    expect(gini([])).toBe(0);
    expect(gini([42])).toBe(0);
    expect(gini([0, 0, 0])).toBe(0);
  });

  it('hits the (n-1)/n maximum when one entry holds everything', () => {
    expect(gini([0, 0, 0, 100])).toBeCloseTo(3 / 4, 12);
    expect(gini([0, 0, 0, 0, 0, 0, 0, 0, 0, 1])).toBeCloseTo(9 / 10, 12);
  });

  it('matches a hand-computed value', () => {
    // Mean absolute difference formula: sum|xi-xj| / (2 n^2 mean) for [1,2,3,4] = 20 / (2*16*2.5) = 0.25
    expect(gini([1, 2, 3, 4])).toBeCloseTo(0.25, 12);
  });

  it('is order invariant and scale invariant', () => {
    const xs = [3, 900, 12, 45, 7, 0, 3300];
    const g = gini(xs);
    expect(gini([...xs].reverse())).toBeCloseTo(g, 12);
    expect(gini(xs.map((x) => x * 1234.5))).toBeCloseTo(g, 10);
  });

  it('ignores negative, NaN and infinite values', () => {
    expect(gini([1, 2, 3, 4, -10, Number.NaN, Number.POSITIVE_INFINITY])).toBeCloseTo(0.25, 12);
  });

  it('stays within [0, 1] on 500 random distributions', () => {
    const r = rng(7);
    for (let i = 0; i < 500; i++) {
      const n = 1 + Math.floor(r() * 60);
      const xs = Array.from({ length: n }, () => (r() < 0.2 ? 0 : r() ** 4 * 1e7));
      const g = gini(xs);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
      expect(g).toBeLessThanOrEqual((n - 1) / n + 1e-12);
    }
  });

  it('rises when liquidity moves from a small pool to the largest (Pigou-Dalton)', () => {
    const before = [10, 20, 30, 40];
    const after = [5, 20, 30, 45];
    expect(gini(after)).toBeGreaterThan(gini(before));
  });
});

describe('hhi and topShare', () => {
  it('hhi is 1/n for equal shares and 1 for a monopoly', () => {
    expect(hhi([1, 1, 1, 1])).toBeCloseTo(0.25, 12);
    expect(hhi([0, 0, 9])).toBe(1);
    expect(hhi([])).toBe(0);
  });

  it('hhi stays within [1/n, 1] on random input', () => {
    const r = rng(11);
    for (let i = 0; i < 200; i++) {
      const n = 1 + Math.floor(r() * 40);
      const xs = Array.from({ length: n }, () => 1 + r() * 1000);
      const h = hhi(xs);
      expect(h).toBeGreaterThanOrEqual(1 / n - 1e-12);
      expect(h).toBeLessThanOrEqual(1 + 1e-12);
    }
  });

  it('topShare picks the largest entries and is monotonic in k', () => {
    const xs = [1, 50, 9, 40];
    expect(topShare(xs, 1)).toBeCloseTo(0.5, 12);
    expect(topShare(xs, 2)).toBeCloseTo(0.9, 12);
    expect(topShare(xs, 10)).toBe(1);
    expect(topShare(xs, 0)).toBe(0);
    expect(topShare([], 3)).toBe(0);
  });
});

describe('quantile, median, weightedMean', () => {
  it('interpolates linearly', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([10, 0], 0.25)).toBe(2.5);
    expect(median([5])).toBe(5);
    expect(median([])).toBe(0);
  });

  it('clamps q outside [0, 1]', () => {
    expect(quantile([1, 2, 3], -1)).toBe(1);
    expect(quantile([1, 2, 3], 9)).toBe(3);
  });

  it('weightedMean skips null values and non-positive weights', () => {
    expect(weightedMean([{ value: 10, weight: 3 }, { value: 0, weight: 1 }])).toBe(7.5);
    expect(weightedMean([{ value: null, weight: 5 }, { value: 4, weight: 1 }, { value: 100, weight: 0 }])).toBe(4);
    expect(weightedMean([{ value: null, weight: 1 }])).toBeNull();
  });

  it('clean and sum handle junk', () => {
    expect(clean([1, -1, Number.NaN, 2])).toEqual([1, 2]);
    expect(sum([])).toBe(0);
  });

  it('computes bounded 95% Wilson score confidence intervals including 0% and 100% edge cases', () => {
    expect(wilsonInterval(0, 0)).toBeNull();
    const zero = wilsonInterval(0, 20)!;
    expect(zero[0]).toBe(0);
    expect(zero[1]).toBeGreaterThan(0.1);
    expect(zero[1]).toBeLessThan(0.2);

    const full = wilsonInterval(20, 20)!;
    expect(full[0]).toBeGreaterThan(0.8);
    expect(full[1]).toBe(1);

    const mid = wilsonInterval(50, 100)!;
    expect(mid[0]).toBeCloseTo(0.4038, 3);
    expect(mid[1]).toBeCloseTo(0.5962, 3);
  });
});
