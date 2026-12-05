import type { SectorDefinition } from './types';

/**
 * Every threshold the analytics use lives here, so the methodology section of
 * a research brief can print the exact numbers a reader needs to reproduce it.
 */
export const THRESHOLDS = {
  /** Vol/Liq above this is flagged as likely wash or bot churn. */
  washRatio: 20,
  /** Vol/Liq above this (but below washRatio) is "elevated". */
  elevatedRatio: 5,
  /** Pools with less liquidity than this are dust: ratios on them are noise. */
  dustLiquidityUsd: 1_000,
  /** Minimum liquidity for a pool to count as "alive". */
  aliveLiquidityUsd: 5_000,
  /** Minimum trades in the last hour for a pool to count as "alive". */
  aliveTradesH1: 5,
  /** Trades per unique trader (24h) above this hints at a small set of wallets churning. */
  churnTradesPerTrader: 30,
} as const;

export type Thresholds = { -readonly [K in keyof typeof THRESHOLDS]: number };

export const SECTORS: readonly SectorDefinition[] = [
  { id: 'defi', label: 'DeFi', category: 'decentralized-finance-defi', intersectWithSolana: true },
  { id: 'lst', label: 'Liquid Staked SOL', category: 'liquid-staked-sol', intersectWithSolana: false },
  { id: 'meme', label: 'Meme', category: 'solana-meme-coins', intersectWithSolana: false },
  { id: 'depin', label: 'DePIN', category: 'depin', intersectWithSolana: true },
  { id: 'rwa', label: 'RWA', category: 'real-world-assets-rwa', intersectWithSolana: true },
] as const;

/**
 * "Solana-first" membership: CoinGecko's solana-ecosystem tag minus anything
 * also tagged ethereum-ecosystem. Without the subtraction, bridged multichain
 * tokens (LINK, AAVE, tokenized treasuries) swamp the DeFi and RWA baskets and
 * the chart stops describing Solana. Both lists are the top 250 by market cap.
 */
export const SOLANA_ECOSYSTEM_CATEGORY = 'solana-ecosystem';
export const EXCLUDE_ECOSYSTEM_CATEGORY = 'ethereum-ecosystem';

/** Age buckets for survival cohorts, in hours. Upper bound is exclusive. */
export const AGE_BUCKETS: readonly { id: string; label: string; minH: number; maxH: number }[] = [
  { id: 'lt1h', label: '< 1h', minH: 0, maxH: 1 },
  { id: '1to6h', label: '1-6h', minH: 1, maxH: 6 },
  { id: '6to24h', label: '6-24h', minH: 6, maxH: 24 },
  { id: '1to7d', label: '1-7d', minH: 24, maxH: 24 * 7 },
  { id: '7to30d', label: '7-30d', minH: 24 * 7, maxH: 24 * 30 },
  { id: 'gt30d', label: '> 30d', minH: 24 * 30, maxH: Number.POSITIVE_INFINITY },
];

export const ATTRIBUTION = {
  text: 'Data provided by CoinGecko',
  url: 'https://www.coingecko.com/',
} as const;
