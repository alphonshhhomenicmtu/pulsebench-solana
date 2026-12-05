import { describe, expect, it } from 'vitest';
import { buildMemo, detectWallet, explorerTxUrl, isBase58Address, MAX_MEMO_BYTES, parseMemo } from '../src/solana/memo';
import { baselineFor, parseHistory, pushHistory, toEntry } from '../src/data/history';
import { escapeHtml, mdCell, pct, ratio, shortAddr, signedPct, signedPts, usd } from '../src/format';
import { snapshot } from './fixtures';

const D = 'f'.repeat(64);

describe('Devnet memo attestation payload', () => {
  it('builds a compact, parseable memo', () => {
    const m = buildMemo(D, '2026-12-05T11:14:52Z');
    expect(m).toBe(`pulsebench:v1:sha256=${D}:t=2026-12-05T11:14:52.000Z`);
    expect(new TextEncoder().encode(m).length).toBeLessThanOrEqual(MAX_MEMO_BYTES);
    expect(parseMemo(m)).toEqual({ digest: D, capturedAt: '2026-12-05T11:14:52.000Z' });
  });

  it('rejects bad digests and timestamps', () => {
    expect(() => buildMemo('abc', '2026-12-05T00:00:00Z')).toThrow();
    expect(() => buildMemo(D.toUpperCase(), '2026-12-05T00:00:00Z')).toThrow();
    expect(() => buildMemo(D, 'yesterday')).toThrow();
    expect(parseMemo('hello')).toBeNull();
  });

  it('links to the Devnet explorer', () => {
    expect(explorerTxUrl('5abc')).toBe('https://explorer.solana.com/tx/5abc?cluster=devnet');
    expect(explorerTxUrl('5abc', 'mainnet-beta')).toBe('https://explorer.solana.com/tx/5abc');
  });

  it('validates base58 addresses', () => {
    expect(isBase58Address('So11111111111111111111111111111111111111112')).toBe(true);
    expect(isBase58Address('0OIl-not-base58')).toBe(false);
  });

  it('detects Phantom and Solflare providers, or none', () => {
    const phantom = { phantom: { solana: { isPhantom: true, connect: async () => {} } } };
    const solflare = { solflare: { isSolflare: true, connect: async () => {} } };
    expect(detectWallet(phantom)?.name).toBe('Phantom');
    expect(detectWallet(solflare)?.name).toBe('Solflare');
    expect(detectWallet({})).toBeNull();
  });
});

describe('snapshot history', () => {
  const e = (t: string) => ({ capturedAt: t, pools: [] });

  it('appends, de-duplicates, sorts, and caps', () => {
    let h = pushHistory([], e('2026-12-05T10:00:00Z'));
    h = pushHistory(h, e('2026-12-05T09:00:00Z'));
    h = pushHistory(h, e('2026-12-05T10:00:00Z'));
    expect(h.map((x) => x.capturedAt)).toEqual(['2026-12-05T09:00:00Z', '2026-12-05T10:00:00Z']);
    for (let i = 0; i < 10; i++) h = pushHistory(h, e(`2026-12-05T1${i}:30:00Z`), 4);
    expect(h).toHaveLength(4);
  });

  it('picks the newest baseline at least N minutes older', () => {
    const h = [e('2026-12-05T10:00:00Z'), e('2026-12-05T11:00:00Z'), e('2026-12-05T11:58:00Z')];
    expect(baselineFor(h, '2026-12-05T12:00:00Z', 5)?.capturedAt).toBe('2026-12-05T11:00:00Z');
    expect(baselineFor(h, '2026-12-05T10:01:00Z', 5)).toBeNull();
  });

  it('parses stored history defensively', () => {
    expect(parseHistory(null)).toEqual([]);
    expect(parseHistory('{oops')).toEqual([]);
    expect(parseHistory('[{"capturedAt":"x","pools":[]},{"bad":1}]')).toHaveLength(1);
  });

  it('stores only what the ledger needs', () => {
    const entry = toEntry(snapshot());
    expect(Object.keys(entry.pools[0]!).sort()).toEqual(['address', 'name', 'reserveUsd']);
  });
});

describe('formatting', () => {
  it('formats USD with magnitude suffixes', () => {
    expect(usd(1_234)).toBe('$1.2K');
    expect(usd(43_400_000)).toBe('$43.4M');
    expect(usd(4.5e9)).toBe('$4.5B');
    expect(usd(-2e6)).toBe('-$2.0M');
    expect(usd(12)).toBe('$12');
    expect(usd(Number.NaN)).toBe('n/a');
  });

  it('formats percentages, points, and ratios', () => {
    expect(pct(0.377)).toBe('37.7%');
    expect(pct(null)).toBe('n/a');
    expect(signedPct(2.04)).toBe('+2.0%');
    expect(signedPct(-3)).toBe('-3.0%');
    expect(signedPts(0.229)).toBe('+22.9 pts');
    expect(ratio(84.81)).toBe('84.8x');
    expect(ratio(Number.POSITIVE_INFINITY)).toBe('inf');
  });

  it('escapes HTML and Markdown table cells', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    expect(mdCell('A | B\nC')).toBe('A \\| B C');
    expect(shortAddr('So11111111111111111111111111111111111111112')).toBe('So11...1112');
  });
});
