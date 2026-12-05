import { SECTORS } from '../config';
import type { SectorBasket, SectorId } from '../types';
import { sum, weightedMean } from './stats';

/**
 * Sector narrative rotation.
 *
 * For each Solana sector basket we compute its share of combined market cap
 * and combined 24h volume. "Attention premium" is volume share minus market
 * cap share: positive means the sector trades more than its size suggests,
 * which is usually where a narrative is heating up. Momentum is the
 * cap-weighted 24h and 7d price change of the basket.
 *
 * A coin can sit in two sectors (e.g. a DeFi token that is also an LST
 * governance token). Shares are computed over the sum of baskets, so overlap
 * is counted in both; the brief states this.
 */

export interface SectorRow {
  sector: SectorId;
  label: string;
  coins: number;
  marketCapUsd: number;
  volume24hUsd: number;
  mcapShare: number;
  volumeShare: number;
  attentionPremium: number;
  /** Volume / market cap, a turnover rate. */
  turnover: number;
  change24hPct: number | null;
  change7dPct: number | null;
  leader: { symbol: string; volume24hUsd: number } | null;
}

export function sectorRows(baskets: readonly SectorBasket[]): SectorRow[] {
  const rows = baskets.map((b) => {
    const def = SECTORS.find((s) => s.id === b.sector);
    const mcap = sum(b.coins.map((c) => c.marketCapUsd));
    const vol = sum(b.coins.map((c) => c.volume24hUsd));
    const lead = [...b.coins].sort((x, y) => y.volume24hUsd - x.volume24hUsd)[0];
    return {
      sector: b.sector,
      label: def?.label ?? b.sector,
      coins: b.coins.length,
      marketCapUsd: mcap,
      volume24hUsd: vol,
      mcapShare: 0,
      volumeShare: 0,
      attentionPremium: 0,
      turnover: mcap > 0 ? vol / mcap : 0,
      change24hPct: weightedMean(b.coins.map((c) => ({ value: c.change24hPct, weight: c.marketCapUsd }))),
      change7dPct: weightedMean(b.coins.map((c) => ({ value: c.change7dPct, weight: c.marketCapUsd }))),
      leader: lead ? { symbol: lead.symbol, volume24hUsd: lead.volume24hUsd } : null,
    };
  });
  const totalMcap = sum(rows.map((r) => r.marketCapUsd));
  const totalVol = sum(rows.map((r) => r.volume24hUsd));
  for (const r of rows) {
    r.mcapShare = totalMcap > 0 ? r.marketCapUsd / totalMcap : 0;
    r.volumeShare = totalVol > 0 ? r.volume24hUsd / totalVol : 0;
    r.attentionPremium = r.volumeShare - r.mcapShare;
  }
  return rows;
}

/**
 * Rotation signal: today's move minus the average daily move over the week.
 * Positive means the sector is speeding up against its own weekly trend
 * (money rotating in); negative means it is cooling off. We deliberately do
 * not scale the 24h move up to a week, because that just amplifies one day
 * of noise.
 */
export function rotationSignal(row: Pick<SectorRow, 'change24hPct' | 'change7dPct'>): number | null {
  if (row.change24hPct === null || row.change7dPct === null) return null;
  return row.change24hPct - row.change7dPct / 7;
}

export function rankByAttention(rows: readonly SectorRow[]): SectorRow[] {
  return [...rows].sort((a, b) => b.attentionPremium - a.attentionPremium);
}
