import { AGE_BUCKETS, THRESHOLDS, type Thresholds } from '../config';
import type { Pool } from '../types';
import { median, wilsonInterval } from './stats';

/**
 * Survival cohorts.
 *
 * A single snapshot cannot tell us how many pools died (dead pools drop out
 * of the feeds), so we report two separate things and label them honestly:
 *
 *  1. Point-in-time health by age bucket: of the pools we can see that are
 *     N hours old, what share still clear the liquidity and activity floor?
 *  2. True retention between two snapshots of the same pools, when the user
 *     (or the snapshot script) has an earlier capture to compare against.
 */

export type Health = 'alive' | 'fading' | 'dead';

export function ageHours(pool: Pool, at: Date): number | null {
  if (!pool.createdAt) return null;
  const ms = at.getTime() - Date.parse(pool.createdAt);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, ms / 3_600_000);
}

export function bucketFor(hours: number | null): string | null {
  if (hours === null || !Number.isFinite(hours) || hours < 0) return null;
  for (const b of AGE_BUCKETS) {
    if (hours >= b.minH && hours < b.maxH) return b.id;
  }
  return null;
}

export function health(pool: Pool, t: Thresholds = THRESHOLDS): Health {
  const tradesH1 = pool.tx.h1.buys + pool.tx.h1.sells;
  if (pool.reserveUsd >= t.aliveLiquidityUsd && tradesH1 >= t.aliveTradesH1) return 'alive';
  if (pool.reserveUsd >= t.dustLiquidityUsd) return 'fading';
  return 'dead';
}

export interface CohortRow {
  bucket: string;
  label: string;
  pools: number;
  alive: number;
  fading: number;
  dead: number;
  /** alive / pools, or null for an empty bucket. */
  aliveRate: number | null;
  /** 95% Wilson score confidence interval for aliveRate, or null for an empty bucket. */
  aliveCi95: [number, number] | null;
  medianLiquidityUsd: number;
  /** Median h24 price change, as a crude "did early buyers keep value" read. */
  medianChange24hPct: number;
}

export function survivalCohorts(pools: readonly Pool[], at: Date, t: Thresholds = THRESHOLDS): CohortRow[] {
  const groups = new Map<string, Pool[]>();
  for (const b of AGE_BUCKETS) groups.set(b.id, []);
  for (const p of pools) {
    const id = bucketFor(ageHours(p, at));
    if (id) groups.get(id)!.push(p);
  }
  return AGE_BUCKETS.map((b) => {
    const ps = groups.get(b.id)!;
    let alive = 0;
    let fading = 0;
    let dead = 0;
    for (const p of ps) {
      const h = health(p, t);
      if (h === 'alive') alive++;
      else if (h === 'fading') fading++;
      else dead++;
    }
    return {
      bucket: b.id,
      label: b.label,
      pools: ps.length,
      alive,
      fading,
      dead,
      aliveRate: ps.length ? alive / ps.length : null,
      aliveCi95: wilsonInterval(alive, ps.length),
      medianLiquidityUsd: median(ps.map((p) => p.reserveUsd)),
      medianChange24hPct: median(ps.map((p) => p.priceChangePct.h24)),
    };
  });
}

/** The minimum a pool needs for the retention ledger. */
export type LedgerPool = Pick<Pool, 'address' | 'name' | 'reserveUsd'>;

export interface RetentionRow {
  address: string;
  name: string;
  before: number;
  after: number;
  /** after / before. 0 means the liquidity is gone. */
  ratio: number;
}

export interface RetentionReport {
  matched: number;
  /** Pools present earlier but missing from the later feeds. Reported, not scored. */
  vanished: number;
  medianRetention: number | null;
  /** Share of earlier pools that kept at least half their liquidity. */
  keptHalfShare: number | null;
  elapsedHours: number;
  rows: RetentionRow[];
}

/**
 * Compare the same pools across two snapshots. Only pools with meaningful
 * liquidity in the earlier capture are tracked, so dust does not dominate.
 */
export function compareRetention(
  earlier: { capturedAt: string; pools: readonly LedgerPool[] },
  later: { capturedAt: string; pools: readonly LedgerPool[] },
  t: Thresholds = THRESHOLDS,
): RetentionReport {
  const now = new Map(later.pools.map((p) => [p.address, p]));
  const rows: RetentionRow[] = [];
  let vanished = 0;
  for (const p of earlier.pools) {
    if (p.reserveUsd < t.dustLiquidityUsd) continue;
    const q = now.get(p.address);
    if (!q) {
      // Missing from the later feed does not prove it died (it may just have
      // left the list). We keep it out of the ratio and report it separately.
      vanished++;
      continue;
    }
    rows.push({ address: p.address, name: p.name, before: p.reserveUsd, after: q.reserveUsd, ratio: q.reserveUsd / p.reserveUsd });
  }
  const ratios = rows.map((r) => r.ratio);
  const elapsed = (Date.parse(later.capturedAt) - Date.parse(earlier.capturedAt)) / 3_600_000;
  return {
    matched: rows.length,
    vanished,
    medianRetention: rows.length ? median(ratios) : null,
    keptHalfShare: rows.length ? ratios.filter((r) => r >= 0.5).length / rows.length : null,
    elapsedHours: Number.isFinite(elapsed) ? elapsed : 0,
    rows: rows.sort((a, b) => a.ratio - b.ratio),
  };
}
