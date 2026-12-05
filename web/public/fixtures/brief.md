# PulseBench Solana research note

Snapshot (UTC): 2026-12-05T11:14:52.000Z  
SHA-256: `2576b065dfb8feb050bc44b90fbddf0526dfec7fdf116a24241a33ba0dd5fa6b`  
Network: Solana

## Key findings

- Meme drew 37.7% of Solana-first sector volume against 14.8% of market cap (+22.9 pts attention premium).
- Liquid Staked SOL traded below its weight: 13.2% of volume on 25.0% of market cap.
- 11 of 51 screened pools turned over more than 20x their liquidity in 24h; they account for 11.0% of screened volume.
- Of 20 visible pools younger than 6 hours, 0 (0%) clear the $5,000 liquidity and 5-trades-per-hour floor.
- Liquidity across the 58 sampled pools has a Gini of 0.81; the top 5 pools hold 61.3%.

## Sector rotation (Solana-first baskets)

| Sector | Coins | Market cap | 24h volume | Vol share | Cap share | Attention | 24h | 7d | Rotation |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| DeFi | 25 | $4.5B | $569.5M | 38.6% | 43.0% | -4.4 pts | -12.8% | -16.0% | -10.5% |
| Liquid Staked SOL | 29 | $2.6B | $193.8M | 13.2% | 25.0% | -11.8 pts | -15.4% | -17.3% | -13.0% |
| Meme | 250 | $1.5B | $555.5M | 37.7% | 14.8% | +22.9 pts | -13.0% | -13.7% | -11.0% |
| DePIN | 10 | $650.7M | $77.9M | 5.3% | 6.3% | -1.0 pts | -9.4% | -16.7% | -7.0% |
| RWA | 37 | $1.1B | $77.1M | 5.2% | 11.0% | -5.7 pts | -3.5% | -3.2% | -3.0% |

## Pool survival by age

| Age | Pools | Alive | Fading | Dead | Alive rate | Median liquidity | Median 24h price |
|---|---:|---:|---:|---:|---:|---:|---:|
| < 1h | 20 | 0 | 13 | 7 | 0% | $1.3K | -0.7% |
| 1-6h | 0 | 0 | 0 | 0 | n/a | $0 | 0.0% |
| 6-24h | 4 | 4 | 0 | 0 | 100% | $65.2K | +2076.0% |
| 1-7d | 9 | 7 | 2 | 0 | 78% | $51.4K | -19.8% |
| 7-30d | 2 | 2 | 0 | 0 | 100% | $47.6K | -33.4% |
| > 30d | 23 | 23 | 0 | 0 | 100% | $1.1M | -15.5% |

## Wash-volume screen

Organic 26, elevated 14, wash 11, dust (excluded) 7, churn suspects 3.

| Pool | DEX | Liquidity | 24h volume | Vol/Liq |
|---|---|---:|---:|---:|
| ACR / SOL | pumpswap | $1.3K | $1.5M | 1181.7x |
| QEPE / SOL | pumpswap | $2.4K | $1.4M | 592.0x |
| P=NIS / SOL | pumpswap | $82.9K | $6.9M | 82.6x |
| Jesus / SOL | pumpswap | $51.4K | $4.2M | 81.6x |
| Suzy / SOL | pumpswap | $30.8K | $2.2M | 72.5x |
| SOL / USDC | orca | $20.0K | $894.0K | 44.8x |
| SOL / USDC | raydium-clmm | $232.9K | $5.6M | 24.2x |
| Pois / SOL | pumpswap | $106.1K | $2.5M | 23.5x |

## Concentration and orderflow

- Total sampled liquidity: $43.2M
- Gini 0.813, HHI 0.134, top-5 share 61.3%
- Median trade skew 0.142, median wallet skew 0.044, divergent pools 2
- Liquidity by DEX: orca 46.0%, pumpswap 17.8%, raydium-clmm 12.2%, raydium 10.8%, meteora 8.2%

## Method

- Wash flag: 24h volume / liquidity > 20x (elevated above 5x). Pools under $1.0K liquidity are excluded as dust.
- Alive: liquidity >= $5.0K and >= 5 trades in the last hour. Survival is point-in-time; pools that already died are not in the feeds.
- Sectors: CoinGecko categories decentralized-finance-defi, liquid-staked-sol, solana-meme-coins, depin, real-world-assets-rwa. DeFi, DePIN and RWA are limited to solana-ecosystem minus ethereum-ecosystem (top 250 each).
- Skew: (buys - sells) / (buys + sells) on 24h trade counts; wallet skew uses distinct buyers vs sellers.
- Digest: SHA-256 over canonical JSON of the snapshot (sorted keys, numbers rounded to 1e-8).

## Sources

- GeckoTerminal - Solana trending pools (live, HTTP 200, 2026-12-05T11:14:52.000Z): https://api.geckoterminal.com/api/v2/networks/solana/trending_pools
- GeckoTerminal - Solana new pools (live, HTTP 200, 2026-12-05T11:14:52.000Z): https://api.geckoterminal.com/api/v2/networks/solana/new_pools
- GeckoTerminal - Solana top pools (live, HTTP 200, 2026-12-05T11:14:52.000Z): https://api.geckoterminal.com/api/v2/networks/solana/pools
- CoinGecko - Markets: solana-ecosystem (live, HTTP 200, 2026-12-05T11:14:52.000Z): https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=1&price_change_percentage=24h%2C7d
- CoinGecko - Markets: ethereum-ecosystem (live, HTTP 200, 2026-12-05T11:14:52.000Z): https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=ethereum-ecosystem&order=market_cap_desc&per_page=250&page=1&price_change_percentage=24h%2C7d
- CoinGecko - Markets: decentralized-finance-defi (live, HTTP 200, 2026-12-05T11:14:52.000Z): https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=decentralized-finance-defi&order=market_cap_desc&per_page=250&page=1&price_change_percentage=24h%2C7d
- CoinGecko - Markets: liquid-staked-sol (live, HTTP 200, 2026-12-05T11:14:52.000Z): https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=liquid-staked-sol&order=market_cap_desc&per_page=250&page=1&price_change_percentage=24h%2C7d
- CoinGecko - Markets: solana-meme-coins (live, HTTP 200, 2026-12-05T11:14:52.000Z): https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=solana-meme-coins&order=market_cap_desc&per_page=250&page=1&price_change_percentage=24h%2C7d
- CoinGecko - Markets: depin (live, HTTP 200, 2026-12-05T11:14:52.000Z): https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=depin&order=market_cap_desc&per_page=250&page=1&price_change_percentage=24h%2C7d
- CoinGecko - Markets: real-world-assets-rwa (live, HTTP 200, 2026-12-05T11:14:52.000Z): https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=real-world-assets-rwa&order=market_cap_desc&per_page=250&page=1&price_change_percentage=24h%2C7d

Data provided by CoinGecko - https://www.coingecko.com/
