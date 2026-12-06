# PulseBench Solana

**Which Solana pools survive, and where is the money rotating?**

PulseBench is an open-source data desk for Solana. It pulls live pools and sector baskets from CoinGecko and GeckoTerminal, screens them for liquidity survival, wash-style turnover and concentration, and turns each snapshot into a research note you can publish as is. Every number in the note links back to the exact endpoint it came from, and the whole snapshot is pinned by a SHA-256 digest that anyone can recompute (or anchor on Solana Devnet with one wallet click).

It is built for analysts, researchers and crypto writers who need charts they can cite, not for traders who need a terminal.

- **Live site:** https://alphonshhhomenicmtu.github.io/pulsebench-solana/
- **Demo video (1080p):** https://www.youtube.com/watch?v=9TbFOghqFyE
- **Works with no API key.** Add a CoinGecko Demo or Analyst key only if you want higher rate limits.

> Data provided by [CoinGecko](https://www.coingecko.com/).

## Screenshots

**Overview: auto-written findings, KPIs and sector rotation**

![Observatory overview](docs/screenshots/01-observatory-overview.png)

**Survival by pool age, retention ledger and wash-volume watchlist**

![Survival and watchlist](docs/screenshots/02-survival-and-watchlist.png)

**Cited research note with digest check and Devnet attestation**

![Research note](docs/screenshots/03-cited-research-note.png)

## What it measures

| Question | Metric | How |
|---|---|---|
| Is a sector getting more attention than its size? | Attention premium | Share of 24h volume minus share of market cap, across five Solana-first baskets |
| Is money moving in or out right now? | Rotation signal | Cap-weighted 24h price move minus the average daily move over 7 days |
| Is that volume real? | Vol/Liq wash flag | 24h volume / pool liquidity; above 20x is flagged, 5-20x goes on a watch list, pools under $1K are ignored as dust |
| Are a few wallets churning? | Trades per trader, wallet vs trade skew | 24h trades / distinct buyers+sellers; buy-sell skew on trade counts vs on wallets |
| Do new pools last? | Survival by age | Share of pools in each age bucket with at least $5K liquidity and 5 trades in the last hour |
| Did they keep their liquidity? | Retention ledger | Same pools, two snapshots: liquidity now / liquidity before |
| Who holds the depth? | Gini, HHI, top-5 share | Over pool liquidity, plus a breakdown by DEX |

Both thresholds that matter most (wash line and alive floor) are sliders in the UI, and every chart, KPI and note recomputes when you move them.

### Honest limits

- **Survivorship.** The pool feeds only list pools that still exist, so the older age buckets look healthier than the launchpad really is. The survival chart says so, and the retention ledger exists for true before/after numbers.
- **Trade counts, not side volume.** GeckoTerminal does not split volume by buy and sell, so skew is computed on trade and wallet counts.
- **Category tags.** Sector baskets use CoinGecko's own categories. DeFi, DePIN and RWA are limited to coins tagged `solana-ecosystem` and not `ethereum-ecosystem` (top 250 of each). Without that filter, bridged multichain tokens such as LINK, AAVE and tokenized treasuries swamp the Solana picture.

## How the CoinGecko API is used

All data comes from CoinGecko products: the CoinGecko API for market data, and the onchain DEX API (GeckoTerminal) for pools.

| Data | Keyless endpoint | With a CoinGecko key |
|---|---|---|
| Trending Solana pools | `GET https://api.geckoterminal.com/api/v2/networks/solana/trending_pools` | `GET /api/v3/onchain/networks/solana/trending_pools` |
| New Solana pools | `GET https://api.geckoterminal.com/api/v2/networks/solana/new_pools` | `GET /api/v3/onchain/networks/solana/new_pools` |
| Top Solana pools | `GET https://api.geckoterminal.com/api/v2/networks/solana/pools` | `GET /api/v3/onchain/networks/solana/pools` |
| Sector baskets | `GET https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=<id>&per_page=250&price_change_percentage=24h,7d` | same path on the Demo or Pro host |

Categories used: `decentralized-finance-defi`, `liquid-staked-sol`, `solana-meme-coins`, `depin`, `real-world-assets-rwa`, plus `solana-ecosystem` and `ethereum-ecosystem` for the Solana-first filter.

From the pool payloads we read `reserve_in_usd`, `volume_usd` (m5/h1/h6/h24), `transactions` (buys, sells, buyers, sellers), `price_change_percentage`, `pool_created_at` and the DEX relationship. From `/coins/markets` we read market cap, 24h volume and the 24h/7d price change.

**Key handling.**

- With no key, nothing is sent but public requests.
- In the browser you can paste a key under **API key**. It is kept in `sessionStorage` for that tab only, sent as the documented `x_cg_demo_api_key` / `x_cg_pro_api_key` query parameter, and shown masked.
- In Node, `scripts/snapshot.ts` reads `COINGECKO_API_KEY` and `COINGECKO_API_PLAN` from the environment.
- Every URL that leaves the fetch layer (citations, errors, saved snapshots) goes through `redactUrl`, and tests assert that no key ever reaches a snapshot or a brief.

**Rate limits.** Keyless CoinGecko calls are spaced 4.5 s apart and retried with exponential backoff that honors `Retry-After`. Category membership lists are cached for 24 hours. If an endpoint still fails, that slice falls back to a real snapshot captured from the same endpoints and bundled with the site; the source is labelled `fixture` in the UI and in every exported note, so nothing is passed off as live when it is not.

## How Solana is used

1. **Subject.** Every pool, DEX and sector basket is Solana: pump.fun-style launches on PumpSwap, Raydium and Orca CLMM pools, Liquid Staked SOL, Solana memes, DePIN and RWA projects that live on Solana first.
2. **Attestation.** A research note can be anchored on **Solana Devnet** through the SPL Memo program (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`). With Phantom or Solflare installed, **Attest on Devnet** builds a memo-only transaction carrying

   ```
   pulsebench:v1:sha256=<64-hex digest>:t=<snapshot time, ISO 8601>
   ```

   and links the signature on Solana Explorer. A reader holding the exported snapshot JSON can recompute `sha256(canonicalJson(snapshot))` and compare it with the memo, which proves the numbers were not edited after the fact. `@solana/web3.js` is loaded only when you click, so readers who never attest do not download it.

## Run it locally

Requirements: Node.js 20 or newer.

```bash
git clone https://github.com/alphonshhhomenicmtu/pulsebench-solana.git
cd pulsebench-solana
npm install
npm run dev          # http://localhost:5173, live data, no key needed
```

Other commands:

```bash
npm test             # 123 Vitest unit and invariant tests
npm run typecheck    # strict TypeScript
npm run build        # static site in dist/
npm run snapshot     # capture a live snapshot + research note into ./snapshots/
```

### 60-Second Judge Verification

1. **Interactive Thresholds & Honest Provenance:** Open the [Live Observatory](https://alphonshhhomenicmtu.github.io/pulsebench-solana/) (zero API key required; or append `?fixture=1` for instant archived-snapshot determinism) and drag the **Wash line** (`5x–60x`) and **Alive floor** (`$1K–$50K`) sliders to watch all KPIs, SVG charts, and auto-written findings recompute live.
2. **Statistical Rigor & Newsroom Exports:** Scroll to **Research note** to inspect 95% Wilson survival confidence intervals, `10x–50x` wash-turnover sensitivity, and 1-click `.md`, `.json`, `.html`, `.csv`, and standalone credited `.svg` exports.
3. **Verifiable SHA-256 Digest & Solana Devnet Memo v2:** Click **Recompute digest** to confirm canonical JSON SHA-256 integrity, inspect the linked SPL Memo v2 program [`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`](https://explorer.solana.com/address/MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr?cluster=devnet), or run `npm test` locally (`123/123` passing).

Optional key (copy `.env.example` to `.env`, or export the variables):

```bash
COINGECKO_API_KEY=your-key COINGECKO_API_PLAN=pro npm run snapshot
```

Run `npm run snapshot` from cron to build your own history, then diff the JSON files or load them into a notebook.

`?fixture=1` on the site URL skips the live refresh and shows the archived snapshot, which is handy for reproducible screenshots.

## Research note format

Each note is exported as Markdown, JSON and standalone HTML, and contains:

- Snapshot time (UTC) and the SHA-256 digest of the canonical snapshot
- Auto-written key findings
- Sector rotation table, survival table, wash watchlist, concentration and orderflow figures
- The method, with the exact thresholds used
- Every endpoint URL, its provider, HTTP status, fetch time and whether it was live, cached or fixture
- CoinGecko attribution

Charts export as self-contained SVG (one click for a file, one for embed code). Each SVG carries its own caption, snapshot time, digest prefix and CoinGecko credit, so it stays attributed wherever it is pasted.

**Canonical JSON:** keys sorted at every depth, numbers rounded to 1e-8, non-finite values as `null`, no whitespace. See `src/brief/digest.ts`.

## Tests

123 tests across 10 files, all passing:

- **Statistics:** Gini equals 0 on equal shares, hits (n-1)/n on a monopoly, stays within [0, 1] on 500 seeded random distributions, is order and scale invariant and obeys Pigou-Dalton transfers; HHI within [1/n, 1]; quantiles.
- **Wash and orderflow:** exact threshold boundaries, the dust exclusion, custom thresholds, skew antisymmetry and bounds, churn detection.
- **Survival:** age buckets tile the axis with no gaps, alive + fading + dead = total, the retention ledger's matching and ratios.
- **Rotation:** shares sum to 1, attention premiums sum to 0, cap-weighted momentum, empty baskets.
- **Data layer:** parsing real-shaped GeckoTerminal / CoinGecko payloads with string numbers and nulls, error bodies, retry and backoff, per-endpoint fixture fallback, membership caching, and key redaction.
- **Briefs and charts:** citation completeness, a SHA-256 test vector, digest stability, HTML escaping, standalone credited SVG with no NaN coordinates, and an end-to-end run on the bundled real snapshot.
- **Solana:** memo format, round trip and size limit, explorer links, wallet detection.

## Project layout

```
src/
  config.ts            thresholds, sectors, age buckets, attribution
  data/                endpoints + key redaction, fetch with retry, parsers, snapshot collector, history
  analytics/           stats (Gini, HHI), flow (skew, wash), survival, rotation, report
  brief/               canonical JSON + SHA-256, Markdown / JSON / HTML research note
  charts/              SVG rotation chart, liquidity-turnover scatter, survival bars
  solana/              Devnet memo attestation
web/                   the observatory (vanilla TypeScript, no framework)
scripts/               live snapshot CLI, fixture builder, headless Chrome QA
tests/                 Vitest suites
```

## Attribution

Data provided by [CoinGecko](https://www.coingecko.com/). Pool data comes from the CoinGecko onchain API and [GeckoTerminal](https://www.geckoterminal.com/). PulseBench is not affiliated with CoinGecko. Nothing here is financial advice.

## License

MIT
