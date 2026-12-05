import { describe, expect, it } from 'vitest';
import { apiErrorCode, mergePools, parseMarkets, parsePool, parsePoolList, stripNetworkPrefix, toNumber } from '../src/data/parse';
import { rawPool } from './fixtures';

describe('toNumber', () => {
  it('parses numeric strings and numbers, rejects junk', () => {
    expect(toNumber('50919.0491')).toBe(50919.0491);
    expect(toNumber(3)).toBe(3);
    expect(toNumber('')).toBeNull();
    expect(toNumber(null)).toBeNull();
    expect(toNumber('abc')).toBeNull();
    expect(toNumber(Number.NaN)).toBeNull();
    expect(toNumber(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('pool parsing (GeckoTerminal / CoinGecko onchain)', () => {
  it('normalizes a real-shaped pool object', () => {
    const p = parsePool(rawPool('6QBZTrQjWFe5o57yVivdHbjizXoWRV4pw5nZ9iCSgBby'), 'trending')!;
    expect(p.address).toBe('6QBZTrQjWFe5o57yVivdHbjizXoWRV4pw5nZ9iCSgBby');
    expect(p.dex).toBe('pumpswap');
    expect(p.reserveUsd).toBeCloseTo(50919.0491, 6);
    expect(p.volumeUsd.h24).toBeCloseTo(4189713.38, 4);
    expect(p.tx.h24).toEqual({ buys: 48052, sells: 38148, buyers: 10665, sellers: 10282 });
    expect(p.priceChangePct.h6).toBeCloseTo(-50.9, 6);
    expect(p.quoteMint).toBe('So11111111111111111111111111111111111111112');
    expect(p.feeds).toEqual(['trending']);
  });

  it('strips the network prefix from ids', () => {
    expect(stripNetworkPrefix('solana_ABC')).toBe('ABC');
    expect(stripNetworkPrefix('ABC')).toBe('ABC');
    expect(stripNetworkPrefix(undefined)).toBe('');
  });

  it('falls back to the id when attributes.address is missing', () => {
    const raw = rawPool('XYZ');
    delete (raw.attributes as Record<string, unknown>).address;
    expect(parsePool(raw, 'new')!.address).toBe('XYZ');
  });

  it('drops pools with missing or negative liquidity', () => {
    expect(parsePool(rawPool('A', { reserve_in_usd: null }), 'new')).toBeNull();
    expect(parsePool(rawPool('A', { reserve_in_usd: '-5' }), 'new')).toBeNull();
    expect(parsePool({ id: 'x' }, 'new')).toBeNull();
    expect(parsePool(null, 'new')).toBeNull();
  });

  it('tolerates missing nested blocks and bad dates', () => {
    const p = parsePool(rawPool('A', { transactions: undefined, volume_usd: null, pool_created_at: 'not a date' }), 'top')!;
    expect(p.tx.h1).toEqual({ buys: 0, sells: 0, buyers: 0, sellers: 0 });
    expect(p.volumeUsd.h24).toBe(0);
    expect(p.createdAt).toBeNull();
  });

  it('parsePoolList skips bad rows and returns [] for non-lists', () => {
    const list = parsePoolList({ data: [rawPool('A'), { junk: true }, rawPool('B')] }, 'top');
    expect(list.map((p) => p.address)).toEqual(['A', 'B']);
    expect(parsePoolList({ status: { error_code: 429 } }, 'top')).toEqual([]);
    expect(parsePoolList(null, 'top')).toEqual([]);
  });

  it('mergePools de-duplicates by address and unions feed tags', () => {
    const a = parsePoolList({ data: [rawPool('A'), rawPool('B')] }, 'new');
    const b = parsePoolList({ data: [rawPool('A', { reserve_in_usd: '99' })] }, 'trending');
    const merged = mergePools([a, b]);
    expect(merged).toHaveLength(2);
    const pa = merged.find((p) => p.address === 'A')!;
    expect(pa.feeds.sort()).toEqual(['new', 'trending']);
    expect(pa.reserveUsd).toBe(99);
  });
});

describe('markets parsing', () => {
  const rows = [
    { id: 'jupiter', symbol: 'jup', name: 'Jupiter', market_cap: 3e9, total_volume: 2e8, price_change_percentage_24h_in_currency: -2.5, price_change_percentage_7d_in_currency: -10 },
    { id: 'jupiter', symbol: 'jup', name: 'dupe', market_cap: 1, total_volume: 1 },
    { id: 'bad', market_cap: null, total_volume: 5 },
    { id: 'old-field', symbol: 'of', market_cap: 10, total_volume: 1, price_change_percentage_24h: 4 },
  ];

  it('keeps valid rows, uppercases symbols, de-duplicates ids', () => {
    const coins = parseMarkets(rows);
    expect(coins.map((c) => c.id)).toEqual(['jupiter', 'old-field']);
    expect(coins[0]).toMatchObject({ symbol: 'JUP', marketCapUsd: 3e9, change24hPct: -2.5, change7dPct: -10 });
  });

  it('falls back to price_change_percentage_24h when the in-currency field is absent', () => {
    expect(parseMarkets(rows)[1]!.change24hPct).toBe(4);
    expect(parseMarkets(rows)[1]!.change7dPct).toBeNull();
  });

  it('returns [] for error bodies', () => {
    expect(parseMarkets({ status: { error_code: 429 } })).toEqual([]);
  });
});

describe('apiErrorCode', () => {
  it('reads CoinGecko and JSON:API error shapes', () => {
    expect(apiErrorCode({ status: { error_code: 429, error_message: 'rate limit' } })).toBe(429);
    expect(apiErrorCode({ errors: [{ status: '404', title: 'Not Found' }] })).toBe(404);
    expect(apiErrorCode({ errors: [{}] })).toBe(400);
    expect(apiErrorCode({ data: [] })).toBeNull();
    expect(apiErrorCode([])).toBeNull();
  });
});
