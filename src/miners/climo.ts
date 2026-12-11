// Recent-observation base rate: how often the same station met the threshold at the same UTC hour over the last 14 days (IEM ASOS archive).
import type { Market } from "../markets.js";
import type { Evidence, Miner } from "../types.js";
import { parseQuestion } from "./weather.js";

export const climoMiner: Miner = {
  name: "metar-climo",
  matches: (m: Market) => !!parseQuestion(m),
  async mine(m) {
    const q = parseQuestion(m)!;
    const end = new Date(); const start = new Date(Date.now() - 15 * 864e5);
    const id = q.icao.startsWith("K") ? q.icao.slice(1) : q.icao;
    const f = (d: Date, p: string) => p + "1=" + d.getUTCFullYear() + "&month" + p.slice(-1) + "=" + (d.getUTCMonth() + 1) + "&day" + p.slice(-1) + "=" + d.getUTCDate();
    const url = "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=" + id + "&data=tmpc&year1=" + start.getUTCFullYear() + "&month1=" + (start.getUTCMonth() + 1) + "&day1=" + start.getUTCDate() +
      "&year2=" + end.getUTCFullYear() + "&month2=" + (end.getUTCMonth() + 1) + "&day2=" + end.getUTCDate() + "&tz=Etc/UTC&format=onlycomma&latlon=no&missing=M&trace=T&direct=no&report_type=3";
    void f;
    const txt = await fetch(url, { headers: { "User-Agent": "jk-ensemble-oracle" } }).then((r) => r.text());
    const hh = q.validUtc.slice(11, 13);
    const rows = txt.trim().split("\n").slice(1).map((l) => l.split(",")).filter((c) => c[2] && c[2] !== "M");
    const byDay = new Map<string, number>();
    for (const [, valid, t] of rows) { // valid like 2026-12-01 03:00
      const [d, hm] = valid.split(" "); const [h, mi] = hm.split(":").map(Number);
      if (String(h).padStart(2, "0") === hh && mi <= 10) byDay.set(d, Number(t));
      else if ((h + 1) % 24 === Number(hh) && mi >= 50) { if (!byDay.has(d)) byDay.set(d, Number(t)); }
    }
    const vals = [...byDay.entries()].sort();
    if (vals.length < 7) return [];
    const met = vals.filter(([, t]) => (q.dir === "ge" ? Math.round(t) >= q.threshold : Math.round(t) <= q.threshold));
    const rate = met.length / vals.length;
    const nowIso = new Date().toISOString().slice(0, 16) + "Z";
    const csv = "date_utc,hour_utc,temp_c,met\n" + vals.map(([d, t]) => d + "," + hh + ":00," + t + "," + (met.some(([x]) => x === d))).join("\n");
    return [{ market: m.address, miner: "metar-climo", stance: rate >= 0.5 ? "YES" : "NO", confidence: 0.5 + Math.abs(rate - 0.5) * 0.5,
      factKey: "climo14-" + q.icao + "-" + hh + "-" + nowIso.slice(0, 10),
      note: "As of " + nowIso + ": observed " + q.icao + " temperatures at the " + hh + ":00 UTC report over the last " + vals.length + " days (IEM ASOS/METAR archive, linked): " + vals.map(([d, t]) => d.slice(5) + " " + t + "°C").join(", ") +
        ". The market condition (" + (q.dir === "ge" ? ">= " : "<= ") + q.threshold + "°C as a whole-degree METAR value) was met on " + met.length + " of " + vals.length + " days (" + Math.round(rate * 100) + "%).",
      links: [url], files: [{ name: q.icao + "-" + hh + "Z-last14d.csv", type: "text/csv", body: csv }] } satisfies Evidence];
  },
};
