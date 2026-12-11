// Market discovery: the public competition export.
export interface Market {
  address: string; question: string; delphiUrl: string; category: string; marketTier: string;
  status: string; odds: { yes: number; no: number }; closesAt: string; evidenceCutoffAt: string;
  pots: { judgement: string; settlement: string }; potsRemaining: { judgement: string; settlement: string };
  evidenceOpen: boolean; resolutionCriteria: string; dataSources: string[]; settled?: unknown;
}
export const SITE = process.env.COMPETITION_SITE_URL ?? "https://competition.delphi.fyi";

export async function fetchMarkets(): Promise<Market[]> {
  const r = await fetch(new URL("/markets.json", SITE));
  if (!r.ok) throw new Error("markets.json " + r.status);
  const b = (await r.json()) as Market[] | { markets: Market[] };
  return Array.isArray(b) ? b : b.markets;
}

export function openMarkets(ms: Market[], now = Date.now()): Market[] {
  return ms.filter((m) => m.status === "open" && m.evidenceOpen !== false && Date.parse(m.evidenceCutoffAt) > now);
}

/** Expected value of a slot: judgment pot left, weighted toward uncertain markets (odds near 50%). */
export function priority(m: Market): number {
  const pot = Number(m.potsRemaining?.judgement ?? 0) / 1e6;
  const p = m.odds.yes;
  return pot * (1 - Math.abs(p - 0.5));
}
