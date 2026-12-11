// METAR station-hour temperature markets: multi-model + ensemble NWP for the exact station and hour,
// corrected by each model's recent error at that station against observed METARs.
import type { Market } from "../markets.js";
import type { Evidence, Miner } from "../types.js";

export interface WxQ { icao: string; validUtc: string; threshold: number; dir: "ge" | "le" }
export function parseQuestion(m: Market): WxQ | null {
  const q = m.question + " " + m.resolutionCriteria;
  const icao = q.match(/\(([KRCEPLY][A-Z]{3})\)/)?.[1] ?? q.match(/\b(K[A-Z]{3}|RJ[A-Z]{2}|E[A-Z]{3})\b METAR/)?.[1];
  const hour = m.question.match(/(\d{2}):00 UTC/)?.[1];
  const date = m.question.match(/on (\w{3}) (\d{1,2}), (\d{4})/);
  const thr = m.question.match(/(-?\d+(?:\.\d+)?)°C or (higher|lower)/);
  if (!icao || !hour || !date || !thr) return null;
  const mon = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" }[date[1]];
  if (!mon) return null;
  return { icao, validUtc: date[3] + "-" + mon + "-" + date[2].padStart(2, "0") + "T" + hour + ":00", threshold: Number(thr[1]), dir: thr[2] === "higher" ? "ge" : "le" };
}

const DET = ["ecmwf_ifs025", "gfs_seamless", "icon_seamless", "jma_seamless", "gem_seamless", "meteofrance_seamless", "ukmo_seamless"];
const ENS = ["ecmwf_ifs025", "gfs025", "icon_seamless", "gem_global"];
// METAR temperatures are whole degrees C (rounded), so ">= T" is met when the true value is >= T - 0.5.
const meets = (t: number, q: WxQ) => (q.dir === "ge" ? t >= q.threshold - 0.5 : t <= q.threshold + 0.5);

async function j(url: string) { const r = await fetch(url); if (!r.ok) throw new Error(url + " " + r.status); return r.json() as Promise<any>; }

export async function station(icao: string) {
  const s = await j("https://aviationweather.gov/api/data/stationinfo?ids=" + icao + "&format=json");
  const x = Array.isArray(s) ? s[0] : s;
  return { lat: Number(x.lat), lon: Number(x.lon), elev: Number(x.elev), name: String(x.site ?? icao) };
}

/** Each model's mean error (forecast - observed) over the last 48 hourly METARs. */
export async function stationBias(icao: string, lat: number, lon: number) {
  const obs: any[] = await j("https://aviationweather.gov/api/data/metar?ids=" + icao + "&format=json&hours=48");
  const byHour = new Map<string, number>();
  for (const o of obs) {
    if (o.temp == null) continue;
    const t = new Date(o.obsTime * 1000); const mm = t.getUTCMinutes();
    if (mm > 15 && mm < 45) continue; // keep reports near the top of the hour
    if (mm >= 45) t.setUTCHours(t.getUTCHours() + 1);
    t.setUTCMinutes(0, 0, 0);
    byHour.set(t.toISOString().slice(0, 13) + ":00", Number(o.temp));
  }
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon + "&hourly=temperature_2m&models=" + DET.join(",") + "&past_days=2&forecast_days=1&timezone=UTC";
  const f = await j(url);
  const bias: Record<string, { n: number; mean: number }> = {};
  for (const mdl of DET) {
    const arr: (number | null)[] = f.hourly["temperature_2m_" + mdl] ?? [];
    let s = 0, n = 0;
    f.hourly.time.forEach((t: string, i: number) => { const o = byHour.get(t); const v = arr[i]; if (o != null && v != null) { s += v - o; n++; } });
    if (n >= 12) bias[mdl] = { n, mean: s / n };
  }
  return { bias, nObs: byHour.size, url, metarUrl: "https://aviationweather.gov/api/data/metar?ids=" + icao + "&format=raw&hours=48" };
}

export async function forecast(q: WxQ, lat: number, lon: number) {
  const day = q.validUtc.slice(0, 10);
  const detUrl = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon + "&hourly=temperature_2m&models=" + DET.join(",") + "&start_hour=" + q.validUtc + "&end_hour=" + q.validUtc + "&timezone=UTC";
  const det = await j(detUrl);
  const detVals: Record<string, number> = {};
  for (const mdl of DET) { const v = det.hourly["temperature_2m_" + mdl]?.[0]; if (v != null) detVals[mdl] = v; }
  const ensUrl = "https://ensemble-api.open-meteo.com/v1/ensemble?latitude=" + lat + "&longitude=" + lon + "&hourly=temperature_2m&models=" + ENS.join(",") + "&start_date=" + day + "&end_date=" + day + "&timezone=UTC";
  const ens = await j(ensUrl);
  const idx = (ens.hourly.time as string[]).indexOf(q.validUtc);
  const members: { model: string; v: number }[] = [];
  for (const [k, arr] of Object.entries<any>(ens.hourly)) {
    if (!k.startsWith("temperature_2m")) continue;
    const v = arr[idx]; if (v == null) continue;
    const model = ENS.find((e) => k.includes(e)) ?? k;
    members.push({ model, v });
  }
  return { detVals, detUrl, members, ensUrl };
}

