import type { MarketCoin, Pool, PoolFeed, Snapshot, TxCounts } from '../src/types';

export const AT = '2026-12-05T12:00:00.000Z';

const tx = (buys = 0, sells = 0, buyers = 0, sellers = 0): TxCounts => ({ buys, sells, buyers, sellers });

export interface PoolOpts {
  address?: string;
  name?: string;
  dex?: string;
  reserve?: number;
  vol24?: number;
  ageH?: number | null;
  h1?: [number, number];
  h24?: [number, number, number, number];
  change24?: number;
  feeds?: PoolFeed[];
}

let n = 0;
export function pool(o: PoolOpts = {}): Pool {
  n += 1;
  const created = o.ageH === null ? null : new Date(Date.parse(AT) - (o.ageH ?? 48) * 3_600_000).toISOString();
  const h24 = o.h24 ?? [100, 80, 40, 30];
  const h1 = o.h1 ?? [10, 8];
  return {
    address: o.address ?? `Pool${n}xxxxxxxxxxxxxxxxxxxxxxxxxxxxx`,
    name: o.name ?? `TKN${n} / SOL`,
    dex: o.dex ?? 'raydium',
    baseMint: `Base${n}`,
    quoteMint: 'So11111111111111111111111111111111111111112',
    createdAt: created,
    reserveUsd: o.reserve ?? 50_000,
    fdvUsd: null,
    volumeUsd: { m5: 0, h1: 0, h6: 0, h24: o.vol24 ?? 100_000 },
    priceChangePct: { m5: 0, h1: 0, h6: 0, h24: o.change24 ?? 0 },
    tx: { m5: tx(), h1: tx(h1[0], h1[1]), h6: tx(), h24: tx(...h24) },
    feeds: o.feeds ?? ['top'],
  };
}

export function coin(id: string, mcap: number, vol: number, c24: number | null = 0, c7: number | null = 0): MarketCoin {
  return { id, symbol: id.toUpperCase(), name: id, marketCapUsd: mcap, volume24hUsd: vol, change24hPct: c24, change7dPct: c7 };
}

export function snapshot(over: Partial<Snapshot> = {}): Snapshot {
  return {
    schema: 'pulsebench.snapshot.v1',
    capturedAt: AT,
    network: 'solana',
    pools: [pool({ reserve: 1_000_000, vol24: 2_000_000 }), pool({ reserve: 20_000, vol24: 900_000, ageH: 0.5 }), pool({ reserve: 500, vol24: 50 })],
    sectors: [
      { sector: 'defi', coins: [coin('jup', 3e9, 2e8, -2, -10), coin('ray', 1e9, 1e8, 1, 5)] },
      { sector: 'lst', coins: [coin('jitosol', 2e9, 5e7, -1, -3)] },
      { sector: 'meme', coins: [coin('bonk', 1e9, 4e8, 6, 2)] },
      { sector: 'depin', coins: [coin('hnt', 5e8, 2e7, 0, -4)] },
      { sector: 'rwa', coins: [coin('prcl', 2e8, 1e7, null, null)] },
    ],
    sources: [
      { label: 'Solana top pools', url: 'https://api.geckoterminal.com/api/v2/networks/solana/pools', provider: 'GeckoTerminal', status: 200, origin: 'live', fetchedAt: AT },
      { label: 'Markets: depin', url: 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=depin', provider: 'CoinGecko', status: 200, origin: 'live', fetchedAt: AT },
    ],
    ...over,
  };
}

/** Raw JSON:API pool as GeckoTerminal / CoinGecko onchain return it. */
export function rawPool(address: string, over: Record<string, unknown> = {}) {
  return {
    id: `solana_${address}`,
    type: 'pool',
    attributes: {
      address,
      name: 'BONK / SOL',
      pool_created_at: '2026-12-04T05:32:38Z',
      fdv_usd: '427246.2693',
      reserve_in_usd: '50919.0491',
      price_change_percentage: { m5: '-11.8', h1: '-15.5', h6: '-50.9', h24: '-16.7' },
      volume_usd: { m5: '3225.37', h1: '22518.04', h6: '265548.24', h24: '4189713.38' },
      transactions: {
        m5: { buys: 50, sells: 31, buyers: 36, sellers: 23 },
        h1: { buys: 279, sells: 232, buyers: 144, sellers: 158 },
        h6: { buys: 3170, sells: 2536, buyers: 1123, sellers: 1226 },
        h24: { buys: 48052, sells: 38148, buyers: 10665, sellers: 10282 },
      },
      ...over,
    },
    relationships: {
      base_token: { data: { id: 'solana_4nudep46jxo3zfFX17dtVGDSrw2PGGHuVioxXLbypump', type: 'token' } },
      quote_token: { data: { id: 'solana_So11111111111111111111111111111111111111112', type: 'token' } },
      dex: { data: { id: 'pumpswap', type: 'dex' } },
    },
  };
}
