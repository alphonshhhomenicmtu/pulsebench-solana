import { describe, expect, it } from 'vitest';
import { THRESHOLDS } from '../src/config';
import {
  isChurnSuspect,
  skew,
  summarizeWash,
  tradeSkew,
  tradesPerTrader,
  volumeToLiquidity,
  walletSkew,
  washFlag,
  washSensitivity,
} from '../src/analytics/flow';
import { pool } from './fixtures';

describe('orderflow skew', () => {
  it('is +1 for all buys, -1 for all sells, 0 for balanced or empty', () => {
    expect(skew(10, 0)).toBe(1);
    expect(skew(0, 10)).toBe(-1);
    expect(skew(7, 7)).toBe(0);
    expect(skew(0, 0)).toBe(0);
  });

  it('matches (b - s) / (b + s)', () => {
    expect(skew(48052, 38148)).toBeCloseTo((48052 - 38148) / (48052 + 38148), 12);
  });

  it('is antisymmetric and bounded', () => {
    for (const [b, s] of [[1, 2], [100, 3], [5, 5000], [0, 1]] as const) {
      expect(skew(b, s)).toBeCloseTo(-skew(s, b), 12);
      expect(Math.abs(skew(b, s))).toBeLessThanOrEqual(1);
    }
  });

  it('treats negative or NaN counts as zero', () => {
    expect(skew(-5, 5)).toBe(-1);
    expect(skew(Number.NaN, 3)).toBe(-1);
  });

  it('separates trade skew from wallet skew', () => {
    // 90 buys by 3 wallets vs 10 sells by 30 wallets: trades lean buy, wallets lean sell.
    const p = pool({ h24: [90, 10, 3, 30] });
    expect(tradeSkew(p)).toBeCloseTo(0.8, 12);
    expect(walletSkew(p)).toBeCloseTo((3 - 30) / 33, 12);
  });
});

describe('wash-volume screen', () => {
  it('computes volume / liquidity', () => {
    expect(volumeToLiquidity(pool({ reserve: 10_000, vol24: 250_000 }))).toBe(25);
    expect(volumeToLiquidity(pool({ reserve: 0, vol24: 0 }))).toBe(0);
    expect(volumeToLiquidity(pool({ reserve: 0, vol24: 5 }))).toBe(Number.POSITIVE_INFINITY);
  });

  it('flags exactly at the threshold boundaries (strictly greater than)', () => {
    expect(washFlag(pool({ reserve: 10_000, vol24: 200_000 }))).toBe('watch'); // exactly 20x
    expect(washFlag(pool({ reserve: 10_000, vol24: 200_001 }))).toBe('wash');
    expect(washFlag(pool({ reserve: 10_000, vol24: 50_000 }))).toBe('organic'); // exactly 5x
    expect(washFlag(pool({ reserve: 10_000, vol24: 50_001 }))).toBe('watch');
  });

  it('marks pools under the dust floor as dust regardless of ratio', () => {
    expect(washFlag(pool({ reserve: 999, vol24: 10_000_000 }))).toBe('dust');
    expect(washFlag(pool({ reserve: THRESHOLDS.dustLiquidityUsd, vol24: 10_000_000 }))).toBe('wash');
  });

  it('respects custom thresholds', () => {
    const p = pool({ reserve: 10_000, vol24: 300_000 });
    expect(washFlag(p)).toBe('wash');
    expect(washFlag(p, { ...THRESHOLDS, washRatio: 40 })).toBe('watch');
  });

  it('summarizes counts and wash volume share over non-dust pools only', () => {
    const pools = [
      pool({ reserve: 10_000, vol24: 300_000 }), // wash
      pool({ reserve: 10_000, vol24: 100_000 }), // watch
      pool({ reserve: 10_000, vol24: 10_000 }), // organic
      pool({ reserve: 100, vol24: 9_000_000 }), // dust
    ];
    const s = summarizeWash(pools);
    expect(s).toMatchObject({ screened: 3, wash: 1, watch: 1, organic: 1, dust: 1 });
    expect(s.washVolumeShare).toBeCloseTo(300_000 / 410_000, 12);
    expect(s.organic + s.watch + s.wash).toBe(s.screened);
  });

  it('returns zero share when nothing is screened', () => {
    expect(summarizeWash([]).washVolumeShare).toBe(0);
    expect(summarizeWash([pool({ reserve: 1 })]).washVolumeShare).toBe(0);
  });

  it('flags churn when a few wallets make most trades', () => {
    const churn = pool({ h24: [3000, 3000, 50, 50] }); // 60 trades per wallet
    const normal = pool({ h24: [3000, 3000, 900, 900] });
    expect(tradesPerTrader(churn)).toBe(60);
    expect(isChurnSuspect(churn)).toBe(true);
    expect(isChurnSuspect(normal)).toBe(false);
    expect(isChurnSuspect(pool({ reserve: 10, h24: [3000, 3000, 1, 1] }))).toBe(false);
  });

  it('produces monotonically non-increasing flagged pool shares across 10x–50x wash cutoffs', () => {
    const pools = [
      pool({ reserve: 10_000, vol24: 600_000 }), // 60x
      pool({ reserve: 10_000, vol24: 250_000 }), // 25x
      pool({ reserve: 10_000, vol24: 120_000 }), // 12x
      pool({ reserve: 10_000, vol24: 30_000 }),  // 3x
      pool({ reserve: 100, vol24: 9_000_000 }),  // dust (excluded)
    ];
    const sweep = washSensitivity(pools, [10, 15, 20, 30, 50]);
    expect(sweep.map((r) => r.flagged)).toEqual([3, 2, 2, 1, 1]);
    for (let i = 1; i < sweep.length; i++) {
      expect(sweep[i]!.flaggedShare).toBeLessThanOrEqual(sweep[i - 1]!.flaggedShare);
    }
  });
});
