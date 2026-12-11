import type { Market } from "./markets.js";
/** One piece of evidence a miner proposes. Every number in note must come from the fetched source. */
export interface Evidence {
  market: string;            // market address
  miner: string;             // which miner produced it
  stance: "YES" | "NO";      // which outcome the fact points to (we never argue both sides of a market)
  factKey: string;           // stable key for the underlying fact (dedup across runs)
  note: string;              // <= 8000 chars, starts with "As of <UTC timestamp>:"
  links: string[];           // fetchable by a basic GET
  files?: { name: string; type: string; body: string }[];
  confidence: number;        // miner's own P(stance outcome) from this fact, 0..1
}
export interface Miner {
  name: string;
  matches(m: Market): boolean;
  mine(m: Market): Promise<Evidence[]>;
}
