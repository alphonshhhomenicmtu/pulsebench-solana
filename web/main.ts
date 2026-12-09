import './styles.css';
import { THRESHOLDS, ATTRIBUTION, type Thresholds } from '../src/config';
import { collectSnapshot, isSnapshot, liveShare, type Membership } from '../src/data/snapshot';
import { browserTransport } from '../src/data/http';
import { accessMode, maskKey, type ApiAccess, type ApiPlan } from '../src/data/endpoints';
import { baselineFor, HISTORY_KEY, parseHistory, pushHistory, toEntry } from '../src/data/history';
import { buildBrief, citationProblems, poolsToCsv, type Brief } from '../src/brief/brief';
import { digestOf } from '../src/brief/digest';
import { rotationChart } from '../src/charts/rotationChart';
import { scatterChart } from '../src/charts/scatterChart';
import { survivalChart } from '../src/charts/survivalChart';
import { rankByAttention } from '../src/analytics/rotation';
import { tradeSkew, volumeToLiquidity, walletSkew, washFlag } from '../src/analytics/flow';
import { ageHours, compareRetention } from '../src/analytics/survival';
import { attestOnDevnet, buildMemo, detectWallet, explorerTxUrl, MEMO_PROGRAM_ID } from '../src/solana/memo';
import { escapeHtml, pct, ratio, shortAddr, signedPct, usd } from '../src/format';
import type { Snapshot } from '../src/types';

const KEY_STORE = 'pulsebench.cgkey';
const PLAN_STORE = 'pulsebench.cgplan';
const CACHE_STORE = 'pulsebench.lastLive.v1';
const CACHE_MAX_AGE_MS = 10 * 60_000;
const MEMBERSHIP_STORE = 'pulsebench.membership.v1';
const MEMBERSHIP_MAX_AGE_MS = 24 * 3_600_000;

/** Category membership barely moves day to day; caching it saves two rate-limited calls. */
function loadMembership(mode: string): Membership | null {
  try {
    const v = JSON.parse(localStorage.getItem(`${MEMBERSHIP_STORE}.${mode}`) ?? 'null') as { at: number; m: Membership } | null;
    if (v && Date.now() - v.at < MEMBERSHIP_MAX_AGE_MS && Array.isArray(v.m?.solana)) return v.m;
  } catch {
    /* corrupt cache: refetch */
  }
  return null;
}

function saveMembership(mode: string, m: Membership) {
  try {
    localStorage.setItem(`${MEMBERSHIP_STORE}.${mode}`, JSON.stringify({ at: Date.now(), m }));
  } catch {
    /* storage full */
  }
}

interface State {
  snapshot: Snapshot | null;
  fixture: Snapshot | null;
  brief: Brief | null;
  thresholds: Thresholds;
  busy: boolean;
  status: string;
  attest: { signature: string; wallet: string } | null;
}

const state: State = {
  snapshot: null,
  fixture: null,
  brief: null,
  thresholds: { ...THRESHOLDS },
  busy: false,
  status: '',
  attest: null,
};

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T | null;

function access(): ApiAccess {
  const key = sessionStorage.getItem(KEY_STORE) ?? '';
  const plan = (sessionStorage.getItem(PLAN_STORE) as ApiPlan | null) ?? 'demo';
  return key ? { key, plan } : {};
}

function toast(msg: string) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  window.setTimeout(() => t.classList.remove('show'), 2200);
}

