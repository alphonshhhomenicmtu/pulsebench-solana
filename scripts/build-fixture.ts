import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { collectSnapshot } from '../src/data/snapshot';
import type { Transport } from '../src/data/http';
import { buildBrief } from '../src/brief/brief';
import { writeFile, mkdir } from 'node:fs/promises';

/**
 * Turns a folder of raw API responses (captured with curl) into the bundled
 * fallback snapshot. It runs the exact same collector the browser uses, just
 * with a transport that reads from disk, so the fixture is produced by the
 * production parser rather than hand-edited.
 *
 *   npm run fixture -- <raw-dir>
 *
 * Expected files: gt_trending.json, gt_new.json, gt_top.json,
 * cg_mk_<category>.json, captured_at.txt
 */

const rawDir = process.argv[2];
if (!rawDir) {
  console.error('usage: npm run fixture -- <raw-dir>');
  process.exit(1);
}

function fileFor(url: string): string {
  const u = new URL(url);
  if (u.hostname === 'api.geckoterminal.com') {
    if (u.pathname.endsWith('/trending_pools')) return 'gt_trending.json';
    if (u.pathname.endsWith('/new_pools')) return 'gt_new.json';
    return 'gt_top.json';
  }
  return `cg_mk_${u.searchParams.get('category')}.json`;
}

const transport: Transport = async (url) => {
  try {
    const body = JSON.parse(await readFile(join(rawDir, fileFor(url)), 'utf8'));
    return { status: 200, body };
  } catch {
    return { status: 404, body: null };
  }
};

const capturedAt = new Date((await readFile(join(rawDir, 'captured_at.txt'), 'utf8')).trim());
const snapshot = await collectSnapshot({ transport, now: () => capturedAt, fetch: { retries: 0 } });
await mkdir('web/public/fixtures', { recursive: true });
await writeFile('web/public/fixtures/snapshot.json', JSON.stringify(snapshot));
const brief = await buildBrief(snapshot);
await writeFile('web/public/fixtures/brief.md', brief.markdown);
console.log(`pools=${snapshot.pools.length} sectors=${snapshot.sectors.map((s) => `${s.sector}:${s.coins.length}`).join(',')}`);
console.log(`sha256=${brief.digest}`);
