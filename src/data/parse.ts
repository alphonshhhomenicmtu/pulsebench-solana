import type { MarketCoin, Pool, PoolFeed, TxCounts, TxWindow } from '../types';

/**
 * Parsers for CoinGecko onchain / GeckoTerminal (JSON:API shape, shared by
 * both) and CoinGecko /coins/markets. Both APIs send most numbers as strings
 * and occasionally null, so every field goes through a tolerant converter.
 * A malformed row is dropped, never allowed to poison the snapshot.
 */

const WINDOWS: readonly TxWindow[] = ['m5', 'h1', 'h6', 'h24'];

export function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function num0(value: unknown): number {
  return toNumber(value) ?? 0;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** "solana_ABC" -> "ABC". GeckoTerminal prefixes ids with the network. */
export function stripNetworkPrefix(id: unknown): string {
  if (typeof id !== 'string') return '';
  const i = id.indexOf('_');
  return i >= 0 ? id.slice(i + 1) : id;
}

function parseTx(raw: unknown): TxCounts {
  const r = isRecord(raw) ? raw : {};
  return {
    buys: num0(r.buys),
    sells: num0(r.sells),
    buyers: num0(r.buyers),
    sellers: num0(r.sellers),
  };
}

function relId(rel: unknown, key: string): string {
  if (!isRecord(rel)) return '';
  const node = rel[key];
  if (!isRecord(node) || !isRecord(node.data)) return '';
  return typeof node.data.id === 'string' ? node.data.id : '';
}

export function parsePool(raw: unknown, feed: PoolFeed): Pool | null {
  if (!isRecord(raw) || !isRecord(raw.attributes)) return null;
  const a = raw.attributes;
  const address = typeof a.address === 'string' ? a.address : stripNetworkPrefix(raw.id);
  if (!address) return null;
  const reserve = toNumber(a.reserve_in_usd);
  if (reserve === null || reserve < 0) return null;

  const vol = isRecord(a.volume_usd) ? a.volume_usd : {};
  const chg = isRecord(a.price_change_percentage) ? a.price_change_percentage : {};
  const txs = isRecord(a.transactions) ? a.transactions : {};

  const volumeUsd = {} as Record<TxWindow, number>;
  const priceChangePct = {} as Record<TxWindow, number>;
  const tx = {} as Record<TxWindow, TxCounts>;
  for (const w of WINDOWS) {
    volumeUsd[w] = Math.max(0, num0(vol[w]));
    priceChangePct[w] = num0(chg[w]);
    tx[w] = parseTx(txs[w]);
  }

  const created = typeof a.pool_created_at === 'string' && !Number.isNaN(Date.parse(a.pool_created_at))
    ? a.pool_created_at
    : null;

  return {
    address,
    name: typeof a.name === 'string' ? a.name : address.slice(0, 8),
    dex: stripNetworkPrefix(relId(raw.relationships, 'dex')) || relId(raw.relationships, 'dex') || 'unknown',
    baseTokenAddress: stripNetworkPrefix(relId(raw.relationships, 'base_token')),
    quoteTokenAddress: stripNetworkPrefix(relId(raw.relationships, 'quote_token')),
    createdAt: created,
    reserveUsd: reserve,
    fdvUsd: toNumber(a.fdv_usd),
    volumeUsd,
    priceChangePct,
    tx,
    feeds: [feed],
  };
}

/** Parse a JSON:API pool list. Returns [] for anything that is not one. */
export function parsePoolList(payload: unknown, feed: PoolFeed): Pool[] {
  if (!isRecord(payload) || !Array.isArray(payload.data)) return [];
  const out: Pool[] = [];
  for (const row of payload.data) {
    const p = parsePool(row, feed);
    if (p) out.push(p);
  }
  return out;
}

/**
 * Merge pool lists from several feeds. A pool that shows up in both "new" and
 * "trending" is kept once, with both feed tags, and the freshest numbers
 * (the later list wins on metrics).
 */
export function mergePools(lists: Pool[][]): Pool[] {
  const byAddr = new Map<string, Pool>();
  for (const list of lists) {
    for (const p of list) {
      const prev = byAddr.get(p.address);
      if (!prev) {
        byAddr.set(p.address, { ...p, feeds: [...p.feeds] });
      } else {
        const feeds = Array.from(new Set([...prev.feeds, ...p.feeds]));
        byAddr.set(p.address, { ...p, feeds });
      }
    }
  }
  return Array.from(byAddr.values());
}

export function parseMarketCoin(raw: unknown): MarketCoin | null {
  if (!isRecord(raw) || typeof raw.id !== 'string') return null;
  const mcap = toNumber(raw.market_cap);
  const vol = toNumber(raw.total_volume);
  if (mcap === null || vol === null || mcap < 0 || vol < 0) return null;
  return {
    id: raw.id,
    symbol: typeof raw.symbol === 'string' ? raw.symbol.toUpperCase() : raw.id,
    name: typeof raw.name === 'string' ? raw.name : raw.id,
    marketCapUsd: mcap,
    volume24hUsd: vol,
    change24hPct: toNumber(raw.price_change_percentage_24h_in_currency ?? raw.price_change_percentage_24h),
    change7dPct: toNumber(raw.price_change_percentage_7d_in_currency),
  };
}

export function parseMarkets(payload: unknown): MarketCoin[] {
  if (!Array.isArray(payload)) return [];
  const out: MarketCoin[] = [];
  const seen = new Set<string>();
  for (const row of payload) {
    const c = parseMarketCoin(row);
    if (c && !seen.has(c.id)) {
      seen.add(c.id);
      out.push(c);
    }
  }
  return out;
}

/** Detect a CoinGecko error body such as {"status":{"error_code":429,...}}. */
export function apiErrorCode(payload: unknown): number | null {
  if (!isRecord(payload)) return null;
  if (isRecord(payload.status) && typeof payload.status.error_code === 'number') {
    return payload.status.error_code;
  }
  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    const first = payload.errors[0];
    if (isRecord(first)) {
      const s = toNumber(first.status);
      if (s !== null) return s;
    }
    return 400;
  }
  return null;
}
