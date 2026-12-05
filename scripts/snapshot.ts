import { mkdir, writeFile } from 'node:fs/promises';
import { buildBrief } from '../src/brief/brief';
import type { ApiPlan } from '../src/data/endpoints';
import { collectSnapshot } from '../src/data/snapshot';
import type { Transport } from '../src/data/http';

/**
 * Capture a live snapshot from Node and write the snapshot plus a research
 * note into ./snapshots/. Run it from cron to build your own history.
 *
 *   npm run snapshot
 *   COINGECKO_API_KEY=... COINGECKO_API_PLAN=pro npm run snapshot
 *
 * The key is read from the environment only and is never written to disk:
 * every URL saved in the output has key parameters stripped.
 */

const key = process.env.COINGECKO_API_KEY?.trim() ?? '';
const plan: ApiPlan = process.env.COINGECKO_API_PLAN === 'pro' ? 'pro' : 'demo';

const transport: Transport = async (url) => {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'pulsebench-solana/1.0' } });
    const ra = res.headers.get('retry-after');
    const body = await res.json().catch(() => null);
    return { status: res.status, body, retryAfterSec: ra ? Number(ra) : undefined };
  } catch {
    return { status: 0, body: null };
  }
};

const snapshot = await collectSnapshot({
  transport,
  access: key ? { key, plan } : {},
  spacingMs: key ? 300 : 2500,
  fetch: { retries: 4, baseDelayMs: 4000, maxDelayMs: 30_000 },
  onProgress: (m) => console.log(m),
});
const brief = await buildBrief(snapshot);
const stamp = snapshot.capturedAt.replace(/[:.]/g, '-');
await mkdir('snapshots', { recursive: true });
await writeFile(`snapshots/snapshot-${stamp}.json`, JSON.stringify(snapshot, null, 2));
await writeFile(`snapshots/brief-${stamp}.md`, brief.markdown);
await writeFile(`snapshots/brief-${stamp}.json`, brief.json);
console.log(`\n${key ? `${plan} key` : 'keyless'} | pools ${snapshot.pools.length} | sha256 ${brief.digest}`);
console.log(`written to snapshots/*-${stamp}.*`);
