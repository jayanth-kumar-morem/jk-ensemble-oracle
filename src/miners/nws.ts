// Official National Weather Service hourly point forecast for US METAR stations (KORD, KDEN, ...).
import type { Market } from "../markets.js";
import type { Evidence, Miner } from "../types.js";
import { parseQuestion, station } from "./weather.js";

const UA = { "User-Agent": "jk-ensemble-oracle (github.com/jayanth-kumar-morem)", Accept: "application/geo+json" };
async function j(u: string) { const r = await fetch(u, { headers: UA }); if (!r.ok) throw new Error(u + " " + r.status); return r.json() as Promise<any>; }

export const nwsMiner: Miner = {
  name: "nws-hourly",
  matches: (m: Market) => { const q = parseQuestion(m); return !!q && q.icao.startsWith("K"); },
  async mine(m) {
    const q = parseQuestion(m)!;
    const st = await station(q.icao);
    const pt = await j("https://api.weather.gov/points/" + st.lat.toFixed(4) + "," + st.lon.toFixed(4));
    const hourlyUrl: string = pt.properties.forecastHourly;
    const fc = await j(hourlyUrl);
    const target = Date.parse(q.validUtc + ":00Z");
    const per = (fc.properties.periods as any[]).find((p) => Date.parse(p.startTime) <= target && Date.parse(p.endTime) > target);
    if (!per) return [];
    const tC = per.temperatureUnit === "F" ? (per.temperature - 32) * 5 / 9 : per.temperature;
    const cut = q.dir === "ge" ? q.threshold - 0.5 : q.threshold + 0.5;
    const meets = q.dir === "ge" ? tC >= cut : tC <= cut;
    const margin = Math.abs(tC - cut);
    const nowIso = new Date().toISOString().slice(0, 16) + "Z";
    const note = "As of " + nowIso + ": the official US National Weather Service hourly point forecast for the grid cell containing " + q.icao + " (" + st.name + ", " + st.lat + "," + st.lon + "; NWS office " + pt.properties.gridId + " grid " + pt.properties.gridX + "," + pt.properties.gridY + "), issued " + fc.properties.updateTime + ", gives " + per.temperature + "°" + per.temperatureUnit + " (" + (Math.round(tC * 10) / 10) + "°C), '" + per.shortForecast + "', wind " + per.windSpeed + " " + per.windDirection + ", for the hour starting " + per.startTime + " — the hour of the " + q.validUtc + " UTC METAR. " +
      "METAR reports whole °C, so the market's " + (q.dir === "ge" ? ">= " : "<= ") + q.threshold + "°C condition is met at " + (q.dir === "ge" ? ">= " : "<= ") + cut + "°C; the NWS value is " + (meets ? "inside" : "outside") + " that range by " + (Math.round(margin * 10) / 10) + "°C.";
    return [{ market: m.address, miner: "nws-hourly", stance: meets ? "YES" : "NO", confidence: Math.min(0.9, 0.55 + margin * 0.12),
      factKey: "nws-" + q.icao + "-" + q.validUtc + "-" + String(fc.properties.updateTime).slice(0, 13), note, links: [hourlyUrl] } satisfies Evidence];
  },
};
