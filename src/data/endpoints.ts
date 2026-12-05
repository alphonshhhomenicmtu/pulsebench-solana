/**
 * Endpoint builders. Three access modes:
 *
 *  - keyless: pools from the public GeckoTerminal API, markets from the public
 *    CoinGecko API. No account needed.
 *  - demo:    CoinGecko Demo key, everything (including onchain pools) through
 *             api.coingecko.com.
 *  - pro:     CoinGecko Analyst / Pro key through pro-api.coingecko.com.
 *
 * Each builder returns two URLs: the one we actually request (which may carry
 * a key) and the one we cite (which never does).
 */

export type ApiPlan = 'demo' | 'pro';

export interface ApiAccess {
  key?: string;
  plan?: ApiPlan;
}

export interface EndpointPair {
  label: string;
  provider: 'CoinGecko' | 'GeckoTerminal';
  requestUrl: string;
  citeUrl: string;
}

export const GECKOTERMINAL_BASE = 'https://api.geckoterminal.com/api/v2';
export const COINGECKO_PUBLIC_BASE = 'https://api.coingecko.com/api/v3';
export const COINGECKO_PRO_BASE = 'https://pro-api.coingecko.com/api/v3';

const KEY_PARAMS = ['x_cg_demo_api_key', 'x_cg_pro_api_key'] as const;

export function hasKey(access: ApiAccess | undefined): access is Required<ApiAccess> {
  return Boolean(access?.key && access.key.trim().length > 0);
}

export function accessMode(access: ApiAccess | undefined): 'keyless' | ApiPlan {
  if (!hasKey(access)) return 'keyless';
  return access.plan === 'pro' ? 'pro' : 'demo';
}

function coingeckoBase(access: ApiAccess | undefined): string {
  return accessMode(access) === 'pro' ? COINGECKO_PRO_BASE : COINGECKO_PUBLIC_BASE;
}

function withKey(url: string, access: ApiAccess | undefined): string {
  if (!hasKey(access)) return url;
  const param = accessMode(access) === 'pro' ? 'x_cg_pro_api_key' : 'x_cg_demo_api_key';
  const u = new URL(url);
  u.searchParams.set(param, access.key.trim());
  return u.toString();
}

/** Remove any API key query parameter. Used on every URL that leaves the fetch layer. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    let touched = false;
    for (const p of KEY_PARAMS) {
      if (u.searchParams.has(p)) {
        u.searchParams.delete(p);
        touched = true;
      }
    }
    return touched ? u.toString() : url;
  } catch {
    return url.replace(/([?&])x_cg_(demo|pro)_api_key=[^&]*/g, '$1').replace(/[?&]$/, '');
  }
}

/** Mask a secret for display: keeps the first 4 characters only. */
export function maskKey(key: string): string {
  const k = key.trim();
  if (k.length === 0) return '';
  if (k.length <= 4) return '****';
  return `${k.slice(0, 4)}${'*'.repeat(Math.min(12, k.length - 4))}`;
}

export type PoolList = 'trending' | 'new' | 'top';

const POOL_PATH: Record<PoolList, string> = {
  trending: 'trending_pools',
  new: 'new_pools',
  top: 'pools',
};

const POOL_LABEL: Record<PoolList, string> = {
  trending: 'Solana trending pools',
  new: 'Solana new pools',
  top: 'Solana top pools',
};

export function poolsEndpoint(list: PoolList, access?: ApiAccess): EndpointPair {
  const path = `networks/solana/${POOL_PATH[list]}`;
  if (!hasKey(access)) {
    const url = `${GECKOTERMINAL_BASE}/${path}`;
    return { label: POOL_LABEL[list], provider: 'GeckoTerminal', requestUrl: url, citeUrl: url };
  }
  const url = `${coingeckoBase(access)}/onchain/${path}`;
  return { label: POOL_LABEL[list], provider: 'CoinGecko', requestUrl: withKey(url, access), citeUrl: url };
}

export function marketsEndpoint(category: string, access?: ApiAccess, perPage = 250): EndpointPair {
  const u = new URL(`${coingeckoBase(access)}/coins/markets`);
  u.searchParams.set('vs_currency', 'usd');
  u.searchParams.set('category', category);
  u.searchParams.set('order', 'market_cap_desc');
  u.searchParams.set('per_page', String(perPage));
  u.searchParams.set('page', '1');
  u.searchParams.set('price_change_percentage', '24h,7d');
  const cite = u.toString();
  return {
    label: `Markets: ${category}`,
    provider: 'CoinGecko',
    requestUrl: withKey(cite, access),
    citeUrl: cite,
  };
}
