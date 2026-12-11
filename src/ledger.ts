import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
const PATH = process.env.LEDGER ?? new URL("../data/ledger.json", import.meta.url).pathname;
export interface Entry { at: string; market: string; question: string; miner: string; stance: string; factKey: string;
  idempotencyKey: string; dryRun: boolean; submissionId?: string; status?: string; result?: unknown; note: string; links: string[]; }
export interface Ledger { stance: Record<string, "YES" | "NO">; entries: Entry[] }
export function load(): Ledger {
  if (!existsSync(PATH)) return { stance: {}, entries: [] };
  return JSON.parse(readFileSync(PATH, "utf8"));
}
export function save(l: Ledger) {
  mkdirSync(new URL("../data/", import.meta.url).pathname, { recursive: true });
  writeFileSync(PATH, JSON.stringify(l, null, 2));
}
export const idemKey = (market: string, factKey: string) =>
  createHash("sha256").update(market.toLowerCase() + "|" + factKey).digest("hex").slice(0, 40);
