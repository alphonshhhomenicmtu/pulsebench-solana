/**
 * Canonical JSON and SHA-256 digests.
 *
 * Canonical form: object keys sorted, no whitespace, numbers rounded to a
 * fixed precision so the same data hashes the same on every machine, and
 * undefined / non-finite values written as null. Anyone holding the exported
 * JSON can recompute the digest with `sha256(canonicalJson(snapshot))`.
 */

const PRECISION = 1e8;

function normalize(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const r = Math.round(value * PRECISION) / PRECISION;
    return Object.is(r, -0) ? 0 : r;
  }
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map(normalize);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[k];
      if (v === undefined) continue;
      out[k] = normalize(v);
    }
    return out;
  }
  return null;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalize(value));
}

export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto is not available in this environment');
  const buf = await subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function digestOf(value: unknown): Promise<string> {
  return sha256Hex(canonicalJson(value));
}
