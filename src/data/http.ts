import { redactUrl } from './endpoints';
import { apiErrorCode } from './parse';

/**
 * Minimal fetch layer with retry and backoff. The transport is injectable so
 * tests can drive it without the network, and so the browser and the Node
 * snapshot script share the exact same code path.
 */

export interface HttpResponse {
  status: number;
  body: unknown;
  retryAfterSec?: number;
}

export type Transport = (url: string) => Promise<HttpResponse>;

export interface FetchOptions {
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly url: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function isRetryable(status: number): boolean {
  return status === 429 || status === 408 || (status >= 500 && status <= 599) || status === 0;
}

/** Exponential backoff, honoring Retry-After when the server sends one. */
export function backoffDelay(attempt: number, base: number, max: number, retryAfterSec?: number): number {
  if (retryAfterSec !== undefined && Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
    return Math.min(max, retryAfterSec * 1000);
  }
  return Math.min(max, base * 2 ** attempt);
}

export const browserTransport: Transport = async (url) => {
  try {
    // Keep public GET requests CORS-simple (no extra headers => zero OPTIONS preflight).
    const res = await fetch(url);
    const ra = res.headers.get('retry-after');
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status, body, retryAfterSec: ra ? Number(ra) : undefined };
  } catch {
    // Network failure or CORS rejection: surface as status 0 so it is retried.
    return { status: 0, body: null };
  }
};

export async function fetchJson(url: string, transport: Transport, opts: FetchOptions = {}): Promise<{ status: number; body: unknown }> {
  const retries = opts.retries ?? 2;
  const base = opts.baseDelayMs ?? 1500;
  const max = opts.maxDelayMs ?? 12_000;
  const sleep = opts.sleep ?? defaultSleep;

  let last: HttpResponse = { status: 0, body: null };
  for (let attempt = 0; attempt <= retries; attempt++) {
    last = await transport(url);
    // CoinGecko sometimes answers 200 with an error body; treat that as the embedded code.
    const embedded = apiErrorCode(last.body);
    const status = last.status === 200 && embedded !== null ? embedded : last.status;
    if (status >= 200 && status < 300) return { status, body: last.body };
    if (!isRetryable(status) || attempt === retries) {
      throw new ApiError(`Request failed with status ${status}`, status, redactUrl(url));
    }
    await sleep(backoffDelay(attempt, base, max, last.retryAfterSec));
  }
  throw new ApiError(`Request failed with status ${last.status}`, last.status, redactUrl(url));
}
