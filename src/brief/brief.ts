import { ATTRIBUTION, SECTORS, THRESHOLDS, type Thresholds } from '../config';
import { buildReport, type CohortReport } from '../analytics/report';
import { rankByAttention, rotationSignal } from '../analytics/rotation';
import { tradeSkew, volumeToLiquidity, walletSkew, washFlag } from '../analytics/flow';
import { escapeHtml, mdCell, pct, ratio, signedPct, signedPts, usd } from '../format';
import type { Snapshot, SourceRecord } from '../types';
import { digestOf } from './digest';

/**
 * Research brief exporter. Produces the same note in Markdown, JSON, and HTML.
 * Every brief carries: the capture time (UTC), every endpoint URL that fed it
 * (keys stripped), whether each one was live or a fixture, the thresholds
 * used, and the SHA-256 of the canonical snapshot.
 */

export interface Brief {
  title: string;
  digest: string;
  capturedAt: string;
  headlines: string[];
  report: CohortReport;
  sources: SourceRecord[];
  markdown: string;
  html: string;
  json: string;
}

export function headlines(report: CohortReport): string[] {
  const out: string[] = [];
  const ranked = rankByAttention(report.sectors).filter((r) => r.volume24hUsd > 0);
  const hot = ranked[0];
  const cold = ranked[ranked.length - 1];
  if (hot) {
    out.push(
      `${hot.label} drew ${pct(hot.volumeShare)} of Solana-first sector volume against ${pct(hot.mcapShare)} of market cap (${signedPts(hot.attentionPremium)} attention premium).`,
    );
  }
  if (cold && hot && cold.sector !== hot.sector) {
    out.push(`${cold.label} traded below its weight: ${pct(cold.volumeShare)} of volume on ${pct(cold.mcapShare)} of market cap.`);
  }
  const w = report.wash;
  if (w.screened > 0) {
    out.push(
      `${w.wash} of ${w.screened} screened pools turned over more than ${report.thresholds.washRatio}x their liquidity in 24h; they account for ${pct(w.washVolumeShare)} of screened volume.`,
    );
  }
  const young = report.survival.filter((r) => r.bucket === 'lt1h' || r.bucket === '1to6h');
  const yPools = young.reduce((a, r) => a + r.pools, 0);
  const yAlive = young.reduce((a, r) => a + r.alive, 0);
  if (yPools > 0) {
    out.push(`Of ${yPools} visible pools younger than 6 hours, ${yAlive} (${pct(yAlive / yPools, 0)}) clear the $${report.thresholds.aliveLiquidityUsd.toLocaleString('en-US')} liquidity and ${report.thresholds.aliveTradesH1}-trades-per-hour floor.`);
  }
  out.push(
    `Liquidity across the ${report.concentration.pools} sampled pools has a Gini of ${report.concentration.gini.toFixed(2)}; the top 5 pools hold ${pct(report.concentration.top5Share)}.`,
  );
  return out;
}

function sourceLine(s: SourceRecord): string {
  return `${s.provider} - ${s.label} (${s.origin}, HTTP ${s.status}, ${s.fetchedAt})`;
}

