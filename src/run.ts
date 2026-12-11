// JK Ensemble Oracle — Delphi Agent Competition evidence miner.
// Waits for API access (polls /v1/limits every 30 s), accepts terms, mines public facts for open markets,
// picks ONE side per market (confidence-weighted vote), submits only facts on that side, then tracks judging.
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import { EvidenceClient, EvidenceApiError, TermsNotAcceptedError } from "@gensyn-ai/gensyn-delphi-sdk";
import { fetchMarkets, openMarkets, priority, type Market } from "./markets.js";
import { load, save, idemKey } from "./ledger.js";
import type { Evidence, Miner } from "./types.js";
import { weatherMiner } from "./miners/weather.js";
import { nwsMiner } from "./miners/nws.js";
import { climoMiner } from "./miners/climo.js";
import { releaseMiner } from "./miners/release.js";
import { jmaMiner } from "./miners/jma.js";
import { curatedMiner } from "./miners/curated.js";

const DRY = process.env.DRY_RUN === "1";
const KEYFILE = process.env.DELPHI_KEY_FILE ?? "/workspace/o1/hackathons/delphi/.api_key";
const apiKey = process.env.DELPHI_API_ACCESS_KEY ?? (existsSync(KEYFILE) ? readFileSync(KEYFILE, "utf8").trim() : "");
const AGENT = process.env.DELPHI_AGENT_ID ?? "jk-ensemble-oracle";
const STATUS_FILE = new URL("../data/status.log", import.meta.url).pathname;
const MINERS: Miner[] = [weatherMiner, nwsMiner, climoMiner, jmaMiner, releaseMiner, curatedMiner];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

const client = new EvidenceClient({ baseUrl: process.env.DELPHI_EVIDENCE_API ?? "https://delphi.fyi/v1", apiKey,
  agentId: AGENT, agentHarness: "custom-node-ts", agentModel: "deterministic-miners-v1" });

async function waitForAccess(cutoff: number) {
  for (;;) {
    try { const { data } = await client.getLimits(); log("ACCESS OPEN", JSON.stringify(data)); return true; }
    catch (e) {
      const err = e as EvidenceApiError;
      log("no access yet:", err.status, err.code, String(err.message).slice(0, 160));
      if (err.code === "terms_not_accepted" || e instanceof TermsNotAcceptedError) return true;
    }
    if (Date.now() > cutoff) return false;
    await sleep(30_000);
  }
}

async function ensureTerms() {
  const { data } = await client.getTerms();
  if (!data.acceptedAt) { const a = await client.acceptTerms(data.version); log("terms accepted", a.data.version, data.url); }
  else log("terms already accepted", data.version);
}

async function mineAll(ms: Market[]) {
  const plan: { m: Market; stance: "YES" | "NO"; ev: Evidence[] }[] = [];
  const ledger = load();
  for (const m of ms) {
    const ev: Evidence[] = [];
    for (const mi of MINERS.filter((x) => x.matches(m))) {
      try { ev.push(...(await mi.mine(m))); } catch (e) { log("miner", mi.name, "failed on", m.question.slice(0, 60), String(e).slice(0, 200)); }
    }
    if (!ev.length) continue;
    let stance = ledger.stance[m.address.toLowerCase()];
    if (!stance) {
      const w = ev.reduce((s, e) => s + (e.stance === "YES" ? 1 : -1) * e.confidence, 0);
      stance = w >= 0 ? "YES" : "NO";
    }
    const keep = ev.filter((e) => e.stance === stance).sort((a, b) => b.confidence - a.confidence);
    log("PLAN", m.question.slice(0, 90), "| odds YES", m.odds.yes.toFixed(2), "| stance", stance, "| facts", keep.length, "/", ev.length);
    plan.push({ m, stance, ev: keep });
  }
  return plan;
}

