import { THRESHOLDS, type Thresholds } from '../config';
import { volumeToLiquidity, washFlag, type WashFlag } from '../analytics/flow';
import { ageHours } from '../analytics/survival';
import { escapeHtml, ratio, usd } from '../format';
import type { Pool } from '../types';
import { innerSize, linear, MONO, PALETTE, text, wrap, type ChartMeta, type Frame } from './svg';

/**
 * Liquidity vs turnover scatter, both axes log10. The dashed lines mark the
 * elevated and wash thresholds; anything above the top line is turning its
 * whole pool over more than 20 times a day, which real demand rarely does.
 * Dot radius encodes pool age (newer = smaller).
 */

export const FLAG_COLOR: Record<WashFlag, string> = {
  organic: PALETTE.green,
  elevated: PALETTE.amber,
  wash: PALETTE.red,
  dust: PALETTE.axis,
};

export interface ScatterPoint {
  address: string;
  name: string;
  x: number;
  y: number;
  r: number;
  flag: WashFlag;
}

const MIN_RATIO = 0.01;

export function scatterPoints(pools: readonly Pool[], at: Date, t: Thresholds = THRESHOLDS): ScatterPoint[] {
  const out: ScatterPoint[] = [];
  for (const p of pools) {
    const flag = washFlag(p, t);
    if (flag === 'dust') continue;
    const vr = volumeToLiquidity(p);
    if (!Number.isFinite(vr)) continue;
    const age = ageHours(p, at);
    const r = age === null ? 4 : Math.min(9, 3 + Math.log10(1 + age) * 2.2);
    out.push({ address: p.address, name: p.name, x: Math.log10(p.reserveUsd), y: Math.log10(Math.max(MIN_RATIO, vr)), r, flag });
  }
  return out;
}

function logLabelUsd(v: number): string {
  return usd(10 ** v, 0);
}

export function scatterChart(pools: readonly Pool[], meta: ChartMeta, width = 760, t: Thresholds = THRESHOLDS): string {
  const f: Frame = { width, height: 470, margin: { top: 84, right: 28, bottom: 84, left: 64 } };
  const { w, h } = innerSize(f);
  const pts = scatterPoints(pools, new Date(meta.capturedAt), t);
  const xs = pts.map((p) => p.x);
  const xMin = Math.floor(Math.min(3, ...xs));
  const xMax = Math.ceil(Math.max(xMin + 1, ...xs));
  const yMin = -2;
  const yMax = Math.max(3, Math.ceil(Math.max(...pts.map((p) => p.y), 0)));
  const sx = linear([xMin, xMax], [f.margin.left, f.margin.left + w]);
  const sy = linear([yMin, yMax], [f.margin.top + h, f.margin.top]);
  const parts: string[] = [];

  for (let v = xMin; v <= xMax; v++) {
    parts.push(`<line x1="${sx(v)}" x2="${sx(v)}" y1="${f.margin.top}" y2="${f.margin.top + h}" stroke="${PALETTE.grid}"/>`);
    parts.push(text(sx(v), f.margin.top + h + 16, logLabelUsd(v), `fill="${PALETTE.muted}" font-size="10.5" text-anchor="middle" font-family="${MONO}"`));
  }
  for (let v = yMin; v <= yMax; v++) {
    parts.push(`<line x1="${f.margin.left}" x2="${f.margin.left + w}" y1="${sy(v)}" y2="${sy(v)}" stroke="${PALETTE.grid}"/>`);
    parts.push(text(f.margin.left - 8, sy(v) + 4, ratio(10 ** v, v < 0 ? 2 : 0), `fill="${PALETTE.muted}" font-size="10.5" text-anchor="end" font-family="${MONO}"`));
  }
  for (const [th, label, color] of [
    [t.washRatio, `wash > ${t.washRatio}x`, PALETTE.red],
    [t.elevatedRatio, `elevated > ${t.elevatedRatio}x`, PALETTE.amber],
  ] as const) {
    const y = sy(Math.log10(th));
    parts.push(`<line class="threshold" x1="${f.margin.left}" x2="${f.margin.left + w}" y1="${y}" y2="${y}" stroke="${color}" stroke-dasharray="5 4" stroke-width="1.2"/>`);
    parts.push(text(f.margin.left + w - 4, y - 5, label, `fill="${color}" font-size="11" text-anchor="end"`));
  }
  for (const p of pts) {
    parts.push(
      `<circle class="pt pt-${p.flag}" data-address="${escapeHtml(p.address)}" cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="${p.r.toFixed(1)}" fill="${FLAG_COLOR[p.flag]}" fill-opacity="0.72" stroke="${PALETTE.bg}" stroke-width="0.8"><title>${escapeHtml(p.name)} - liquidity ${usd(10 ** p.x)}, vol/liq ${ratio(10 ** p.y)}</title></circle>`,
    );
  }
  parts.push(text(f.margin.left + w / 2, f.margin.top + h + 36, 'Pool liquidity (log scale)', `fill="${PALETTE.muted}" font-size="11.5" text-anchor="middle"`));
  parts.push(
    `<text transform="translate(16 ${f.margin.top + h / 2}) rotate(-90)" fill="${PALETTE.muted}" font-size="11.5" text-anchor="middle">24h volume / liquidity (log)</text>`,
  );
  const counts = { organic: 0, elevated: 0, wash: 0 } as Record<string, number>;
  for (const p of pts) counts[p.flag] = (counts[p.flag] ?? 0) + 1;
  let lx = f.margin.left;
  const ly = f.height - 30;
  for (const k of ['organic', 'elevated', 'wash'] as const) {
    parts.push(`<circle cx="${lx + 5}" cy="${ly - 4}" r="5" fill="${FLAG_COLOR[k]}"/>`);
    parts.push(text(lx + 15, ly, `${k} ${counts[k] ?? 0}`, `fill="${PALETTE.muted}" font-size="11"`));
    lx += 110;
  }
  parts.push(text(lx + 10, ly, 'dot size = pool age', `fill="${PALETTE.muted}" font-size="11"`));
  return wrap(f, meta, parts.join('\n'));
}