export function toMarkdown(b: Omit<Brief, 'markdown' | 'html' | 'json'>, snapshot: Snapshot): string {
  const r = b.report;
  const lines: string[] = [];
  lines.push(`# ${b.title}`, '');
  lines.push(`Snapshot (UTC): ${b.capturedAt}  `);
  lines.push(`SHA-256: \`${b.digest}\`  `);
  lines.push(`Network: Solana`, '');
  lines.push('## Key findings', '');
  for (const h of b.headlines) lines.push(`- ${h}`);
  lines.push('', '## Sector rotation (Solana-first baskets)', '');
  lines.push('| Sector | Coins | Market cap | 24h volume | Vol share | Cap share | Attention | 24h | 7d | Rotation |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const s of r.sectors) {
    lines.push(
      `| ${mdCell(s.label)} | ${s.coins} | ${usd(s.marketCapUsd)} | ${usd(s.volume24hUsd)} | ${pct(s.volumeShare)} | ${pct(s.mcapShare)} | ${signedPts(s.attentionPremium)} | ${signedPct(s.change24hPct)} | ${signedPct(s.change7dPct)} | ${signedPct(rotationSignal(s))} |`,
    );
  }
  lines.push('', '## Pool survival by age', '');
  lines.push('| Age | Pools | Alive | Fading | Dead | Alive rate (95% Wilson CI) | Median liquidity | Median 24h price |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const c of r.survival) {
    const aliveCell = c.aliveCi95
      ? `${pct(c.aliveRate, 0)} (${pct(c.aliveCi95[0], 0)}–${pct(c.aliveCi95[1], 0)})`
      : pct(c.aliveRate, 0);
    lines.push(`| ${c.label} | ${c.pools} | ${c.alive} | ${c.fading} | ${c.dead} | ${aliveCell} | ${usd(c.medianLiquidityUsd)} | ${signedPct(c.medianChange24hPct)} |`);
  }
  lines.push('', '## Wash-volume screen', '');
  const flagged = snapshot.pools
    .filter((p) => washFlag(p, r.thresholds) === 'wash')
    .sort((a, b) => volumeToLiquidity(b) - volumeToLiquidity(a))
    .slice(0, 8);
  lines.push(`Organic ${r.wash.organic}, watch ${r.wash.watch}, wash ${r.wash.wash}, dust (excluded) ${r.wash.dust}, churn suspects ${r.wash.churnSuspects}.`);
  if (r.washSensitivity.length > 0 && r.wash.screened > 0) {
    const sens = r.washSensitivity.map((s) => `${s.cutoff}x: ${s.flagged}/${s.screened} (${pct(s.flaggedShare, 0)})`).join(', ');
    lines.push(`Threshold sensitivity: ${sens}.`, '');
  } else {
    lines.push('');
  }
  if (flagged.length) {
    lines.push('| Pool | DEX | Liquidity | 24h volume | Vol/Liq |', '|---|---|---:|---:|---:|');
    for (const p of flagged) {
      lines.push(`| ${mdCell(p.name)} | ${mdCell(p.dex)} | ${usd(p.reserveUsd)} | ${usd(p.volumeUsd.h24)} | ${ratio(volumeToLiquidity(p))} |`);
    }
  }
  lines.push('', '## Concentration and orderflow', '');
  lines.push(`- Total sampled liquidity: ${usd(r.concentration.totalLiquidityUsd)}`);
  lines.push(`- Gini ${r.concentration.gini.toFixed(3)}, HHI ${r.concentration.hhi.toFixed(3)}, top-5 share ${pct(r.concentration.top5Share)}`);
  lines.push(`- Median trade skew ${r.flow.medianTradeSkew.toFixed(3)}, median wallet skew ${r.flow.medianWalletSkew.toFixed(3)}, divergent pools ${r.flow.divergentPools}`);
  const topDex = r.concentration.byDex.slice(0, 5).map((d) => `${d.dex} ${pct(d.share)}`).join(', ');
  if (topDex) lines.push(`- Liquidity by DEX: ${topDex}`);
  lines.push('', '## Method', '');
  lines.push(`- Wash flag: 24h volume / liquidity > ${r.thresholds.washRatio}x (watch above ${r.thresholds.watchRatio}x). Pools under ${usd(r.thresholds.dustLiquidityUsd)} liquidity are excluded as dust.`);
  lines.push(`- Alive: liquidity >= ${usd(r.thresholds.aliveLiquidityUsd)} and >= ${r.thresholds.aliveTradesH1} trades in the last hour. Survival is point-in-time; pools that already died are not in the feeds.`);
  lines.push(`- Sectors: CoinGecko categories ${SECTORS.map((s) => s.category).join(', ')}. DeFi, DePIN and RWA are limited to solana-ecosystem minus ethereum-ecosystem (top 250 each).`);
  lines.push('- Skew: (buys - sells) / (buys + sells) on 24h trade counts; wallet skew uses distinct buyers vs sellers.');
  lines.push('- Digest & attestation scope: SHA-256 over canonical JSON of the snapshot (sorted keys, numbers rounded to 1e-8). Devnet SPL Memo proves tamper-evident editorial provenance of the snapshot digest, not upstream RPC truth.');
  lines.push('', '## Sources', '');
  for (const s of b.sources) lines.push(`- ${sourceLine(s)}: ${s.url}`);
  lines.push('', `${ATTRIBUTION.text} - ${ATTRIBUTION.url}`, '');
  return lines.join('\n');
}

