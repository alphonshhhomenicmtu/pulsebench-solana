import { describe, expect, it } from 'vitest';
import { ApiError, backoffDelay, fetchJson, isRetryable, type HttpResponse, type Transport } from '../src/data/http';
import { collectSnapshot, isSnapshot, liveShare, solanaFirstIds } from '../src/data/snapshot';
import { rawPool, snapshot } from './fixtures';

const noSleep = async () => {};

function scripted(responses: HttpResponse[]): Transport & { calls: string[] } {
  const calls: string[] = [];
  const t = (async (url: string) => {
    calls.push(url);
    return responses.shift() ?? { status: 500, body: null };
  }) as Transport & { calls: string[] };
  t.calls = calls;
  return t;
}

describe('fetchJson retry policy', () => {
  it('retries 429 then succeeds', async () => {
    const t = scripted([{ status: 429, body: null }, { status: 200, body: { ok: 1 } }]);
    const res = await fetchJson('https://x.test/a', t, { sleep: noSleep });
    expect(res.body).toEqual({ ok: 1 });
    expect(t.calls).toHaveLength(2);
  });

  it('does not retry a 404', async () => {
    const t = scripted([{ status: 404, body: null }, { status: 200, body: {} }]);
    await expect(fetchJson('https://x.test/a', t, { sleep: noSleep })).rejects.toBeInstanceOf(ApiError);
    expect(t.calls).toHaveLength(1);
  });

  it('treats a 200 with a CoinGecko error body as that error', async () => {
    const t = scripted([{ status: 200, body: { status: { error_code: 429 } } }, { status: 200, body: [1] }]);
    const res = await fetchJson('https://x.test/a', t, { sleep: noSleep });
    expect(res.body).toEqual([1]);
  });

  it('gives up after the retry budget and redacts the key in the error', async () => {
    const t = scripted([{ status: 503, body: null }, { status: 503, body: null }, { status: 503, body: null }]);
    const err = await fetchJson('https://x.test/a?x_cg_demo_api_key=SECRET', t, { sleep: noSleep, retries: 2 }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(503);
    expect(err.url).not.toContain('SECRET');
    expect(t.calls).toHaveLength(3);
  });

  it('backoff doubles, caps, and honors Retry-After', () => {
    expect(backoffDelay(0, 1000, 10_000)).toBe(1000);
    expect(backoffDelay(3, 1000, 10_000)).toBe(8000);
    expect(backoffDelay(10, 1000, 10_000)).toBe(10_000);
    expect(backoffDelay(0, 1000, 60_000, 30)).toBe(30_000);
  });

  it('classifies retryable statuses', () => {
    expect([429, 500, 503, 0, 408].every(isRetryable)).toBe(true);
    expect([400, 401, 403, 404].some(isRetryable)).toBe(false);
  });
});

describe('collectSnapshot', () => {
  const markets = (ids: string[]) => ids.map((id) => ({ id, symbol: id, name: id, market_cap: 1e9, total_volume: 1e8 }));

  function liveTransport(): Transport {
    return async (url) => {
      const u = new URL(url);
      if (u.hostname === 'api.geckoterminal.com') {
        const tag = u.pathname.split('/').pop()!;
        return { status: 200, body: { data: [rawPool(`P-${tag}`), rawPool('SHARED')] } };
      }
      const cat = u.searchParams.get('category');
      if (cat === 'solana-ecosystem') return { status: 200, body: markets(['jup', 'ray', 'link', 'hnt']) };
      if (cat === 'ethereum-ecosystem') return { status: 200, body: markets(['link', 'aave']) };
      if (cat === 'decentralized-finance-defi') return { status: 200, body: markets(['jup', 'ray', 'link', 'aave']) };
      if (cat === 'depin') return { status: 200, body: markets(['hnt', 'render']) };
      return { status: 200, body: markets([`${cat}-coin`]) };
    };
  }

  it('builds a fully live snapshot with every source cited', async () => {
    const s = await collectSnapshot({ transport: liveTransport(), now: () => new Date('2026-12-05T12:00:00Z') });
    expect(isSnapshot(s)).toBe(true);
    expect(s.sources).toHaveLength(10);
    expect(liveShare(s)).toBe(1);
    expect(s.pools.find((p) => p.address === 'SHARED')!.feeds).toHaveLength(3);
  });

  it('keeps cross-chain sectors Solana-first (drops coins also on Ethereum)', async () => {
    const s = await collectSnapshot({ transport: liveTransport() });
    expect(s.sectors.find((b) => b.sector === 'defi')!.coins.map((c) => c.id)).toEqual(['jup', 'ray']);
    expect(s.sectors.find((b) => b.sector === 'depin')!.coins.map((c) => c.id)).toEqual(['hnt']);
  });

  it('falls back per endpoint to the archived snapshot and tags it', async () => {
    const fb = snapshot();
    const base = liveTransport();
    const flaky: Transport = async (url) => (url.includes('category=solana-meme-coins') ? { status: 429, body: null } : base(url));
    const s = await collectSnapshot({ transport: flaky, fallback: fb, fetch: { sleep: noSleep, retries: 1 } });
    const meme = s.sources.find((x) => x.label.includes('solana-meme-coins'))!;
    expect(meme.origin).toBe('fixture');
    expect(s.sectors.find((b) => b.sector === 'meme')!.coins).toEqual(fb.sectors.find((b) => b.sector === 'meme')!.coins);
    expect(liveShare(s)).toBeCloseTo(0.9, 12);
  });

  it('throws when an endpoint fails and there is no fallback', async () => {
    const dead: Transport = async () => ({ status: 500, body: null });
    await expect(collectSnapshot({ transport: dead, fetch: { sleep: noSleep, retries: 0 } })).rejects.toBeInstanceOf(ApiError);
  });

  it('reuses cached membership lists and skips those two requests', async () => {
    let calls = 0;
    const base = liveTransport();
    const counting: Transport = async (u) => {
      calls++;
      return base(u);
    };
    let saved: unknown = null;
    await collectSnapshot({ transport: counting, onMembership: (m) => (saved = m) });
    expect(calls).toBe(10);
    calls = 0;
    const s = await collectSnapshot({ transport: counting, membership: saved as never });
    expect(calls).toBe(8);
    expect(s.sources.filter((x) => x.origin === 'cached')).toHaveLength(2);
    expect(liveShare(s)).toBe(1);
  });

  it('never stores an API key in recorded sources', async () => {
    const s = await collectSnapshot({ transport: liveTransport(), access: { key: 'CG-SECRET-123', plan: 'demo' } });
    expect(JSON.stringify(s)).not.toContain('CG-SECRET-123');
  });

  it('solanaFirstIds subtracts the exclusion list', () => {
    expect([...solanaFirstIds(['a', 'b', 'c'], ['b'])]).toEqual(['a', 'c']);
  });
});