function download(name: string, mime: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copy(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${label} copied`);
  } catch {
    toast('Clipboard blocked by the browser');
  }
}

function shell() {
  const app = $('#app')!;
  app.innerHTML = `
  <header class="masthead"><div class="wrap">
    <div class="brand">
      <span class="kicker">Solana onchain desk</span>
      <h1>PulseBench <span>Solana</span></h1>
    </div>
    <div class="dateline" id="dateline">Loading snapshot...</div>
  </div></header>

  <div class="toolbar"><div class="wrap">
    <label>Wash line <input type="range" id="th-wash" min="5" max="60" step="1"/><span class="val" id="th-wash-v"></span></label>
    <label>Alive floor <input type="range" id="th-alive" min="1000" max="50000" step="1000"/><span class="val" id="th-alive-v"></span></label>
    <span class="spacer"></span>
    <span class="status" id="status"></span>
    <div class="keybox" id="keybox">
      <select id="key-plan" aria-label="CoinGecko plan"><option value="demo">Demo key</option><option value="pro">Pro / Analyst key</option></select>
      <input id="key-input" type="password" placeholder="CoinGecko API key (optional)" autocomplete="off" spellcheck="false"/>
      <button class="btn" id="key-save">Use key</button>
      <button class="btn" id="key-clear">Clear</button>
    </div>
    <button class="btn" id="key-toggle">API key</button>
    <button class="btn primary" id="refresh">Refresh live data</button>
  </div></div>

  <main class="wrap">
    <section class="lede">
      <div>
        <h2 id="headline">Which Solana pools survive, and where is the money rotating?</h2>
        <p class="standfirst">PulseBench samples trending, new and top Solana pools plus five Solana-first sector baskets from CoinGecko and GeckoTerminal, then screens them for liquidity survival, wash-style turnover and concentration. Every number below traces back to a cited endpoint and a SHA-256 snapshot digest.</p>
      </div>
      <ol class="findings" id="findings"></ol>
    </section>

    <section class="kpis" id="kpis"></section>

    <section class="grid2">
      <figure class="figure" style="margin:0">
        <div class="fig-head"><span class="fig-no">Fig. 1 - Sector rotation</span>
          <span class="fig-actions"><button class="btn" data-dl="rotation">SVG</button><button class="btn" data-copy="rotation">Copy embed</button></span></div>
        <div class="chart" id="chart-rotation"></div>
        <figcaption class="caption">Amber bars: share of combined 24h volume. Slate bars: share of combined market cap. Attention is the gap between the two, in percentage points.</figcaption>
      </figure>
      <figure class="figure" style="margin:0">
        <div class="fig-head"><span class="fig-no">Fig. 2 - Liquidity vs turnover</span>
          <span class="fig-actions"><button class="btn" data-dl="scatter">SVG</button><button class="btn" data-copy="scatter">Copy embed</button></span></div>
        <div class="chart" id="chart-scatter"></div>
        <figcaption class="caption">Each dot is a pool. Above the red line a pool traded more than its wash threshold times its own liquidity in 24 hours. Dust pools are left out.</figcaption>
      </figure>
    </section>

    <section class="grid2">
      <figure class="figure" style="margin:0">
        <div class="fig-head"><span class="fig-no">Fig. 3 - Survival by pool age</span>
          <span class="fig-actions"><button class="btn" data-dl="survival">SVG</button><button class="btn" data-copy="survival">Copy embed</button></span></div>
        <div class="chart" id="chart-survival"></div>
        <figcaption class="caption">Point-in-time health of pools we can still see. Pools that already died have left the feeds, so older buckets look healthier than the launchpad really is. Use the retention ledger for true before/after numbers.</figcaption>
      </figure>
      <div class="figure">
        <div class="fig-head"><span class="fig-no">Retention ledger</span><span class="status" id="ledger-note"></span></div>
        <div id="ledger" style="padding:14px 16px"></div>
      </div>
    </section>

    <section class="section">
      <h3>Wash-volume watchlist</h3>
      <p class="sub">Pools ranked by 24h volume over liquidity. Trade skew uses buy vs sell counts; wallet skew uses distinct buyers vs sellers. When the two point in opposite directions, a handful of wallets is usually splitting orders.</p>
      <div id="watchlist"></div>
    </section>

    <section class="section">
      <h3>Research note</h3>
      <p class="sub">A ready-to-publish write-up of this exact snapshot, with endpoint citations and a digest anyone can recompute.</p>
      <div class="note-grid">
        <pre class="note-preview" id="note"></pre>
        <div class="verify" id="verify"></div>
      </div>
    </section>

    <section class="section">
      <h3>Method and sources</h3>
      <div class="method" id="method"></div>
      <ol class="sources" id="sources"></ol>
    </section>
  </main>

  <footer><div class="wrap">
    <span><a class="cg" href="${ATTRIBUTION.url}" target="_blank" rel="noopener">${ATTRIBUTION.text}</a>. Pool data via the CoinGecko onchain API and GeckoTerminal.</span>
    <span>PulseBench Solana - open source, MIT - <a href="https://github.com/alphonshhhomenicmtu/pulsebench-solana" target="_blank" rel="noopener">GitHub</a></span>
  </div></footer>
  <div class="toast" id="toast"></div>`;
}

function renderDateline(s: Snapshot, b: Brief) {
  const isArchivedFixture = state.fixture !== null && s === state.fixture;
  const share = isArchivedFixture ? 0 : liveShare(s);
  const cls = share === 1 ? 'live' : share === 0 ? 'fixture' : 'mixed';
  const label = share === 1 ? 'LIVE' : share === 0 ? 'ARCHIVED SNAPSHOT' : `PARTLY LIVE ${Math.round(share * 100)}%`;
  const mode = accessMode(access());
  $('#dateline')!.innerHTML = `
    <div><span class="badge ${cls}">${label}</span> &nbsp;<span class="badge">${mode === 'keyless' ? 'NO KEY' : mode.toUpperCase() + ' KEY'}</span></div>
    <div>Snapshot <b>${escapeHtml(s.capturedAt.replace(/\.\d{3}Z$/, 'Z'))}</b> UTC</div>
    <div>sha256 <b>${b.digest.slice(0, 16)}...</b></div>`;
}

function kpi(k: string, v: string, s: string, cls = '') {
  return `<div class="kpi"><div class="k">${k}</div><div class="v ${cls}">${v}</div><div class="s">${s}</div></div>`;
}

function renderKpis(b: Brief) {
  const r = b.report;
  const hot = rankByAttention(r.sectors)[0];
  const young = r.survival.filter((c) => c.bucket === 'lt1h' || c.bucket === '1to6h');
  const yp = young.reduce((a, c) => a + c.pools, 0);
  const ya = young.reduce((a, c) => a + c.alive, 0);
  $('#kpis')!.innerHTML = [
    kpi('Pools sampled', String(r.poolCount), `${usd(r.concentration.totalLiquidityUsd)} liquidity`),
    kpi('Liquidity Gini', r.concentration.gini.toFixed(2), `top 5 hold ${pct(r.concentration.top5Share)}`),
    kpi('Wash-flagged', `${r.wash.wash}/${r.wash.screened}`, `${pct(r.wash.washVolumeShare)} of screened volume`, r.wash.wash > 0 ? 'warn' : ''),
    kpi('Under-6h alive', yp ? pct(ya / yp, 0) : 'n/a', `${ya} of ${yp} young pools`),
    kpi('Hottest sector', hot ? hot.label : 'n/a', hot ? `${pct(hot.volumeShare)} vol on ${pct(hot.mcapShare)} cap` : '', 'hot'),
    kpi('Trade skew', r.flow.medianTradeSkew.toFixed(2), `wallet skew ${r.flow.medianWalletSkew.toFixed(2)}`),
  ].join('');
}

const charts: Record<string, string> = {};

function renderCharts(s: Snapshot, b: Brief) {
  const meta = { capturedAt: s.capturedAt, digest: b.digest };
  charts.rotation = rotationChart(b.report.sectors, { ...meta, title: 'Solana sector rotation', subtitle: '24h volume share vs market cap share, Solana-first baskets' });
  charts.scatter = scatterChart(s.pools, { ...meta, title: 'Pool liquidity vs 24h turnover', subtitle: `Trending, new and top Solana pools; wash line at ${state.thresholds.washRatio}x` }, 760, state.thresholds);
  charts.survival = survivalChart(b.report.survival, { ...meta, title: 'Pool health by age', subtitle: `Alive = liquidity >= ${usd(state.thresholds.aliveLiquidityUsd, 0)} and >= ${state.thresholds.aliveTradesH1} trades in the last hour` });
  $('#chart-rotation')!.innerHTML = charts.rotation;
  $('#chart-scatter')!.innerHTML = charts.scatter;
  $('#chart-survival')!.innerHTML = charts.survival;
}

function renderWatchlist(s: Snapshot) {
  const at = new Date(s.capturedAt);
  const rows = s.pools
    .filter((p) => washFlag(p, state.thresholds) !== 'dust')
    .sort((a, b) => volumeToLiquidity(b) - volumeToLiquidity(a))
    .slice(0, 12)
    .map((p) => {
      const f = washFlag(p, state.thresholds);
      const ts = tradeSkew(p);
      const ws = walletSkew(p);
      const age = ageHours(p, at);
      return `<tr>
        <td class="l"><a href="https://www.geckoterminal.com/solana/pools/${encodeURIComponent(p.address)}" target="_blank" rel="noopener">${escapeHtml(p.name)}</a></td>
        <td class="l mono">${escapeHtml(p.dex)}</td>
        <td>${usd(p.reserveUsd)}</td><td>${usd(p.volumeUsd.h24)}</td>
        <td class="mono">${ratio(volumeToLiquidity(p))}</td>
        <td class="mono ${ts >= 0 ? 'pos' : 'neg'}">${ts.toFixed(2)}</td>
        <td class="mono ${ws >= 0 ? 'pos' : 'neg'}">${ws.toFixed(2)}</td>
        <td class="mono">${age === null ? 'n/a' : age < 48 ? `${age.toFixed(1)}h` : `${(age / 24).toFixed(0)}d`}</td>
        <td><span class="flag ${f}">${f}</span></td></tr>`;
    })
    .join('');
  $('#watchlist')!.innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th class="l">Pool</th><th class="l">DEX</th><th>Liquidity</th><th>24h volume</th><th>Vol/Liq</th><th>Trade skew</th><th>Wallet skew</th><th>Age</th><th>Flag</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderLedger(s: Snapshot) {
  const history = parseHistory(localStorage.getItem(HISTORY_KEY));
  const base = baselineFor(history, s.capturedAt, 5);
  const el = $('#ledger')!;
  if (!base) {
    $('#ledger-note')!.textContent = `${history.length} snapshot(s) stored`;
    el.innerHTML = `<p style="margin:0 0 10px;color:var(--muted);font-size:13.5px">No earlier snapshot of these pools in this browser yet. Every live refresh is saved locally; come back in 5 minutes or more and this panel will show how much liquidity each pool kept.</p>
      <p style="margin:0;color:var(--muted);font-size:13px">For server-side history, run <code>npm run snapshot</code> on a schedule and compare the JSON files.</p>`;
    return;
  }
  const rep = compareRetention(base, s, state.thresholds);
  $('#ledger-note')!.textContent = `vs ${base.capturedAt.slice(11, 16)} UTC (${rep.elapsedHours.toFixed(1)}h earlier)`;
  const worst = rep.rows.slice(0, 6)
    .map((r) => `<tr><td class="l">${escapeHtml(r.name)}</td><td>${usd(r.before)}</td><td>${usd(r.after)}</td><td class="mono ${r.ratio >= 1 ? 'pos' : 'neg'}">${pct(r.ratio, 0)}</td></tr>`)
    .join('');
  el.innerHTML = `<div class="kpis" style="grid-template-columns:repeat(3,minmax(0,1fr));border:0">
      ${kpi('Matched pools', String(rep.matched), `${rep.vanished} left the feeds`)}
      ${kpi('Median retention', pct(rep.medianRetention, 0), 'liquidity now / before')}
      ${kpi('Kept half+', pct(rep.keptHalfShare, 0), 'of matched pools')}
    </div>
    <div class="table-wrap"><table class="data"><thead><tr><th class="l">Biggest drains</th><th>Before</th><th>Now</th><th>Kept</th></tr></thead><tbody>${worst}</tbody></table></div>`;
}

async function renderNote(s: Snapshot, b: Brief) {
  $('#note')!.textContent = b.markdown;
  const problems = citationProblems(b);
  const wallet = detectWallet();
  const memo = buildMemo(b.digest, b.capturedAt);
  const att = state.attest;
  const isArchivedFixture = state.fixture !== null && s === state.fixture;
  const liveCount = isArchivedFixture ? 0 : s.sources.filter((x) => x.origin !== 'fixture').length;
  $('#verify')!.innerHTML = `
    <div class="row"><span>Snapshot digest</span><span class="digest">${b.digest}</span></div>
    <div class="row"><span>Citations</span><span class="${problems.length ? 'neg' : 'ok'}">${problems.length ? escapeHtml(problems.join('; ')) : `${b.sources.length} endpoints cited, attribution present`}</span></div>
    <div class="row"><span>Live sources</span><span>${liveCount} of ${s.sources.length}${isArchivedFixture ? ' (archived snapshot)' : ''}</span></div>
    <div class="row"><span>Devnet memo</span><span>${escapeHtml(memo.slice(0, 36))}... (<a href="https://explorer.solana.com/address/${MEMO_PROGRAM_ID}?cluster=devnet" target="_blank" rel="noopener">Memo v2</a>)</span></div>
    ${att ? `<div class="row"><span>Attested</span><span><a href="${explorerTxUrl(att.signature)}" target="_blank" rel="noopener">${shortAddr(att.signature)}</a> by ${shortAddr(att.wallet)}</span></div>` : ''}
    <div class="actions">
      <button class="btn primary" id="copy-md">Copy note</button>
      <button class="btn" id="dl-md">.md</button>
      <button class="btn" id="dl-json">.json</button>
      <button class="btn" id="dl-html">.html</button>
      <button class="btn" id="dl-csv">.csv</button>
      <button class="btn" id="dl-snap">Snapshot</button>
      <button class="btn" id="verify-digest">Recompute digest</button>
      <button class="btn" id="attest" ${wallet ? '' : 'title="Install Phantom or Solflare to attest"'}>${wallet ? `Attest on Devnet (${wallet.name})` : 'Attest on Devnet'}</button>
    </div>`;
  const stamp = s.capturedAt.replace(/[:.]/g, '-');
  $('#copy-md')!.onclick = () => copy(b.markdown, 'Research note');
  $('#dl-md')!.onclick = () => download(`pulsebench-${stamp}.md`, 'text/markdown', b.markdown);
  $('#dl-json')!.onclick = () => download(`pulsebench-${stamp}.json`, 'application/json', b.json);
  $('#dl-html')!.onclick = () => download(`pulsebench-${stamp}.html`, 'text/html', b.html);
  $('#dl-csv')!.onclick = () => download(`pulsebench-pools-${stamp}.csv`, 'text/csv;charset=utf-8', poolsToCsv(s, state.thresholds));
  $('#dl-snap')!.onclick = () => download(`pulsebench-snapshot-${stamp}.json`, 'application/json', JSON.stringify(s, null, 2));
  $('#verify-digest')!.onclick = async () => {
    const d = await digestOf(s);
    toast(d === b.digest ? 'Digest matches the snapshot' : 'Digest mismatch');
  };
  $('#attest')!.onclick = async () => {
    try {
      const res = await attestOnDevnet(b.digest, b.capturedAt);
      state.attest = { signature: res.signature, wallet: res.wallet };
      toast('Digest written to Solana Devnet');
      void renderNote(s, b);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Attestation failed');
    }
  };
}

function renderMethod(s: Snapshot) {
  const t = state.thresholds;
  $('#method')!.innerHTML = `
    <p><b>Pools.</b> Trending, new and top Solana pools, merged by address. Without a key they come from the public GeckoTerminal API; with a CoinGecko key they come from the CoinGecko onchain endpoints, which serve the same data.</p>
    <p><b>Wash screen.</b> 24h volume divided by pool liquidity. Above ${t.washRatio}x is flagged wash, above ${t.watchRatio}x watch. Pools under ${usd(t.dustLiquidityUsd, 0)} are excluded because the ratio is meaningless on dust.</p>
    <p><b>Survival.</b> A pool is alive with at least ${usd(t.aliveLiquidityUsd, 0)} of liquidity and ${t.aliveTradesH1} trades in the last hour; fading with at least ${usd(t.dustLiquidityUsd, 0)}; otherwise dead. Bucketed by age since pool creation.</p>
    <p><b>Concentration.</b> Gini coefficient and HHI over pool liquidity. Gini 0 means equal pools; close to 1 means a few pools hold everything.</p>
    <p><b>Sectors.</b> CoinGecko categories for DeFi, Liquid Staked SOL, Solana Meme, DePIN and RWA. DeFi, DePIN and RWA keep only coins tagged solana-ecosystem and not ethereum-ecosystem, so bridged multichain tokens do not drown out Solana projects.</p>
    <p><b>Digest &amp; Attestation Scope.</b> SHA-256 of the snapshot as canonical JSON (sorted keys, numbers rounded to 1e-8). Devnet SPL Memo v2 proves tamper-evident editorial provenance after publication (not upstream RPC truth); download the snapshot and recompute the digest offline at any time.</p>`;
  $('#sources')!.innerHTML = s.sources
    .map((x) => `<li><span>${escapeHtml(x.provider)}</span> ${escapeHtml(x.label)} - ${x.origin} - <a href="${escapeHtml(x.url)}" target="_blank" rel="noopener">${escapeHtml(x.url)}</a></li>`)
    .join('');
}

async function render() {
  const s = state.snapshot;
  if (!s) return;
  const b = await buildBrief(s, { thresholds: state.thresholds });
  state.brief = b;
  renderDateline(s, b);
  const items = b.headlines.map((h) => `<li>${escapeHtml(h)}</li>`).join('');
  $('#findings')!.innerHTML = items;
  renderKpis(b);
  renderCharts(s, b);
  renderLedger(s);
  renderWatchlist(s);
  await renderNote(s, b);
  renderMethod(s);
}

function setStatus(msg: string) {
  state.status = msg;
  const el = $('#status');
  if (el) el.textContent = msg;
}

async function refresh() {
  if (state.busy) return;
  state.busy = true;
  const btn = $<HTMLButtonElement>('#refresh');
  if (btn) btn.disabled = true;
  const mode = accessMode(access());
  try {
    const snap = await collectSnapshot({
      transport: browserTransport,
      access: access(),
      fallback: state.fixture,
      // The keyless CoinGecko tier allows only a few calls a minute, so space them out
      // and avoid hammering CORS-stripped 429s in browser mode (falls back cleanly to archived slice).
      spacingMs: mode === 'keyless' ? { CoinGecko: 4500, GeckoTerminal: 2500 } : 250,
      fetch: { retries: mode === 'keyless' ? 0 : 1, baseDelayMs: mode === 'keyless' ? 6000 : 2000, maxDelayMs: 15_000 },
      membership: loadMembership(mode),
      onMembership: (m) => saveMembership(mode, m),
      onProgress: setStatus,
    });
    state.snapshot = snap;
    const live = snap.sources.filter((x) => x.origin !== 'fixture').length;
    setStatus(`${live}/${snap.sources.length} endpoints live`);
    if (live > 0) {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(pushHistory(parseHistory(localStorage.getItem(HISTORY_KEY)), toEntry(snap))));
      try {
        localStorage.setItem(CACHE_STORE, JSON.stringify(snap));
      } catch {
        /* storage full: the cache is only an optimization */
      }
    }
    await render();
  } catch (e) {
    setStatus(e instanceof Error ? e.message : 'Refresh failed');
  } finally {
    state.busy = false;
    if (btn) btn.disabled = false;
  }
}

function bindControls() {
  const wash = $<HTMLInputElement>('#th-wash')!;
  const alive = $<HTMLInputElement>('#th-alive')!;
  wash.value = String(state.thresholds.washRatio);
  alive.value = String(state.thresholds.aliveLiquidityUsd);
  const syncLabels = () => {
    $('#th-wash-v')!.textContent = `${wash.value}x`;
    $('#th-alive-v')!.textContent = usd(Number(alive.value), 0);
  };
  syncLabels();
  const onChange = () => {
    state.thresholds = { ...state.thresholds, washRatio: Number(wash.value), aliveLiquidityUsd: Number(alive.value) };
    syncLabels();
    void render();
  };
  wash.oninput = onChange;
  alive.oninput = onChange;

  $('#refresh')!.onclick = () => void refresh();
  $('#key-toggle')!.onclick = () => $('#keybox')!.classList.toggle('open');
  const input = $<HTMLInputElement>('#key-input')!;
  const plan = $<HTMLSelectElement>('#key-plan')!;
  const existing = sessionStorage.getItem(KEY_STORE);
  plan.value = sessionStorage.getItem(PLAN_STORE) ?? 'demo';
  if (existing) input.placeholder = `Using ${maskKey(existing)}`;
  $('#key-save')!.onclick = () => {
    const v = input.value.trim();
    if (!v) return toast('Paste a key first');
    // Session storage only: the key disappears when the tab closes.
    sessionStorage.setItem(KEY_STORE, v);
    sessionStorage.setItem(PLAN_STORE, plan.value);
    input.value = '';
    input.placeholder = `Using ${maskKey(v)}`;
    toast(`Key saved for this tab (${plan.value})`);
    void refresh();
  };
  $('#key-clear')!.onclick = () => {
    sessionStorage.removeItem(KEY_STORE);
    sessionStorage.removeItem(PLAN_STORE);
    input.placeholder = 'CoinGecko API key (optional)';
    toast('Key cleared, back to keyless mode');
  };

  document.querySelectorAll<HTMLButtonElement>('[data-dl]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.dl!;
      if (charts[k]) download(`pulsebench-${k}-${(state.snapshot?.capturedAt ?? '').replace(/[:.]/g, '-')}.svg`, 'image/svg+xml', charts[k]!);
    };
  });
  document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.copy!;
      if (charts[k]) void copy(charts[k]!, 'SVG embed code');
    };
  });
}

async function boot() {
  shell();
  bindControls();
  try {
    const res = await fetch('./fixtures/snapshot.json');
    const json = await res.json();
    if (isSnapshot(json)) {
      state.fixture = json;
      // The archived snapshot is a real earlier capture, so it doubles as the
      // first baseline for the retention ledger.
      localStorage.setItem(HISTORY_KEY, JSON.stringify(pushHistory(parseHistory(localStorage.getItem(HISTORY_KEY)), toEntry(json))));
    }
  } catch {
    /* no fixture: live only */
  }
  const params = new URLSearchParams(location.search);
  let cached: Snapshot | null = null;
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_STORE) ?? 'null');
    if (isSnapshot(c) && Date.now() - Date.parse(c.capturedAt) < CACHE_MAX_AGE_MS) cached = c;
  } catch {
    cached = null;
  }
  state.snapshot = cached ?? state.fixture;
  if (state.snapshot) await render();
  if (params.get('fixture') === '1') {
    setStatus('Showing the archived snapshot');
    return;
  }
  if (!cached) await refresh();
  else setStatus('Showing a live snapshot from the last 10 minutes');
}

void boot();