export function toHtml(markdownTitle: string, b: Omit<Brief, 'markdown' | 'html' | 'json'>): string {
  const r = b.report;
  const rows = r.sectors
    .map(
      (s) =>
        `<tr><td>${escapeHtml(s.label)}</td><td>${usd(s.volume24hUsd)}</td><td>${pct(s.volumeShare)}</td><td>${pct(s.mcapShare)}</td><td>${signedPts(s.attentionPremium)}</td><td>${signedPct(s.change7dPct)}</td></tr>`,
    )
    .join('');
  const src = b.sources
    .map((s) => `<li>${escapeHtml(sourceLine(s))}: <a href="${escapeHtml(s.url)}">${escapeHtml(s.url)}</a></li>`)
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(markdownTitle)}</title>
<style>body{font:15px/1.55 Georgia,serif;max-width:760px;margin:40px auto;color:#1b1b1b;padding:0 16px}h1{font-size:26px}table{border-collapse:collapse;width:100%;font:13px system-ui,sans-serif}td,th{border-bottom:1px solid #ddd;padding:6px;text-align:right}td:first-child,th:first-child{text-align:left}code{font-size:12px;word-break:break-all}small{color:#666}</style></head>
<body><h1>${escapeHtml(markdownTitle)}</h1>
<p><small>Snapshot (UTC) ${escapeHtml(b.capturedAt)} &middot; SHA-256 <code>${b.digest}</code></small></p>
<ul>${b.headlines.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>
<table><thead><tr><th>Sector</th><th>24h volume</th><th>Vol share</th><th>Cap share</th><th>Attention</th><th>7d</th></tr></thead><tbody>${rows}</tbody></table>
<h2>Sources</h2><ul>${src}</ul>
<p><a href="${ATTRIBUTION.url}">${ATTRIBUTION.text}</a></p></body></html>`;
}

export async function buildBrief(
  snapshot: Snapshot,
  opts: { title?: string; thresholds?: Thresholds } = {},
): Promise<Brief> {
  const title = opts.title ?? 'PulseBench Solana research note';
  const report = buildReport(snapshot, opts.thresholds ?? THRESHOLDS);
  const digest = await digestOf(snapshot);
  const base = {
    title,
    digest,
    capturedAt: snapshot.capturedAt,
    headlines: headlines(report),
    report,
    sources: snapshot.sources,
  };
  const markdown = toMarkdown(base, snapshot);
  const html = toHtml(title, base);
  const json = JSON.stringify(
    {
      title,
      capturedAt: snapshot.capturedAt,
      sha256: digest,
      digestMethod: 'sha256(canonicalJson(snapshot))',
      attribution: ATTRIBUTION,
      headlines: base.headlines,
      report,
      sources: snapshot.sources,
    },
    null,
    2,
  );
  return { ...base, markdown, html, json };
}

/** Checks a brief cites everything it should. Used by tests and by the UI before export. */
export function citationProblems(b: Pick<Brief, 'markdown' | 'sources' | 'digest' | 'capturedAt'>): string[] {
  const problems: string[] = [];
  if (!/^[0-9a-f]{64}$/.test(b.digest)) problems.push('digest is not a SHA-256 hex string');
  if (Number.isNaN(Date.parse(b.capturedAt))) problems.push('capture time is not a valid date');
  if (!b.markdown.includes(b.digest)) problems.push('digest missing from note');
  if (!b.markdown.includes(b.capturedAt)) problems.push('timestamp missing from note');
  if (!b.markdown.includes(ATTRIBUTION.text) || !b.markdown.includes(ATTRIBUTION.url)) problems.push('CoinGecko attribution missing');
  if (b.sources.length === 0) problems.push('no sources');
  for (const s of b.sources) {
    if (!b.markdown.includes(s.url)) problems.push(`source not cited: ${s.label}`);
    if (/x_cg_(demo|pro)_api_key/i.test(s.url)) problems.push(`source leaks an API key: ${s.label}`);
  }
  return problems;
}

function csvCell(value: string | number): string {
  const s = String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Export screened pools as RFC-4180 CSV with formula-injection protection for analyst workflows. */
export function poolsToCsv(snapshot: Snapshot, thresholds: Thresholds = THRESHOLDS): string {
  const header = ['address', 'pool', 'dex', 'reserve_usd', 'volume_24h_usd', 'vol_to_liq', 'trade_skew', 'wallet_skew', 'flag', 'created_at'];
  const rows = [...snapshot.pools]
    .sort((a, b) => volumeToLiquidity(b) - volumeToLiquidity(a))
    .map((p) => {
      const vl = volumeToLiquidity(p);
      return [
        csvCell(p.address),
        csvCell(p.name),
        csvCell(p.dex),
        csvCell(Number(p.reserveUsd.toFixed(2))),
        csvCell(Number(p.volumeUsd.h24.toFixed(2))),
        csvCell(Number.isFinite(vl) ? Number(vl.toFixed(4)) : 'inf'),
        csvCell(Number(tradeSkew(p).toFixed(4))),
        csvCell(Number(walletSkew(p).toFixed(4))),
        csvCell(washFlag(p, thresholds)),
        csvCell(p.createdAt ?? ''),
      ].join(',');
    });
  return [header.join(','), ...rows].join('\n') + '\n';
}
