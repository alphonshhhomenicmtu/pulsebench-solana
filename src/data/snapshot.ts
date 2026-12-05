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

/** Category membership lists change slowly, so callers may cache them. */
export interface Membership {
  solana: string[];
  exclude: string[];
  sources: SourceRecord[];
}

export interface CollectOptions {
  transport: Transport;
  access?: ApiAccess;
  fallback?: Snapshot | null;
  fetch?: FetchOptions;
  now?: () => Date;
  /** Pause before each request, per provider, to stay under keyless rate limits. */
  spacingMs?: number | { CoinGecko: number; GeckoTerminal: number };
  /** Previously fetched membership lists; skips two requests when supplied. */
  membership?: Membership | null;
  onMembership?: (m: Membership) => void;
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
  const sources: SourceRecord[] = [];
  const poolLists: Pool[][] = [];
  const fb = opts.fallback ?? null;
  let first = true;

  const pace = async (provider: EndpointPair['provider']) => {
    const s = opts.spacingMs;
    const ms = typeof s === 'number' ? s : s ? s[provider] : 0;
    if (!first && ms > 0) await sleep(ms);
    first = false;
  };

  /** Fetch one endpoint; on failure, run `onFail` (fixture fallback) or rethrow. */
  const attempt = async <T>(ep: EndpointPair, parse: (body: unknown) => T, onFail: (() => T) | null): Promise<T> => {
    await pace(ep.provider);
    opts.onProgress?.(`Fetching ${ep.label}`);
    try {
      const res = await fetchJson(ep.requestUrl, opts.transport, opts.fetch);
      const out = parse(res.body);
      sources.push(record(ep, res.status, 'live', now().toISOString()));
      return out;
    } catch (err) {
      if (!fb || !onFail) throw err;
      const prev = fallbackSource(fb, ep);
      sources.push(record(ep, prev?.status ?? 200, 'fixture', prev?.fetchedAt ?? fb.capturedAt));
      return onFail();
    }
  };

  for (const feed of POOL_FEEDS) {
    const ep = poolsEndpoint(feed, opts.access);
    poolLists.push(
      await attempt(
        ep,
        (body) => parsePoolList(body, feed),
        () => fb!.pools.filter((p) => p.feeds.includes(feed)).map((p) => ({ ...p, feeds: [feed] })),
      ),
    );
  }

  // Solana-first membership set, used to keep cross-chain sectors honest.
  let solanaIds: Set<string> | null = null;
  const cached = opts.membership;
  if (cached && cached.solana.length > 0) {
    solanaIds = solanaFirstIds(cached.solana, cached.exclude);
    for (const s of cached.sources) sources.push({ ...s, origin: 'cached' });
  } else {
    const ecoEp = marketsEndpoint(SOLANA_ECOSYSTEM_CATEGORY, opts.access);
    const exEp = marketsEndpoint(EXCLUDE_ECOSYSTEM_CATEGORY, opts.access);
    const ids = (body: unknown) => parseMarkets(body).map((c) => c.id);
    const solana = await attempt<string[] | null>(ecoEp, ids, () => null);
    const exclude = await attempt<string[] | null>(exEp, ids, () => null);
    if (solana && exclude) {
      solanaIds = solanaFirstIds(solana, exclude);
      opts.onMembership?.({ solana, exclude, sources: sources.slice(-2) });
    }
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
    const coins = await attempt(
      ep,
      (body) => {
        const all = parseMarkets(body);
        return def.intersectWithSolana && solanaIds ? intersectSolana(all, solanaIds) : all;
      },
      fbBasket ? () => fbBasket.coins : null,
    );
    sectors.push({ sector: def.id, coins });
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

/** Share of sources fetched live in this run or from a recent live cache. */
export function liveShare(snapshot: Snapshot): number {
  if (snapshot.sources.length === 0) return 0;
  return snapshot.sources.filter((s) => s.origin !== 'fixture').length / snapshot.sources.length;
}

/** Cheap structural check for snapshots loaded from disk or localStorage. */
export function isSnapshot(v: unknown): v is Snapshot {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as Partial<Snapshot>;
  return s.schema === 'pulsebench.snapshot.v1' && Array.isArray(s.pools) && Array.isArray(s.sectors) && Array.isArray(s.sources);
}