const r1 = (x: number) => Math.round(x * 10) / 10;

export const weatherMiner: Miner = {
  name: "metar-nwp",
  matches: (m) => !!parseQuestion(m),
  async mine(m) {
    const q = parseQuestion(m)!;
    const st = await station(q.icao);
    const [fc, bs] = await Promise.all([forecast(q, st.lat, st.lon), stationBias(q.icao, st.lat, st.lon)]);
    const det = Object.entries(fc.detVals);
    const corrected = det.map(([k, v]) => [k, v - (bs.bias[k]?.mean ?? 0)] as const);
    const pEns = fc.members.filter((x) => meets(x.v, q)).length / Math.max(1, fc.members.length);
    const pDet = det.filter(([, v]) => meets(v, q)).length / Math.max(1, det.length);
    const pCor = corrected.filter(([, v]) => meets(v, q)).length / Math.max(1, corrected.length);
    const pYes = 0.5 * pEns + 0.25 * pDet + 0.25 * pCor;
    const stance: "YES" | "NO" = pYes >= 0.5 ? "YES" : "NO";
    const nowIso = new Date().toISOString().slice(0, 16) + "Z";
    const cond = (q.dir === "ge" ? ">= " : "<= ") + q.threshold + "°C";
    const ensMean = fc.members.reduce((s, x) => s + x.v, 0) / Math.max(1, fc.members.length);
    const csv = ["source,model,value_c,meets_" + (q.dir === "ge" ? "ge" : "le") + "_" + q.threshold,
      ...det.map(([k, v]) => "deterministic," + k + "," + v + "," + meets(v, q)),
      ...corrected.map(([k, v]) => "bias_corrected," + k + "," + r1(v) + "," + meets(v, q)),
      ...fc.members.map((x, i) => "ensemble_member_" + i + "," + x.model + "," + x.v + "," + meets(x.v, q))].join("\n");
    const ev1: Evidence = {
      market: m.address, miner: "metar-nwp", stance, confidence: stance === "YES" ? pYes : 1 - pYes,
      factKey: "nwp-" + q.icao + "-" + q.validUtc + "-" + nowIso.slice(0, 13),
      note: "As of " + nowIso + " (latest model runs, fetched from Open-Meteo for " + q.icao + " " + st.name + ", " + st.lat + "," + st.lon + "): forecast 2 m temperature for the " + q.validUtc + " UTC METAR hour. " +
        "Deterministic models: " + det.map(([k, v]) => k + " " + v + "°C").join(", ") + " -> " + Math.round(pDet * 100) + "% meet " + cond + " (METAR rounds to whole °C, so the cut is " + (q.dir === "ge" ? q.threshold - 0.5 : q.threshold + 0.5) + "°C). " +
        "Ensembles (" + ENS.join(", ") + "): " + fc.members.length + " members, mean " + r1(ensMean) + "°C, " + Math.round(pEns * 100) + "% of members meet " + cond + ". " +
        "After removing each model's mean error vs the last " + bs.nObs + " observed " + q.icao + " METARs (48 h), " + Math.round(pCor * 100) + "% of models meet it. Combined estimate P(YES) ~ " + Math.round(pYes * 100) + "%. Per-member values in the attached CSV.",
      links: [fc.ensUrl],
      files: [{ name: q.icao + "-" + q.validUtc.replace(/:/g, "") + "-nwp.csv", type: "text/csv", body: csv }],
    };
    const biasTxt = Object.entries(bs.bias).map(([k, b]) => k + " " + (b.mean >= 0 ? "+" : "") + r1(b.mean) + "°C (n=" + b.n + ")").join(", ");
    const ev2: Evidence = {
      market: m.address, miner: "metar-nwp", stance: pCor >= 0.5 ? "YES" : "NO", confidence: pCor >= 0.5 ? pCor : 1 - pCor,
      factKey: "bias-" + q.icao + "-" + nowIso.slice(0, 10),
      note: "As of " + nowIso + ": station-specific model error at " + q.icao + ". Comparing each model's hourly 2 m temperature with the " + bs.nObs + " observed top-of-hour METARs over the past 48 h (raw METARs linked): mean error (forecast minus observed) " + biasTxt + ". " +
        "Applying those corrections to the " + q.validUtc + " UTC forecasts gives " + corrected.map(([k, v]) => k + " " + r1(v) + "°C").join(", ") + ", i.e. " + Math.round(pCor * 100) + "% of corrected models meet " + cond + " (whole-degree METAR rounding applied).",
      links: [bs.metarUrl],
    };
    return [ev1, ev2];
  },
};
