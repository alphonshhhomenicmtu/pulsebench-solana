/**
 * Small, dependency-free statistics helpers. Inputs are sanitized: negative,
 * NaN, and infinite values are dropped rather than silently skewing results.
 */

export function clean(values: readonly number[]): number[] {
  return values.filter((v) => Number.isFinite(v) && v >= 0);
}

export function sum(values: readonly number[]): number {
  let s = 0;
  for (const v of values) s += v;
  return s;
}

/**
 * Gini coefficient of a non-negative distribution, in [0, 1).
 * 0 means every pool holds the same liquidity; values near 1 mean one pool
 * holds almost all of it. Uses the sorted-rank formula, O(n log n).
 * For n values the maximum attainable is (n - 1) / n.
 */
export function gini(values: readonly number[]): number {
  const xs = clean(values).sort((a, b) => a - b);
  const n = xs.length;
  if (n < 2) return 0;
  const total = sum(xs);
  if (total === 0) return 0;
  let weighted = 0;
  for (let i = 0; i < n; i++) weighted += (i + 1) * xs[i]!;
  const g = (2 * weighted) / (n * total) - (n + 1) / n;
  return Math.min(1, Math.max(0, g));
}

/** Herfindahl-Hirschman index on shares, in [1/n, 1]. Returns 0 for empty input. */
export function hhi(values: readonly number[]): number {
  const xs = clean(values);
  const total = sum(xs);
  if (total === 0) return 0;
  let h = 0;
  for (const v of xs) h += (v / total) ** 2;
  return h;
}

/** Share of the total held by the largest k entries, in [0, 1]. */
export function topShare(values: readonly number[], k: number): number {
  const xs = clean(values).sort((a, b) => b - a);
  const total = sum(xs);
  if (total === 0 || k <= 0) return 0;
  return sum(xs.slice(0, k)) / total;
}

/** Linear-interpolated quantile, q in [0, 1]. */
export function quantile(values: readonly number[], q: number): number {
  const xs = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (xs.length === 0) return 0;
  const qq = Math.min(1, Math.max(0, q));
  const pos = (xs.length - 1) * qq;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = xs[lo]!;
  const b = xs[hi]!;
  return a + (b - a) * (pos - lo);
}

export function median(values: readonly number[]): number {
  return quantile(values, 0.5);
}

/** Weighted mean that ignores entries with a null value or non-positive weight. */
export function weightedMean(pairs: readonly { value: number | null; weight: number }[]): number | null {
  let wsum = 0;
  let acc = 0;
  for (const p of pairs) {
    if (p.value === null || !Number.isFinite(p.value) || !(p.weight > 0)) continue;
    wsum += p.weight;
    acc += p.value * p.weight;
  }
  return wsum === 0 ? null : acc / wsum;
}
