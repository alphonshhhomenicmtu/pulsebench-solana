// Headless Chrome QA: loads the built site, fails on any console or page
// error, and saves screenshots to docs/screenshots/.
//
//   npm run build && npx vite preview --port 4173 &
//   npm run screenshots -- http://localhost:4173/
import puppeteer from 'puppeteer-core';
import { mkdir } from 'node:fs/promises';

const url = process.argv[2] ?? 'http://localhost:4173/';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const errors = [];
// Rate-limited (429) responses from the keyless CoinGecko API arrive without
// CORS headers, so Chrome logs them as CORS/network failures. The app retries
// and falls back on its own; we count these separately from real app errors.
const upstream = [];
const isUpstream = (t) => /Failed to load resource: net::|api\.coingecko\.com|api\.geckoterminal\.com/.test(t);
const shots = process.env.QA_ONLY !== '1';

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  (isUpstream(m.text()) ? upstream : errors).push(`console: ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

await page.goto(url, { waitUntil: 'networkidle0', timeout: 120_000 });
// Wait for the live refresh to finish (button re-enabled and status set).
await page.waitForFunction(
  () => {
    const b = document.querySelector('#refresh');
    const s = document.querySelector('#status');
    return b && !b.disabled && s && /live|archived|minutes/i.test(s.textContent ?? '');
  },
  { timeout: 180_000 },
);
await new Promise((r) => setTimeout(r, 800));
await mkdir('docs/screenshots', { recursive: true });

const status = await page.$eval('#status', (e) => e.textContent);
console.log('status:', status);

if (shots) await page.screenshot({ path: 'docs/screenshots/01-observatory-overview.png' });

const scrollTo = async (sel, offset = 0) => {
  await page.evaluate(
    (s, o) => {
      const el = document.querySelector(s);
      if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - o);
    },
    sel,
    offset,
  );
  await new Promise((r) => setTimeout(r, 400));
};

await scrollTo('#chart-survival', 70);
if (shots) await page.screenshot({ path: 'docs/screenshots/02-survival-and-watchlist.png' });

await scrollTo('#note', 140);
if (shots) await page.screenshot({ path: 'docs/screenshots/03-cited-research-note.png' });

const svgCount = await page.$$eval('svg[role=img]', (els) => els.length);
const cg = await page.$eval('footer a.cg', (a) => `${a.textContent} -> ${a.getAttribute('href')}`);
console.log('charts:', svgCount, '| attribution:', cg);
await browser.close();

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`0 app console errors, 0 page errors (${upstream.length} upstream rate-limit/network messages)`);
