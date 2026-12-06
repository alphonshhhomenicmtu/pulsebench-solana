import { describe, expect, it } from 'vitest';
import { AGE_BUCKETS } from '../src/config';
import { ageHours, bucketFor, compareRetention, health, survivalCohorts } from '../src/analytics/survival';
import { AT, pool } from './fixtures';

const at = new Date(AT);

describe('age and bucketing', () => {
  it('computes age in hours from pool_created_at', () => {
    expect(ageHours(pool({ ageH: 3 }), at)).toBeCloseTo(3, 9);
    expect(ageHours(pool({ ageH: null }), at)).toBeNull();
  });

  it('clamps future creation times to age 0', () => {
    const p = { ...pool(), createdAt: '2026-12-06T00:00:00Z' };
    expect(ageHours(p, at)).toBe(0);
  });

  it('assigns lower bounds inclusive, upper bounds exclusive', () => {
    expect(bucketFor(0)).toBe('lt1h');
    expect(bucketFor(0.999)).toBe('lt1h');
    expect(bucketFor(1)).toBe('1to6h');
    expect(bucketFor(24)).toBe('1to7d');
    expect(bucketFor(24 * 30)).toBe('gt30d');
    expect(bucketFor(1e9)).toBe('gt30d');
  });

  it('returns null for missing or invalid ages', () => {
    expect(bucketFor(null)).toBeNull();
    expect(bucketFor(-1)).toBeNull();
    expect(bucketFor(Number.NaN)).toBeNull();
  });

  it('buckets tile the whole positive axis with no gaps or overlaps', () => {
    for (let i = 1; i < AGE_BUCKETS.length; i++) {
      expect(AGE_BUCKETS[i]!.minH).toBe(AGE_BUCKETS[i - 1]!.maxH);
    }
    expect(AGE_BUCKETS[0]!.minH).toBe(0);
    expect(AGE_BUCKETS[AGE_BUCKETS.length - 1]!.maxH).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('pool health', () => {
  it('needs both liquidity and recent trades to be alive', () => {
    expect(health(pool({ reserve: 5_000, h1: [3, 2] }))).toBe('alive');
    expect(health(pool({ reserve: 5_000, h1: [2, 2] }))).toBe('fading');
    expect(health(pool({ reserve: 4_999, h1: [100, 100] }))).toBe('fading');
    expect(health(pool({ reserve: 999, h1: [100, 100] }))).toBe('dead');
  });
});

describe('survival cohorts', () => {
  const pools = [
    pool({ ageH: 0.2, reserve: 800 }),
    pool({ ageH: 0.5, reserve: 9_000 }),
    pool({ ageH: 0.7, reserve: 2_000, h1: [0, 0] }),
    pool({ ageH: 3, reserve: 60_000 }),
    pool({ ageH: 100, reserve: 1_000_000 }),
    pool({ ageH: null, reserve: 1_000_000 }),
  ];
  const rows = survivalCohorts(pools, at);

  it('returns one row per bucket in order', () => {
    expect(rows.map((r) => r.bucket)).toEqual(AGE_BUCKETS.map((b) => b.id));
  });

  it('alive + fading + dead equals pool count in every bucket', () => {
    for (const r of rows) expect(r.alive + r.fading + r.dead).toBe(r.pools);
  });

  it('drops pools with no creation time rather than guessing', () => {
    expect(rows.reduce((a, r) => a + r.pools, 0)).toBe(5);
  });

  it('computes the alive rate per bucket and null for empty buckets', () => {
    const young = rows.find((r) => r.bucket === 'lt1h')!;
    expect(young).toMatchObject({ pools: 3, alive: 1, fading: 1, dead: 1 });
    expect(young.aliveRate).toBeCloseTo(1 / 3, 12);
    expect(rows.find((r) => r.bucket === '6to24h')!.aliveRate).toBeNull();
  });

  it('keeps alive rate within [0, 1]', () => {
    for (const r of rows) if (r.aliveRate !== null) expect(r.aliveRate).toBeGreaterThanOrEqual(0), expect(r.aliveRate).toBeLessThanOrEqual(1);
  });

  it('attaches valid 95% Wilson CIs bracketing aliveRate for non-empty buckets and null for empty buckets', () => {
    for (const r of rows) {
      if (r.pools === 0) {
        expect(r.aliveCi95).toBeNull();
      } else {
        expect(r.aliveCi95).not.toBeNull();
        expect(r.aliveCi95![0]).toBeLessThanOrEqual(r.aliveRate!);
        expect(r.aliveCi95![1]).toBeGreaterThanOrEqual(r.aliveRate!);
      }
    }
  });
});

describe('retention ledger', () => {
  const t0 = '2026-12-05T10:00:00.000Z';
  const t1 = '2026-12-05T12:00:00.000Z';
  const before = [
    { address: 'A', name: 'A', reserveUsd: 10_000 },
    { address: 'B', name: 'B', reserveUsd: 20_000 },
    { address: 'C', name: 'C', reserveUsd: 50_000 },
    { address: 'D', name: 'D', reserveUsd: 100 }, // dust, not tracked
  ];
  const after = [
    { address: 'A', name: 'A', reserveUsd: 2_000 },
    { address: 'B', name: 'B', reserveUsd: 30_000 },
    { address: 'D', name: 'D', reserveUsd: 0 },
  ];
  const rep = compareRetention({ capturedAt: t0, pools: before }, { capturedAt: t1, pools: after });

  it('matches pools by address and reports vanished ones separately', () => {
    expect(rep.matched).toBe(2);
    expect(rep.vanished).toBe(1);
  });

  it('computes ratios, median, and kept-half share', () => {
    expect(rep.rows.map((r) => r.ratio)).toEqual([0.2, 1.5]);
    expect(rep.medianRetention).toBeCloseTo(0.85, 12);
    expect(rep.keptHalfShare).toBe(0.5);
    expect(rep.elapsedHours).toBe(2);
  });

  it('returns nulls when nothing matches', () => {
    const empty = compareRetention({ capturedAt: t0, pools: [] }, { capturedAt: t1, pools: after });
    expect(empty.medianRetention).toBeNull();
    expect(empty.keptHalfShare).toBeNull();
  });
});
