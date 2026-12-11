// Japan Meteorological Agency official forecast for Tokyo (used for RJTT Haneda markets).
import type { Market } from "../markets.js";
import type { Evidence, Miner } from "../types.js";
import { parseQuestion } from "./weather.js";

const URL_ = "https://www.jma.go.jp/bosai/forecast/data/forecast/130000.json";
export const jmaMiner: Miner = {
  name: "jma-tokyo",
  matches: (m: Market) => parseQuestion(m)?.icao === "RJTT",
  async mine(m) {
    const q = parseQuestion(m)!;
    const a = (await fetch(URL_).then((r) => r.json())) as any[];
    const day = q.validUtc.slice(0, 10); // 03Z = 12:00 JST same calendar day
    const wk = a[1]; const ts = wk.timeSeries[1]; const idx = (ts.timeDefines as string[]).findIndex((t) => t.startsWith(day));
    const tk = ts.areas.find((x: any) => x.area.code === "44132");
    if (idx < 0 || !tk || !tk.tempsMax[idx]) return [];
    const mx = Number(tk.tempsMax[idx]), lo = Number(tk.tempsMaxLower[idx]), hi = Number(tk.tempsMaxUpper[idx]);
    const pop = wk.timeSeries[0].areas[0].pops[idx];
    const weather = a[0].timeSeries[0].areas[0].weathers[(a[0].timeSeries[0].timeDefines as string[]).findIndex((t: string) => t.startsWith(day))] ?? "";
    const yes = q.dir === "ge" ? lo >= q.threshold - 1 && mx >= q.threshold + 1 : hi <= q.threshold + 1 && mx <= q.threshold - 1;
    const nowIso = new Date().toISOString().slice(0, 16) + "Z";
    return [{ market: m.address, miner: "jma-tokyo", stance: yes ? "YES" : "NO", confidence: 0.6,
      factKey: "jma-" + day + "-" + wk.reportDatetime,
      note: "As of " + nowIso + ": the Japan Meteorological Agency's official weekly forecast for Tokyo (JMA area code 44132, issued " + wk.reportDatetime + ") gives a daytime maximum of " + mx + "°C for " + day + " (JMA 80% range " + lo + "–" + hi + "°C), precipitation probability " + (pop || "n/a") + "%" + (weather ? ", short-range weather '" + weather + "' (くもり = cloudy)" : "") + ". " +
        "The market's METAR hour, 03:00 UTC, is 12:00 JST, normally within about 1°C of the afternoon maximum at Haneda on a cloudy day. The JMA Tokyo point is central Tokyo (Kitanomaru), about 15 km north of Haneda (RJTT); the coastal airport usually runs within 1–2°C of it in December.",
      links: [URL_] } satisfies Evidence];
  },
};
