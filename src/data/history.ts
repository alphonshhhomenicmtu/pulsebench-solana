import type { Snapshot } from '../types';

/**
 * Snapshot history kept in the reader's browser (localStorage) so the
 * retention ledger can compare the same pools across visits. Only the fields
 * the ledger needs are stored, to keep well under storage quotas.
 */

export interface HistoryEntry {
  capturedAt: string;
  pools: { address: string; name: string; reserveUsd: number }[];
}

export const HISTORY_KEY = 'pulsebench.history.v1';
export const MAX_HISTORY = 6;

export function toEntry(s: Snapshot): HistoryEntry {
  return { capturedAt: s.capturedAt, pools: s.pools.map((p) => ({ address: p.address, name: p.name, reserveUsd: p.reserveUsd })) };
}

/** Append, de-duplicate by capture time, keep newest `max`, sorted oldest first. */
export function pushHistory(list: readonly HistoryEntry[], entry: HistoryEntry, max = MAX_HISTORY): HistoryEntry[] {
  const merged = list.filter((e) => e.capturedAt !== entry.capturedAt).concat(entry);
  merged.sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt));
  return merged.slice(Math.max(0, merged.length - max));
}

/** The most recent entry captured at least `minGapMinutes` before `capturedAt`. */
export function baselineFor(list: readonly HistoryEntry[], capturedAt: string, minGapMinutes = 5): HistoryEntry | null {
  const t = Date.parse(capturedAt);
  let best: HistoryEntry | null = null;
  for (const e of list) {
    const et = Date.parse(e.capturedAt);
    if (t - et >= minGapMinutes * 60_000 && (!best || et > Date.parse(best.capturedAt))) best = e;
  }
  return best;
}

export function parseHistory(raw: string | null): HistoryEntry[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter(
      (e): e is HistoryEntry => typeof e === 'object' && e !== null && typeof e.capturedAt === 'string' && Array.isArray(e.pools),
    );
  } catch {
    return [];
  }
}
