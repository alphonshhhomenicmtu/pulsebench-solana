import { THRESHOLDS, type Thresholds } from '../config';
import type { Pool, Snapshot } from '../types';
import { summarizeWash, tradeSkew, walletSkew, washSensitivity, type WashSensitivityRow, type WashSummary } from './flow';
import { sectorRows, type SectorRow } from './rotation';
import { gini, hhi, median, sum, topShare } from './stats';
import { survivalCohorts, type CohortRow } from './survival';

/**
 * One call that turns a Snapshot into every number the observatory and the
 * research brief print. Pure and deterministic: same snapshot in, same report
 * out, which is what makes the SHA-256 digest meaningful.
 */

export interface ConcentrationReport {
  pools: number;
  totalLiquidityUsd: number;
  gini: number;
  hhi: number;
  top5Share: number;
  byDex: { dex: string; pools: number; liquidityUsd: number; share: number }[];
}

export interface FlowReport {
  medianTradeSkew: number;
  medianWalletSkew: number;
  /** Pools where wallets lean opposite to trades: often one wallet splitting orders. */
  divergentPools: number;
}

export interface CohortReport {
  capturedAt: string;
  poolCount: number;
  concentration: ConcentrationReport;
  flow: FlowReport;
  wash: WashSummary;
  washSensitivity: WashSensitivityRow[];
  survival: CohortRow[];
  sectors: SectorRow[];
  thresholds: Thresholds;
}

export function concentration(pools: readonly Pool[]): ConcentrationReport {
  const liq = pools.map((p) => p.reserveUsd);
  const total = sum(liq);
  const dexMap = new Map<string, { pools: number; liquidityUsd: number }>();
  for (const p of pools) {
    const d = dexMap.get(p.dex) ?? { pools: 0, liquidityUsd: 0 };
    d.pools += 1;
    d.liquidityUsd += p.reserveUsd;
    dexMap.set(p.dex, d);
  }
  const byDex = Array.from(dexMap.entries())
    .map(([dex, d]) => ({ dex, ...d, share: total > 0 ? d.liquidityUsd / total : 0 }))
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  return { pools: pools.length, totalLiquidityUsd: total, gini: gini(liq), hhi: hhi(liq), top5Share: topShare(liq, 5), byDex };
}

export function flowReport(pools: readonly Pool[], t: Thresholds = THRESHOLDS): FlowReport {
  const active = pools.filter((p) => p.reserveUsd >= t.dustLiquidityUsd && p.tx.h24.buys + p.tx.h24.sells > 0);
  let divergent = 0;
  for (const p of active) {
    const ts = tradeSkew(p);
    const ws = walletSkew(p);
    if (Math.abs(ts) >= 0.1 && Math.abs(ws) >= 0.1 && Math.sign(ts) !== Math.sign(ws)) divergent++;
  }
  return {
    medianTradeSkew: median(active.map((p) => tradeSkew(p))),
    medianWalletSkew: median(active.map((p) => walletSkew(p))),
    divergentPools: divergent,
  };
}

export function buildReport(snapshot: Snapshot, t: Thresholds = THRESHOLDS): CohortReport {
  const at = new Date(snapshot.capturedAt);
  return {
    capturedAt: snapshot.capturedAt,
    poolCount: snapshot.pools.length,
    concentration: concentration(snapshot.pools),
    flow: flowReport(snapshot.pools, t),
    wash: summarizeWash(snapshot.pools, t),
    washSensitivity: washSensitivity(snapshot.pools, [10, 15, 20, 30, 50], t),
    survival: survivalCohorts(snapshot.pools, at, t),
    sectors: sectorRows(snapshot.sectors),
    thresholds: t,
  };
}
