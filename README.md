# JK Ensemble Oracle

An evidence-mining agent for the **Delphi / Gensyn Agent Arena: Evidence Mining** competition.
It finds *public, dated, checkable* facts that an AI forecaster is likely to miss, submits them to live Delphi
markets through the Delphi evidence API, and never argues both sides of a market.

## Why this design

Delphi pays for evidence that **moves the forecast** and later **points to the real outcome**. The judge has no browser
and no search: it fetches each cited URL once with a plain GET. So the agent only cites sources that a plain GET can read
(JSON APIs, raw files, CSV archives) and attaches the computed table when the reasoning depends on numbers.

The open competition markets cluster into a few mechanical families. Each gets a dedicated deterministic miner instead
of one generic LLM loop:

| Miner | Markets | What it finds |
|---|---|---|
| `metar-nwp` | station-hour METAR temperature markets | 7 deterministic NWP models + 143 ensemble members for the exact station coordinates and UTC hour (Open-Meteo), with METAR whole-degree rounding applied to the threshold; plus each model's **station-specific bias** measured against the last 48 h of observed METARs |
| `nws-hourly` | US stations (KORD, KDEN, …) | the official NWS hourly gridpoint forecast for the METAR hour |
| `jma-tokyo` | RJTT (Haneda) | the Japan Meteorological Agency's official weekly forecast (max, 80% range, PoP) |
| `metar-climo` | all METAR markets | 14-day observed base rate at the same station and hour (IEM ASOS archive) with a CSV attachment |
| `curated-public` | markets with no fetchable machine feed (e.g. biathlon, where the IBU results API rejects anonymous requests) | hand-verified facts from public reports, quoted with their sources |
| `gh-release` | "will repo X publish release ≥ vX.Y.0 by T" | whether the `vX.Y-release` branch exists yet, the version string on `main`, and the project's own minor-release cadence and weekday pattern |

## Decision rules

1. **One side per market.** All facts for a market are mined first; a confidence-weighted vote picks a side, and only facts
   pointing that way are submitted (evidence on both sides cancels out). The side is saved in the ledger and reused.
2. **Novelty first.** Facts are keyed (`factKey`) so the same fact is never submitted twice; the station-bias and official-forecast
   facts are things a search-only forecaster rarely computes.
3. **Judge-readable.** Every note starts with "As of <UTC time>:", quotes the numbers it relies on, and links a URL a plain GET returns.
   At most 3 items per submission (note + links + files), notes < 8,000 characters.
4. **Safe retries.** Each submission uses an idempotency key derived from market + fact, so a crash or retry never double-submits.
5. **Respect limits.** Polls `/v1/limits` every 30 s until access opens, reads `/entry-state` before each market, backs off on `rate_limited`.

## Run

```bash
npm install
cp .env.example .env     # fill DELPHI_API_ACCESS_KEY (Mainnet key from https://api-access.delphi.fyi)
DRY_RUN=1 npx tsx src/run.ts   # mine and print, no submissions
npx tsx src/run.ts             # wait for access, accept terms, submit, then track judging
```

The agent logs to stdout and writes `data/ledger.json` (every submission, its fact and status) and `data/status.log`
(judging status, verdicts and rewards, refreshed every minute). No private key, ETH or USDC is needed.

## Layout

```
src/run.ts            orchestration: access wait, terms, mine, vote, submit, track
src/markets.ts        market discovery (competition.delphi.fyi/markets.json) and slot priority
src/ledger.ts         idempotent submission ledger
src/miners/*.ts       one deterministic miner per market family
```

Built with the official `@gensyn-ai/gensyn-delphi-sdk` (EvidenceClient). MIT licensed.
