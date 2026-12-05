import { THRESHOLDS, type Thresholds } from '../config';
import type { Pool, TxWindow } from '../types';

/**
 * Orderflow skew and wash-volume screening.
 *
 * Skew is a count-based imbalance: (buys - sells) / (buys + sells), in [-1, 1].
 * GeckoTerminal does not split volume by side, so we use trade counts and also
 * report a wallet-based skew from distinct buyers vs sellers, which is harder
 * to fake with a single bot wallet.
 */

export function skew(buys: number, sells: number): number {
  const b = Math.max(0, buys || 0);
  const s = Math.max(0, sells || 0);
  const t = b + s;
  return t === 0 ? 0 : (b - s) / t;
}

export function tradeSkew(pool: Pool, window: TxWindow = 'h24'): number {
  const t = pool.tx[window];
  return skew(t.buys, t.sells);
}

export function walletSkew(pool: Pool, window: TxWindow = 'h24'): number {
  const t = pool.tx[window];
  return skew(t.buyers, t.sellers);
}

export function totalTrades(pool: Pool, window: TxWindow = 'h24'): number {
  const t = pool.tx[window];
  return t.buys + t.sells;
}

/**
 * Rough distinct-trader estimate. buyers + sellers double-counts wallets that
 * did both, so this is an upper bound; the churn ratio built on it is
 * therefore conservative (it under-flags rather than over-flags).
 */
export function traderUpperBound(pool: Pool, window: TxWindow = 'h24'): number {
  const t = pool.tx[window];
  return t.buyers + t.sellers;
}

export type WashFlag = 'dust' | 'organic' | 'elevated' | 'wash';

export function volumeToLiquidity(pool: Pool): number {
  if (pool.reserveUsd <= 0) return pool.volumeUsd.h24 > 0 ? Number.POSITIVE_INFINITY : 0;
  return pool.volumeUsd.h24 / pool.reserveUsd;
}

export function tradesPerTrader(pool: Pool): number {
  const traders = traderUpperBound(pool);
  const trades = totalTrades(pool);
  if (traders === 0) return trades > 0 ? Number.POSITIVE_INFINITY : 0;
  return trades / traders;
}

export function washFlag(pool: Pool, t: Thresholds = THRESHOLDS): WashFlag {
  if (pool.reserveUsd < t.dustLiquidityUsd) return 'dust';
  const r = volumeToLiquidity(pool);
  if (r > t.washRatio) return 'wash';
  if (r > t.elevatedRatio) return 'elevated';
  return 'organic';
}

export function isChurnSuspect(pool: Pool, t: Thresholds = THRESHOLDS): boolean {
  return pool.reserveUsd >= t.dustLiquidityUsd && tradesPerTrader(pool) > t.churnTradesPerTrader;
}

export interface WashSummary {
  screened: number;
  dust: number;
  organic: number;
  elevated: number;
  wash: number;
  churnSuspects: number;
  /** Share of screened (non-dust) 24h volume that sits in wash-flagged pools. */
  washVolumeShare: number;
}

export function summarizeWash(pools: readonly Pool[], t: Thresholds = THRESHOLDS): WashSummary {
  const s: WashSummary = { screened: 0, dust: 0, organic: 0, elevated: 0, wash: 0, churnSuspects: 0, washVolumeShare: 0 };
  let screenedVol = 0;
  let washVol = 0;
  for (const p of pools) {
    const f = washFlag(p, t);
    s[f] += 1;
    if (f === 'dust') continue;
    s.screened += 1;
    screenedVol += p.volumeUsd.h24;
    if (f === 'wash') washVol += p.volumeUsd.h24;
    if (isChurnSuspect(p, t)) s.churnSuspects += 1;
  }
  s.washVolumeShare = screenedVol > 0 ? washVol / screenedVol : 0;
  return s;
}
