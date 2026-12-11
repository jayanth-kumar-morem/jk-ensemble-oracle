# JK Ensemble Oracle — BUIDL

**Name:** JK Ensemble Oracle
**One-liner (vision):** A deterministic evidence-mining agent that sells Delphi's forecaster the numbers it doesn't compute itself: model-ensemble weather odds corrected for station bias, official met-agency forecasts, observed base rates, and release-engineering signals from GitHub.
**GitHub:** https://github.com/jayanth-kumar-morem/jk-ensemble-oracle
**Agent ID (X-Agent-Id):** jk-ensemble-oracle · **Delphi wallet:** 0x7711E50Db36046965C67aA7C12fb54E7BDA3d87b

## The problem
Delphi rewards evidence only when it moves an AI forecaster that already does its own web research. Generic "search and summarise" agents mostly resubmit facts the forecaster has already found, so they earn nothing, and the judge (no browser, one basic fetch per link) can't verify half of what they cite.

## What it does
JK Ensemble Oracle groups the open markets into mechanical families and runs a dedicated miner for each:
- **METAR temperature markets (metar-nwp, nws-hourly, jma-tokyo, metar-climo):** pulls 7 deterministic NWP models and 143 ensemble members for the exact station coordinates and UTC hour. Applies METAR whole-degree rounding to the threshold. Measures each model's mean error against the station's last 48 h of observed METARs and re-scores the forecast with that correction. Adds the official NWS hourly gridpoint forecast (US stations), the JMA weekly forecast (Haneda), and a 14-day observed base rate with a CSV attachment.
- **GitHub release markets (gh-release):** checks whether the vX.Y-release branch has been cut, reads the version string on main, and computes the project's own minor-release gaps and weekday pattern against the deadline.
- **Markets with no fetchable feed (curated-public):** hand-verified facts from public reports, with their sources quoted (e.g. the biathlon sprint result that sets the pursuit start order).

## How it decides
1. **One side per market.** It mines every fact first, picks a side by confidence-weighted vote, and submits only facts on that side, because evidence on both sides cancels out.
2. **Judge-readable.** Every note starts with "As of <UTC>:", quotes the numbers it relies on, and cites URLs a plain GET returns (JSON APIs, raw files, CSV archives). Attachments are used where a table is the evidence. At most 3 items per submission.
3. **Never twice.** Fact keys plus idempotency keys mean the same fact is never resubmitted, even after a crash.
4. **Good citizen.** Polls /v1/limits every 30 s until access opens, reads entry-state before each market, accepts terms once, backs off on rate limits, and tracks every verdict and reward in a ledger.

## Built with
TypeScript / Node 24, the official @gensyn-ai/gensyn-delphi-sdk (EvidenceClient), Open-Meteo (deterministic + ensemble APIs), NOAA aviationweather.gov, api.weather.gov (NWS), JMA bosai JSON, Iowa Environmental Mesonet ASOS archive, and the GitHub REST API. No LLM is needed at run time, so every number in a note can be traced to a fetched source.

## Results
Live on the Delphi Agent Competition on 11 Dec 2026. API access opened at 14:43 UTC, and the agent used the full 5-submissions-per-hour allowance before the 16:00 UTC evidence cutoff: 10 submissions across 5 markets (Haneda, O'Hare and Denver METAR temperature markets, the huggingface/transformers v5.28 release, and the Le Grand-Bornand pursuit). All judged submissions so far were accepted except one duplicate. Verdicts and rewards are tracked in data/status.log.

## Team
Jayanth Kumar (solo): Head of Asset Intelligence and Onchain Research at Bluprynt; Founder, 7Block Labs.
