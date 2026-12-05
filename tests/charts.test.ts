import { describe, expect, it } from 'vitest';
import { rotationChart } from '../src/charts/rotationChart';
import { scatterChart, scatterPoints } from '../src/charts/scatterChart';
import { survivalChart } from '../src/charts/survivalChart';
import { linear, niceTicks } from '../src/charts/svg';
import { sectorRows } from '../src/analytics/rotation';
import { survivalCohorts } from '../src/analytics/survival';
import { AT, pool, snapshot } from './fixtures';

const meta = { title: 'Test <chart>', subtitle: 'sub', capturedAt: AT, digest: 'a'.repeat(64) };

describe('svg helpers', () => {
  it('linear maps domain ends to range ends and handles a flat domain', () => {
    const s = linear([0, 10], [100, 200]);
    expect(s(0)).toBe(100);
    expect(s(10)).toBe(200);
    expect(s(5)).toBe(150);
    expect(linear([3, 3], [0, 10])(99)).toBe(5);
  });

  it('niceTicks returns round, increasing values inside the domain', () => {
    const t = niceTicks(0, 97, 5);
    expect(t[0]).toBe(0);
    expect(t.every((v, i) => i === 0 || v > t[i - 1]!)).toBe(true);
    expect(t[t.length - 1]!).toBeLessThanOrEqual(97);
    expect(niceTicks(5, 5)).toEqual([5]);
    expect(niceTicks(Number.NaN, 1)).toEqual([]);
  });
});

describe('charts are standalone, credited SVG', () => {
  const s = snapshot();
  const charts = [
    rotationChart(sectorRows(s.sectors), meta),
    scatterChart(s.pools, meta),
    survivalChart(survivalCohorts(s.pools, new Date(AT)), meta),
  ];

  it('each chart is a self-contained SVG document with CoinGecko credit', () => {
    for (const c of charts) {
      expect(c.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
      expect(c.trim().endsWith('</svg>')).toBe(true);
      expect(c).toContain('Data provided by CoinGecko');
      expect(c).toContain('href="https://www.coingecko.com/"');
      expect(c).toContain(AT);
    }
  });

  it('escapes the title', () => {
    for (const c of charts) {
      expect(c).toContain('Test &lt;chart&gt;');
      expect(c).not.toContain('<chart>');
    }
  });

  it('never emits NaN or Infinity into coordinates', () => {
    for (const c of charts) expect(c).not.toMatch(/NaN|Infinity/);
  });

  it('rotation chart draws one volume and one cap bar per sector', () => {
    expect((charts[0]!.match(/class="bar-vol"/g) ?? []).length).toBe(5);
    expect((charts[0]!.match(/class="bar-cap"/g) ?? []).length).toBe(5);
  });

  it('scatter skips dust pools and draws both threshold lines', () => {
    expect((charts[1]!.match(/class="pt /g) ?? []).length).toBe(2);
    expect((charts[1]!.match(/class="threshold"/g) ?? []).length).toBe(2);
  });

  it('scatter places a wash pool above the wash line', () => {
    const pts = scatterPoints([pool({ reserve: 10_000, vol24: 1_000_000 }), pool({ reserve: 10_000, vol24: 10_000 })], new Date(AT));
    expect(pts[0]!.flag).toBe('wash');
    expect(pts[0]!.y).toBeGreaterThan(Math.log10(20));
    expect(pts[1]!.y).toBeLessThan(Math.log10(5));
  });

  it('scatter survives an empty pool list', () => {
    const c = scatterChart([], meta);
    expect(c).not.toMatch(/NaN|Infinity/);
    expect(c).toContain('</svg>');
  });
});
