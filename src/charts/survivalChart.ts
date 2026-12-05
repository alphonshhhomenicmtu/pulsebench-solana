import type { CohortRow } from '../analytics/survival';
import { pct } from '../format';
import { innerSize, linear, MONO, PALETTE, text, wrap, type ChartMeta, type Frame } from './svg';

/** Stacked bars of alive / fading / dead pools per age bucket. */
export function survivalChart(rows: readonly CohortRow[], meta: ChartMeta, width = 760): string {
  const f: Frame = { width, height: 360, margin: { top: 84, right: 24, bottom: 84, left: 48 } };
  const { w, h } = innerSize(f);
  const maxPools = Math.max(1, ...rows.map((r) => r.pools));
  const band = w / Math.max(1, rows.length);
  const bw = Math.min(64, band * 0.62);
  const y = linear([0, maxPools], [f.margin.top + h, f.margin.top]);
  const parts: string[] = [];
  parts.push(`<line x1="${f.margin.left}" x2="${f.margin.left + w}" y1="${f.margin.top + h}" y2="${f.margin.top + h}" stroke="${PALETTE.axis}"/>`);

  rows.forEach((r, i) => {
    const cx = f.margin.left + band * i + band / 2;
    let top = f.margin.top + h;
    for (const [n, color, cls] of [
      [r.alive, PALETTE.green, 'seg-alive'],
      [r.fading, PALETTE.amber, 'seg-fading'],
      [r.dead, PALETTE.red, 'seg-dead'],
    ] as const) {
      if (n <= 0) continue;
      const hh = f.margin.top + h - y(n);
      top -= hh;
      parts.push(`<rect class="${cls}" x="${(cx - bw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" fill="${color}"/>`);
    }
    parts.push(text(cx, top - 8, r.pools ? pct(r.aliveRate, 0) : '-', `fill="${PALETTE.text}" font-size="12" text-anchor="middle" font-family="${MONO}"`));
    parts.push(text(cx, f.margin.top + h + 18, r.label, `fill="${PALETTE.text}" font-size="12" text-anchor="middle"`));
    parts.push(text(cx, f.margin.top + h + 33, `n=${r.pools}`, `fill="${PALETTE.muted}" font-size="10.5" text-anchor="middle" font-family="${MONO}"`));
  });

  let lx = f.margin.left;
  const ly = f.height - 30;
  for (const [label, color] of [
    ['alive', PALETTE.green],
    ['fading', PALETTE.amber],
    ['dead', PALETTE.red],
  ] as const) {
    parts.push(`<rect x="${lx}" y="${ly - 9}" width="12" height="9" fill="${color}"/>`);
    parts.push(text(lx + 18, ly, label, `fill="${PALETTE.muted}" font-size="11"`));
    lx += 80;
  }
  parts.push(text(lx + 4, ly, 'label above bar = alive rate', `fill="${PALETTE.muted}" font-size="11"`));
  return wrap(f, meta, parts.join('\n'));
}
