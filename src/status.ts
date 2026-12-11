import { readFileSync } from "node:fs";
import { EvidenceClient } from "@gensyn-ai/gensyn-delphi-sdk";
const apiKey = process.env.DELPHI_API_ACCESS_KEY ?? readFileSync(process.env.DELPHI_KEY_FILE ?? "/workspace/o1/hackathons/delphi/.api_key", "utf8").trim();
const c = new EvidenceClient({ baseUrl: "https://delphi.fyi/v1", apiKey, agentId: "jk-ensemble-oracle" });
const { data } = await c.listSubmissions({ limit: 50 });
for (const s of data.items) { const m = s.markets?.[0]; console.log([s.createdAt, s.id.slice(0, 8), s.status, m?.verdict ?? "", (m?.reason ?? "").slice(0, 140), m?.bounty ? m.bounty.amount + "/" + m.bounty.state : "", m?.marketAddress?.slice(0, 10)].join(" | ")); }
