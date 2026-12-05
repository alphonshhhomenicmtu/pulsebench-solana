/**
 * Shared domain types. Everything downstream of the parsers works on these
 * normalized shapes, so analytics code never touches raw API payloads.
 */

export type TxWindow = 'm5' | 'h1' | 'h6' | 'h24';

export interface TxCounts {
  buys: number;
  sells: number;
  buyers: number;
  sellers: number;
}

/** A single Solana DEX pool, normalized from a CoinGecko onchain / GeckoTerminal pool object. */
export interface Pool {
  address: string;
  name: string;
  dex: string;
  baseMint: string;
  quoteMint: string;
  createdAt: string | null;
  reserveUsd: number;
  fdvUsd: number | null;
  volumeUsd: Record<TxWindow, number>;
  priceChangePct: Record<TxWindow, number>;
  tx: Record<TxWindow, TxCounts>;
  /** Which list(s) the pool came from. */
  feeds: PoolFeed[];
}

export type PoolFeed = 'trending' | 'new' | 'top';

/** A coin row from /coins/markets, trimmed to what the rotation model needs. */
export interface MarketCoin {
  id: string;
  symbol: string;
  name: string;
  marketCapUsd: number;
  volume24hUsd: number;
  change24hPct: number | null;
  change7dPct: number | null;
}

export type SectorId = 'defi' | 'lst' | 'meme' | 'depin' | 'rwa';

export interface SectorDefinition {
  id: SectorId;
  label: string;
  /** CoinGecko category id used to pull members. */
  category: string;
  /** If true, members must be in the Solana-first membership set (see config). */
  intersectWithSolana: boolean;
}

export interface SectorBasket {
  sector: SectorId;
  coins: MarketCoin[];
}

/** live = fetched in this run; cached = fetched live earlier and reused (membership lists only); fixture = archived snapshot. */
export type SourceOrigin = 'live' | 'cached' | 'fixture';

/** One fetched endpoint, recorded for the citation block. API keys are never stored here. */
export interface SourceRecord {
  label: string;
  url: string;
  provider: 'CoinGecko' | 'GeckoTerminal';
  status: number;
  origin: SourceOrigin;
  fetchedAt: string;
}

export interface Snapshot {
  schema: 'pulsebench.snapshot.v1';
  capturedAt: string;
  network: 'solana';
  pools: Pool[];
  sectors: SectorBasket[];
  sources: SourceRecord[];
}
