import { describe, expect, it } from 'vitest';
import {
  accessMode,
  COINGECKO_PRO_BASE,
  GECKOTERMINAL_BASE,
  maskKey,
  marketsEndpoint,
  poolsEndpoint,
  redactUrl,
} from '../src/data/endpoints';

const FAKE_KEY = 'CG-test-not-a-real-key-000';

describe('endpoint builders', () => {
  it('keyless pools go to the public GeckoTerminal API', () => {
    const ep = poolsEndpoint('trending');
    expect(ep.requestUrl).toBe(`${GECKOTERMINAL_BASE}/networks/solana/trending_pools`);
    expect(ep.citeUrl).toBe(ep.requestUrl);
    expect(ep.provider).toBe('GeckoTerminal');
    expect(poolsEndpoint('top').requestUrl.endsWith('/networks/solana/pools')).toBe(true);
    expect(poolsEndpoint('new').requestUrl.endsWith('/networks/solana/new_pools')).toBe(true);
  });

  it('a demo key routes pools through CoinGecko onchain on the public host', () => {
    const ep = poolsEndpoint('new', { key: FAKE_KEY, plan: 'demo' });
    expect(ep.provider).toBe('CoinGecko');
    expect(ep.requestUrl).toContain('https://api.coingecko.com/api/v3/onchain/networks/solana/new_pools');
    expect(ep.requestUrl).toContain(`x_cg_demo_api_key=${FAKE_KEY}`);
  });

  it('a pro key uses the pro host and pro parameter', () => {
    const ep = marketsEndpoint('depin', { key: FAKE_KEY, plan: 'pro' });
    expect(ep.requestUrl.startsWith(COINGECKO_PRO_BASE)).toBe(true);
    expect(ep.requestUrl).toContain('x_cg_pro_api_key=');
  });

  it('never puts the key in the citation URL', () => {
    for (const plan of ['demo', 'pro'] as const) {
      const a = { key: FAKE_KEY, plan };
      for (const ep of [poolsEndpoint('trending', a), marketsEndpoint('solana-meme-coins', a)]) {
        expect(ep.citeUrl).not.toContain(FAKE_KEY);
        expect(ep.citeUrl).not.toMatch(/api_key/);
      }
    }
  });

  it('markets URLs carry the parameters the rotation model needs', () => {
    const u = new URL(marketsEndpoint('liquid-staked-sol').citeUrl);
    expect(u.searchParams.get('category')).toBe('liquid-staked-sol');
    expect(u.searchParams.get('vs_currency')).toBe('usd');
    expect(u.searchParams.get('price_change_percentage')).toBe('24h,7d');
    expect(u.searchParams.get('per_page')).toBe('250');
  });

  it('treats blank keys as keyless', () => {
    expect(accessMode({ key: '   ' })).toBe('keyless');
    expect(accessMode(undefined)).toBe('keyless');
    expect(accessMode({ key: 'x' })).toBe('demo');
    expect(accessMode({ key: 'x', plan: 'pro' })).toBe('pro');
  });
});

describe('key redaction', () => {
  it('strips demo and pro key params but keeps everything else', () => {
    const url = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&x_cg_demo_api_key=${FAKE_KEY}&category=depin`;
    const r = redactUrl(url);
    expect(r).not.toContain(FAKE_KEY);
    expect(r).toContain('category=depin');
    expect(redactUrl(`https://pro-api.coingecko.com/api/v3/x?x_cg_pro_api_key=${FAKE_KEY}`)).not.toContain(FAKE_KEY);
  });

  it('leaves clean URLs untouched', () => {
    const u = 'https://api.geckoterminal.com/api/v2/networks/solana/pools';
    expect(redactUrl(u)).toBe(u);
  });

  it('still redacts strings that are not valid URLs', () => {
    expect(redactUrl(`/relative?x_cg_demo_api_key=${FAKE_KEY}&a=1`)).not.toContain(FAKE_KEY);
  });

  it('masks keys for display', () => {
    expect(maskKey(FAKE_KEY)).toBe('CG-t************');
    expect(maskKey('abc')).toBe('****');
    expect(maskKey('')).toBe('');
  });
});
