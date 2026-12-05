import type { SectorRow } from '../analytics/rotation';
import { rotationSignal } from '../analytics/rotation';
import { pct, signedPct, signedPts } from '../format';
import { innerSize, linear, MONO, PALETTE, text, wrap, type ChartMeta, type Frame } from './svg';

/**
 * Sector rotation chart: for each sector, paired bars for 24h volume share
 * (amber) and market cap share (slate), with the attention premium and the
 * rotation signal printed on the right.
 */
export function rotationChart(rows: readonly SectorRow[], meta: ChartMeta, width = 760): string {
  const rowH = 46;
  const f: Frame = { width, height: 120 + rows.length * rowH + 40, margin: { top: 96, right: 190, bottom: 48, left: 150 } };
  const { w } = innerSize(f);
  const maxShare = Math.max(0.05, ...rows.map((r) => Math.max(r.volumeShare, r.mcapShare)));
  // Leave room after the longest bar for its percentage label.
  const x = linear([0, maxShare], [0, w - 64]);
  const parts: string[] = [];

  parts.push(text(f.margin.left, 84, 'Share of combined sector total', `fill="${PALETTE.muted}" font-size="11"`));
  parts.push(text(width - f.margin.right + 16, 84, 'Attention', `fill="${PALETTE.muted}" font-size="11"`));
  parts.push(text(width - f.margin.right + 106, 84, 'Rotation', `fill="${PALETTE.muted}" font-size="11"`));

  rows.forEach((r, i) => {
    const y = f.margin.top + i * rowH;
    const vw = Math.max(1, x(r.volumeShare));
    const mw = Math.max(1, x(r.mcapShare));
    parts.push(`<line x1="${f.margin.left}" x2="${width - 24}" y1="${y + rowH - 4}" y2="${y + rowH - 4}" stroke="${PALETTE.grid}" stroke-width="1"/>`);
    parts.push(text(24, y + 16, r.label, `fill="${PALETTE.text}" font-size="13" font-weight="600"`));
    parts.push(text(24, y + 32, `${r.coins} coins`, `fill="${PALETTE.muted}" font-size="11"`));
    parts.push(`<rect class="bar-vol" x="${f.margin.left}" y="${y + 4}" width="${vw.toFixed(1)}" height="14" fill="${PALETTE.amber}"/>`);
    parts.push(`<rect class="bar-cap" x="${f.margin.left}" y="${y + 21}" width="${mw.toFixed(1)}" height="10" fill="${PALETTE.slate}"/>`);
    parts.push(text(f.margin.left + vw + 6, y + 15, pct(r.volumeShare), `fill="${PALETTE.amber}" font-size="11" font-family="${MONO}"`));
    parts.push(text(f.margin.left + mw + 6, y + 30, pct(r.mcapShare), `fill="${PALETTE.slate}" font-size="11" font-family="${MONO}"`));
    const ap = r.attentionPremium;
    parts.push(text(width - f.margin.right + 16, y + 22, signedPts(ap), `fill="${ap >= 0 ? PALETTE.amber : PALETTE.muted}" font-size="13" font-family="${MONO}"`));
    const rs = rotationSignal(r);
    parts.push(text(width - f.margin.right + 106, y + 22, signedPct(rs), `fill="${rs !== null && rs >= 0 ? PALETTE.green : PALETTE.red}" font-size="13" font-family="${MONO}"`));
  });

  const ly = f.height - 38;
  parts.push(`<rect x="${f.margin.left}" y="${ly - 9}" width="12" height="9" fill="${PALETTE.amber}"/>`);
  parts.push(text(f.margin.left + 18, ly, '24h volume share', `fill="${PALETTE.muted}" font-size="11"`));
  parts.push(`<rect x="${f.margin.left + 130}" y="${ly - 9}" width="12" height="9" fill="${PALETTE.slate}"/>`);
  parts.push(text(f.margin.left + 148, ly, 'market cap share', `fill="${PALETTE.muted}" font-size="11"`));
  parts.push(text(f.margin.left + 270, ly, 'Rotation = 24h move minus avg daily 7d move', `fill="${PALETTE.muted}" font-size="11"`));

  return wrap(f, meta, parts.join('\n'));
}
