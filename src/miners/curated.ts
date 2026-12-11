// Hand-verified facts from public reports, used where no machine-readable feed is fetchable
// (e.g. the IBU results API rejects anonymous requests). Each entry quotes its public sources.
import type { Market } from "../markets.js";
import type { Evidence, Miner } from "../types.js";

interface Fact { match: RegExp; stance: "YES" | "NO"; confidence: number; key: string; note: string; links: string[] }
const FACTS: Fact[] = [
  {
    match: /French athlete finish top 3 in the men's 12\.5 km pursuit at Le Grand-Bornand/,
    stance: "NO", confidence: 0.62, key: "lgb-sprint-2026-12-11",
    note: "As of 2026-12-11 (after the men's 10 km sprint at Le Grand-Bornand, which sets the start order and time gaps for the 12 Dec pursuit): " +
      "Sebastian Samuelsson (SWE) won with clean shooting, World Cup leader Campbell Wright (USA) was 2nd only 0.8 s behind, also clean, and Martin Ponsiluoma (SWE) was 3rd (SVT). " +
      "No French athlete finished on the sprint podium (L'Internaute: 'Perrot et les Français se loupent sur le sprint'). The best Frenchman, Eric Perrot, missed one shot and finished around 6th, 'assez loin' (well behind) of Samuelsson; " +
      "Fabien Claude was just outside the top 10 with one miss; Emilien Claude and Gaëtan Paturel qualified more than a minute back; Oscar Lombardot was 16th; Quentin Fillon Maillet missed 4 shots and finished almost two minutes behind. " +
      "So every French starter begins the pursuit behind at least five athletes, including two clean-shooting leaders, with Perrot the only realistic podium candidate.",
    links: ["https://www.linternaute.com/sport/autre/11318649-en-direct-biathlon-le-grand-bornand-2026-suivez-le-sprint-hommes-programme-et-resultats/", "https://www.svt.se/sport/skidskytte/sebastian-samuelsson-vinner-sprinten-i-le-grand-bornand"],
  },
];

export const curatedMiner: Miner = {
  name: "curated-public",
  matches: (m: Market) => FACTS.some((f) => f.match.test(m.question)),
  async mine(m) {
    return FACTS.filter((f) => f.match.test(m.question)).map((f) => ({ market: m.address, miner: "curated-public", stance: f.stance, confidence: f.confidence, factKey: f.key, note: f.note, links: f.links } satisfies Evidence));
  },
};
