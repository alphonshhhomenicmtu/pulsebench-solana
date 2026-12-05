import { describe, expect, it } from 'vitest';
import { rankByAttention, rotationSignal, sectorRows } from '../src/analytics/rotation';
import { buildReport, concentration, flowReport } from '../src/analytics/report';
import { coin, pool, snapshot } from './fixtures';

describe('sector rotation', () => {
  const rows = sectorRows(snapshot().sectors);

  it('volume shares and market cap shares each sum to 1', () => {
    expect(rows.reduce((a, r) => a + r.volumeShare, 0)).toBeCloseTo(1, 12);
    expect(rows.reduce((a, r) => a + r.mcapShare, 0)).toBeCloseTo(1, 12);
  });

  it('attention premiums sum to 0', () => {
    expect(rows.reduce((a, r) => a + r.attentionPremium, 0)).toBeCloseTo(0, 12);
  });

  it('ranks the meme basket first when it trades far above its size', () => {
    expect(rankByAttention(rows)[0]!.sector).toBe('meme');
  });

  it('uses cap-weighted price changes', () => {
    const defi = rows.find((r) => r.sector === 'defi')!;
    expect(defi.change24hPct).toBeCloseTo((-2 * 3 + 1 * 1) / 4, 12);
    expect(defi.leader?.symbol).toBe('JUP');
    expect(defi.turnover).toBeCloseTo(3e8 / 4e9, 12);
  });

  it('returns null momentum when no coin has price data', () => {
    const rwa = rows.find((r) => r.sector === 'rwa')!;
    expect(rwa.change24hPct).toBeNull();
    expect(rotationSignal(rwa)).toBeNull();
  });

  it('rotation signal is 24h minus the average daily 7d move', () => {
    expect(rotationSignal({ change24hPct: 3, change7dPct: -14 })).toBe(5);
  });

  it('handles empty baskets without dividing by zero', () => {
    const r = sectorRows([{ sector: 'defi', coins: [] }, { sector: 'meme', coins: [coin('x', 0, 0)] }]);
    for (const row of r) {
      expect(row.volumeShare).toBe(0);
      expect(row.mcapShare).toBe(0);
      expect(row.turnover).toBe(0);
    }
  });
});

describe('concentration and flow report', () => {
  it('groups liquidity by DEX and sorts largest first', () => {
    const c = concentration([pool({ dex: 'orca', reserve: 100 }), pool({ dex: 'raydium', reserve: 300 }), pool({ dex: 'orca', reserve: 100 })]);
    expect(c.byDex[0]).toMatchObject({ dex: 'raydium', pools: 1, liquidityUsd: 300 });
    expect(c.byDex[1]).toMatchObject({ dex: 'orca', pools: 2 });
    expect(c.byDex.reduce((a, d) => a + d.share, 0)).toBeCloseTo(1, 12);
    expect(c.totalLiquidityUsd).toBe(500);
  });

  it('counts pools where trade and wallet skew disagree', () => {
    const f = flowReport([pool({ h24: [90, 10, 3, 30] }), pool({ h24: [60, 40, 30, 20] })]);
    expect(f.divergentPools).toBe(1);
  });

  it('buildReport is deterministic for the same snapshot', () => {
    const s = snapshot();
    expect(JSON.stringify(buildReport(s))).toBe(JSON.stringify(buildReport(s)));
    expect(buildReport(s).poolCount).toBe(3);
  });
});
