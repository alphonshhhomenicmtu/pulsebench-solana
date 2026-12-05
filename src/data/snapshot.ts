import { EXCLUDE_ECOSYSTEM_CATEGORY, SECTORS, SOLANA_ECOSYSTEM_CATEGORY } from '../config';
import type { MarketCoin, Pool, PoolFeed, SectorBasket, Snapshot, SourceRecord } from '../types';
import { marketsEndpoint, poolsEndpoint, redactUrl, type ApiAccess, type EndpointPair } from './endpoints';
import { fetchJson, type FetchOptions, type Transport } from './http';
import { mergePools, parseMarkets, parsePoolList } from './parse';

/**
 * Builds one Snapshot from live endpoints. If an endpoint fails after retries
 * and a fallback snapshot is supplied, the matching slice of the fallback is
 * used instead and its source is tagged origin "fixture". The UI and every
 * exported brief show that tag, so a reader always knows what was live.
 */

export interface CollectOptions {
  transport: Transport;
  access?: ApiAccess;
  fallback?: Snapshot | null;
  fetch?: FetchOptions;
  now?: () => Date;
  /** Pause between requests, to stay under keyless rate limits. */
  spacingMs?: number;
  onProgress?: (msg: string) => void;
}

const POOL_FEEDS: readonly PoolFeed[] = ['trending', 'new', 'top'];

function record(ep: EndpointPair, status: number, origin: SourceRecord['origin'], fetchedAt: string): SourceRecord {
  return { label: ep.label, url: redactUrl(ep.citeUrl), provider: ep.provider, status, origin, fetchedAt };
}

function fallbackSource(fallback: Snapshot | null | undefined, ep: EndpointPair): SourceRecord | undefined {
  return fallback?.sources.find((s) => s.label === ep.label);
}

export function intersectSolana(coins: MarketCoin[], solanaIds: Set<string>): MarketCoin[] {
  return coins.filter((c) => solanaIds.has(c.id));
}

/** solana-ecosystem minus ethereum-ecosystem. */
export function solanaFirstIds(solana: readonly string[], exclude: readonly string[]): Set<string> {
  const ex = new Set(exclude);
  return new Set(solana.filter((id) => !ex.has(id)));
}

export async function collectSnapshot(opts: CollectOptions): Promise<Snapshot> {
  const now = opts.now ?? (() => new Date());
  const sleep = opts.fetch?.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const spacing = opts.spacingMs ?? 0;
  const sources: SourceRecord[] = [];
  const poolLists: Pool[][] = [];
  const fb = opts.fallback ?? null;
  let first = true;

  const pace = async () => {
    if (!first && spacing > 0) await sleep(spacing);
    first = false;
  };

  for (const feed of POOL_FEEDS) {
    const ep = poolsEndpoint(feed, opts.access);
    await pace();
    opts.onProgress?.(`Fetching ${ep.label}`);
    try {
      const res = await fetchJson(ep.requestUrl, opts.transport, opts.fetch);
      poolLists.push(parsePoolList(res.body, feed));
      sources.push(record(ep, res.status, 'live', now().toISOString()));
    } catch (err) {
      if (!fb) throw err;
      poolLists.push(fb.pools.filter((p) => p.feeds.includes(feed)).map((p) => ({ ...p, feeds: [feed] })));
      const prev = fallbackSource(fb, ep);
      sources.push(record(ep, prev?.status ?? 200, 'fixture', prev?.fetchedAt ?? fb.capturedAt));
    }
  }

  // Solana-first membership list, used to keep cross-chain sectors honest.
  let solanaIds: Set<string> | null = null;
  const membership: { ids: string[] | null; ep: EndpointPair }[] = [
    { ids: null, ep: marketsEndpoint(SOLANA_ECOSYSTEM_CATEGORY, opts.access) },
    { ids: null, ep: marketsEndpoint(EXCLUDE_ECOSYSTEM_CATEGORY, opts.access) },
  ];
  for (const m of membership) {
    await pace();
    opts.onProgress?.(`Fetching ${m.ep.label}`);
    try {
      const res = await fetchJson(m.ep.requestUrl, opts.transport, opts.fetch);
      m.ids = parseMarkets(res.body).map((c) => c.id);
      sources.push(record(m.ep, res.status, 'live', now().toISOString()));
    } catch (err) {
      if (!fb) throw err;
      const prev = fallbackSource(fb, m.ep);
      sources.push(record(m.ep, prev?.status ?? 200, 'fixture', prev?.fetchedAt ?? fb.capturedAt));
    }
  }
  if (membership[0]!.ids && membership[1]!.ids) {
    solanaIds = solanaFirstIds(membership[0]!.ids, membership[1]!.ids);
  }

  const sectors: SectorBasket[] = [];
  for (const def of SECTORS) {
    const ep = marketsEndpoint(def.category, opts.access);
    const fbBasket = fb?.sectors.find((s) => s.sector === def.id);
    if (def.intersectWithSolana && !solanaIds) {
      // Without the membership list we cannot filter honestly; reuse the fallback slice.
      if (!fbBasket || !fb) throw new Error(`No Solana membership list for ${def.id}`);
      sectors.push({ sector: def.id, coins: fbBasket.coins });
      const prev = fallbackSource(fb, ep);
      sources.push(record(ep, prev?.status ?? 200, 'fixture', prev?.fetchedAt ?? fb.capturedAt));
      continue;
    }
    await pace();
    opts.onProgress?.(`Fetching ${ep.label}`);
    try {
      const res = await fetchJson(ep.requestUrl, opts.transport, opts.fetch);
      let coins = parseMarkets(res.body);
      if (def.intersectWithSolana && solanaIds) coins = intersectSolana(coins, solanaIds);
      sectors.push({ sector: def.id, coins });
      sources.push(record(ep, res.status, 'live', now().toISOString()));
    } catch (err) {
      if (!fbBasket || !fb) throw err;
      sectors.push({ sector: def.id, coins: fbBasket.coins });
      const prev = fallbackSource(fb, ep);
      sources.push(record(ep, prev?.status ?? 200, 'fixture', prev?.fetchedAt ?? fb.capturedAt));
    }
  }

  return {
    schema: 'pulsebench.snapshot.v1',
    capturedAt: now().toISOString(),
    network: 'solana',
    pools: mergePools(poolLists),
    sectors,
    sources,
  };
}

export function liveShare(snapshot: Snapshot): number {
  if (snapshot.sources.length === 0) return 0;
  return snapshot.sources.filter((s) => s.origin === 'live').length / snapshot.sources.length;
}

/** Cheap structural check for snapshots loaded from disk or localStorage. */
export function isSnapshot(v: unknown): v is Snapshot {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as Partial<Snapshot>;
  return s.schema === 'pulsebench.snapshot.v1' && Array.isArray(s.pools) && Array.isArray(s.sectors) && Array.isArray(s.sources);
}
