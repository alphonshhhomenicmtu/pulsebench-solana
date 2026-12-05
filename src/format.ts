/** Number formatting shared by the brief, the charts, and the UI. */

export function usd(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return 'n/a';
  const a = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (a >= 1e12) return `${sign}$${(a / 1e12).toFixed(digits)}T`;
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(digits)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(digits)}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(digits)}K`;
  return `${sign}$${a.toFixed(0)}`;
}

export function pct(n: number | null, digits = 1): string {
  if (n === null || !Number.isFinite(n)) return 'n/a';
  return `${(n * 100).toFixed(digits)}%`;
}

/** For values that are already percentages (e.g. CoinGecko price change). */
export function signedPct(n: number | null, digits = 1): string {
  if (n === null || !Number.isFinite(n)) return 'n/a';
  return `${n > 0 ? '+' : ''}${n.toFixed(digits)}%`;
}

export function signedPts(n: number | null, digits = 1): string {
  if (n === null || !Number.isFinite(n)) return 'n/a';
  const v = n * 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)} pts`;
}

export function ratio(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return 'inf';
  return `${n.toFixed(digits)}x`;
}

export function shortAddr(a: string): string {
  return a.length > 10 ? `${a.slice(0, 4)}...${a.slice(-4)}` : a;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Escape a string for a Markdown table cell. */
export function mdCell(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}