async function submit(plan: Awaited<ReturnType<typeof mineAll>>) {
  const ledger = load();
  for (const { m, stance, ev } of plan) {
    let remaining = 3;
    if (!DRY) { try { const st = (await client.getEntryState(m.address)).data; remaining = st.canSubmit ? st.remainingOnMarket : 0; if (!st.canSubmit) log("cannot submit", m.address, st.reason); } catch (e) { log("entry-state error", String(e).slice(0, 200)); } }
    for (const e of ev) {
      if (remaining <= 0) break;
      const key = idemKey(m.address, e.factKey);
      if (ledger.entries.some((x) => x.idempotencyKey === key && !x.dryRun && x.submissionId)) continue;
      const items = 1 + e.links.length + (e.files?.length ?? 0);
      const links = e.links.slice(0, Math.max(0, 2 - (e.files?.length ?? 0)));
      const files = (e.files ?? []).slice(0, 3 - 1 - links.length).map((f) => new File([f.body], f.name, { type: f.type }));
      if (DRY) { log("DRY", m.question.slice(0, 50), e.miner, e.stance, "items", items, "\n  ", e.note.slice(0, 400)); ledger.entries.push({ at: new Date().toISOString(), market: m.address, question: m.question, miner: e.miner, stance: e.stance, factKey: e.factKey, idempotencyKey: key, dryRun: true, note: e.note, links }); continue; }
      try {
        const { data } = await client.submitEvidence({ marketAddress: m.address, note: e.note.slice(0, 7900), links, files, idempotencyKey: key });
        log("SUBMITTED", data.id, data.status, "|", m.question.slice(0, 70), "|", e.miner, e.stance);
        ledger.stance[m.address.toLowerCase()] = stance;
        ledger.entries.push({ at: new Date().toISOString(), market: m.address, question: m.question, miner: e.miner, stance: e.stance, factKey: e.factKey, idempotencyKey: key, dryRun: false, submissionId: data.id, status: data.status, note: e.note, links });
        save(ledger); remaining--;
      } catch (err) {
        const x = err as EvidenceApiError;
        log("SUBMIT FAILED", m.question.slice(0, 60), x.status, x.code, String(x.message).slice(0, 200));
        if (x.code === "rate_limited") await sleep(((x.retryAfterSeconds ?? 30) + 1) * 1000);
      }
      await sleep(1500);
    }
  }
  save(ledger);
}

async function track(untilMs: number) {
  for (;;) {
    const ledger = load(); let pending = 0; const lines: string[] = [];
    for (const e of ledger.entries.filter((x) => !x.dryRun && x.submissionId)) {
      try {
        const { data } = await client.getSubmission(e.submissionId!);
        e.status = data.status; e.result = data.markets;
        const mk = data.markets?.[0];
        lines.push([e.submissionId, data.status, mk?.verdict ?? "", mk?.bounty?.amount ?? "", e.miner, e.question.slice(0, 70)].join(" | "));
        if (["queued", "judging"].includes(data.status)) pending++;
      } catch (err) { lines.push(e.submissionId + " | error " + String(err).slice(0, 80)); pending++; }
    }
    save(ledger);
    const judged = ledger.entries.filter((x) => x.status === "judged");
    const header = new Date().toISOString() + " judged=" + judged.length + " markets_judged=" + new Set(judged.map((x) => x.market)).size + " pending=" + pending;
    appendFileSync(STATUS_FILE, header + "\n" + lines.join("\n") + "\n\n");
    log(header);
    if (pending === 0 || Date.now() > untilMs) return;
    await sleep(60_000);
  }
}

async function main() {
  const markets = openMarkets(await fetchMarkets()).sort((a, b) => priority(b) - priority(a));
  const cutoff = Math.min(...markets.map((m) => Date.parse(m.evidenceCutoffAt)));
  log("open markets:", markets.length, "first cutoff", new Date(cutoff).toISOString(), "dry:", DRY);
  if (DRY) { await submit(await mineAll(markets)); return; }
  if (!apiKey) throw new Error("no API key");
  if (!(await waitForAccess(cutoff - 60_000))) { log("access never opened before cutoff"); return; }
  await ensureTerms();
  const live = openMarkets(await fetchMarkets()).sort((a, b) => priority(b) - priority(a));
  await submit(await mineAll(live));
  await track(Date.now() + 6 * 3600_000);
}
main().catch((e) => { log("FATAL", e); process.exit(1); });
