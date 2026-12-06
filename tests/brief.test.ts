import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildBrief, citationProblems, headlines, poolsToCsv } from '../src/brief/brief';
import { canonicalJson, digestOf, sha256Hex } from '../src/brief/digest';
import { buildReport } from '../src/analytics/report';
import { isSnapshot } from '../src/data/snapshot';
import { snapshot } from './fixtures';

describe('canonical JSON and digest', () => {
  it('sorts keys at every depth', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });

  it('rounds floats, maps non-finite to null, drops undefined', () => {
    expect(canonicalJson({ x: 0.1 + 0.2, y: Number.NaN, z: undefined, w: -0 })).toBe('{"w":0,"x":0.3,"y":null}');
  });

  it('matches the known SHA-256 test vector', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('digest is stable under key reordering and changes with any number', async () => {
    const s = snapshot();
    const shuffled = JSON.parse(JSON.stringify(s, Object.keys(s).reverse()));
    const d1 = await digestOf(s);
    expect(await digestOf({ ...shuffled, ...s })).toBe(d1);
    const edited = snapshot();
    edited.pools[0]!.reserveUsd += 1;
    expect(await digestOf(edited)).not.toBe(d1);
  });
});

describe('research brief', () => {
  it('passes the citation completeness check', async () => {
    const b = await buildBrief(snapshot());
    expect(citationProblems(b)).toEqual([]);
  });

  it('cites every endpoint URL, the timestamp, the digest and the attribution', async () => {
    const s = snapshot();
    const b = await buildBrief(s);
    for (const src of s.sources) expect(b.markdown).toContain(src.url);
    expect(b.markdown).toContain(s.capturedAt);
    expect(b.markdown).toContain(b.digest);
    expect(b.markdown).toContain('Data provided by CoinGecko');
    expect(b.markdown).toContain('https://www.coingecko.com/');
    expect(b.html).toContain('href="https://www.coingecko.com/"');
  });

  it('JSON export carries the digest method and parses back', async () => {
    const b = await buildBrief(snapshot());
    const j = JSON.parse(b.json);
    expect(j.sha256).toBe(b.digest);
    expect(j.digestMethod).toBe('sha256(canonicalJson(snapshot))');
    expect(j.attribution.url).toBe('https://www.coingecko.com/');
    expect(j.sources).toHaveLength(2);
  });

  it('flags a brief whose source leaks a key or is missing from the note', async () => {
    const b = await buildBrief(snapshot());
    const bad = { ...b, sources: [...b.sources, { ...b.sources[0]!, label: 'leaky', url: 'https://api.coingecko.com/api/v3/x?x_cg_pro_api_key=abc' }] };
    const problems = citationProblems(bad);
    expect(problems.some((p) => p.includes('leaks an API key'))).toBe(true);
    expect(problems.some((p) => p.includes('source not cited'))).toBe(true);
  });

  it('flags missing attribution and a malformed digest', async () => {
    const b = await buildBrief(snapshot());
    const problems = citationProblems({ ...b, markdown: b.markdown.replace(/Data provided by CoinGecko/g, ''), digest: 'xyz' });
    expect(problems).toContain('CoinGecko attribution missing');
    expect(problems).toContain('digest is not a SHA-256 hex string');
  });

  it('escapes HTML in pool and sector names', async () => {
    const s = snapshot();
    s.pools[0]!.name = '<script>alert(1)</script>';
    s.sources[0]!.label = '<img src=x>';
    const b = await buildBrief(s);
    expect(b.html).not.toContain('<script>alert');
    expect(b.html).not.toContain('<img src=x>');
  });

  it('writes headlines naming the hottest sector', () => {
    const h = headlines(buildReport(snapshot()));
    expect(h[0]).toMatch(/^Meme drew/);
    expect(h.length).toBeGreaterThanOrEqual(3);
  });

  it('works on the bundled real snapshot captured from the live APIs', async () => {
    const real = JSON.parse(readFileSync('web/public/fixtures/snapshot.json', 'utf8'));
    expect(isSnapshot(real)).toBe(true);
    expect(real.pools.length).toBeGreaterThan(30);
    const b = await buildBrief(real);
    expect(citationProblems(b)).toEqual([]);
    expect(b.report.concentration.gini).toBeGreaterThanOrEqual(0);
    expect(b.report.concentration.gini).toBeLessThanOrEqual(1);
    for (const r of b.report.sectors) expect(r.coins).toBeGreaterThan(0);
    expect(b.markdown).toContain('95% Wilson CI');
    expect(b.markdown).toContain('Threshold sensitivity:');
    expect(b.markdown).toContain('tamper-evident editorial provenance');
  });

  it('exports formula-safe CSV for analyst sidecar workflows', () => {
    const s = snapshot();
    s.pools[0]!.name = '=CMD() / SOL';
    const csv = poolsToCsv(s);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toContain('address,pool,dex,reserve_usd');
    expect(lines.length).toBe(s.pools.length + 1);
    expect(csv).toContain("'=CMD() / SOL");
    expect(csv).not.toContain(',=CMD()');
  });
});
