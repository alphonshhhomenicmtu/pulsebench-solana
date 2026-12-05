import { ATTRIBUTION } from '../config';
import { escapeHtml } from '../format';

/**
 * Tiny SVG toolkit. Charts are built as plain strings so they can be rendered
 * in the page, unit tested in Node, and downloaded as standalone files that
 * embed anywhere (each one carries its own caption and CoinGecko credit).
 */

export const PALETTE = {
  bg: '#0f141b',
  panel: '#151c25',
  grid: '#263142',
  axis: '#5b6b80',
  text: '#d9e1ea',
  muted: '#8a99ab',
  amber: '#f2b33d',
  gold: '#d99a1e',
  slate: '#6f86a3',
  red: '#e2574c',
  green: '#4fb286',
  sand: '#c9b48a',
} as const;

export const FONT = "'IBM Plex Sans', 'Inter', 'Helvetica Neue', Arial, sans-serif";
export const MONO = "'IBM Plex Mono', 'SFMono-Regular', Menlo, monospace";

export interface Frame {
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
}

export function innerSize(f: Frame): { w: number; h: number } {
  return { w: f.width - f.margin.left - f.margin.right, h: f.height - f.margin.top - f.margin.bottom };
}

/** Linear scale. Degenerate domains map everything to the middle of the range. */
export function linear(domain: [number, number], range: [number, number]): (v: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  if (d1 === d0) return () => (r0 + r1) / 2;
  return (v: number) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
}

/** Round number ticks for a domain, roughly `count` of them. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (max < min) [min, max] = [max, min];
  if (max === min) return [min];
  const span = max - min;
  const raw = span / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
  const start = Math.ceil(min / step) * step;
  const out: number[] = [];
  for (let v = start; v <= max + step * 1e-9; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

export function text(x: number, y: number, s: string, attrs = ''): string {
  return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" ${attrs}>${escapeHtml(s)}</text>`;
}

export interface ChartMeta {
  title: string;
  subtitle: string;
  capturedAt: string;
  digest?: string;
}

/** Wraps chart body in a standalone SVG with header, footer, and credit line. */
export function wrap(f: Frame, meta: ChartMeta, body: string): string {
  const credit = `${ATTRIBUTION.text} (coingecko.com) - snapshot ${meta.capturedAt}${meta.digest ? ` - sha256 ${meta.digest.slice(0, 12)}` : ''}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f.width} ${f.height}" width="${f.width}" height="${f.height}" role="img" aria-label="${escapeHtml(meta.title)}" font-family="${FONT}">
<title>${escapeHtml(meta.title)}</title>
<rect width="${f.width}" height="${f.height}" fill="${PALETTE.bg}"/>
${text(24, 30, meta.title, `fill="${PALETTE.text}" font-size="17" font-weight="600"`)}
${text(24, 50, meta.subtitle, `fill="${PALETTE.muted}" font-size="12"`)}
<rect x="24" y="58" width="36" height="2" fill="${PALETTE.amber}"/>
${body}
<a href="${ATTRIBUTION.url}">${text(24, f.height - 12, credit, `fill="${PALETTE.muted}" font-size="10.5" font-family="${MONO}"`)}</a>
</svg>`;
}
