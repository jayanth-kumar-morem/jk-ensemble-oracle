// GitHub release markets (e.g. huggingface/transformers >= vX.Y.0 by a deadline):
// release-branch status, version on main, and the project's own minor-release cadence.
import type { Market } from "../markets.js";
import type { Evidence, Miner } from "../types.js";

const TOKEN = process.env.GITHUB_TOKEN;
const GH = (p: string) => fetch("https://api.github.com/" + p, { headers: { "User-Agent": "jk-ensemble-oracle", Accept: "application/vnd.github+json", ...(TOKEN ? { Authorization: "Bearer " + TOKEN } : {}) } })
  .then(async (r) => { if (!r.ok) throw new Error(p + " " + r.status); return r.json() as Promise<any>; });

export function parseRelease(m: Market) {
  const x = m.question.match(/Will ([\w.-]+)\/([\w.-]+) publish a GitHub release.*?tagged v(\d+)\.(\d+)\.(\d+) or later by (.+?\d{4})(?: (\d{2}:\d{2}) UTC)?\?/);
  if (!x) return null;
  const end = m.resolutionCriteria.match(/at or before (\d{4}-\d{2}-\d{2}T[\d:.]+Z)/)?.[1] ?? m.closesAt;
  return { owner: x[1], repo: x[2], major: +x[3], minor: +x[4], patch: +x[5], deadline: end };
}

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const releaseMiner: Miner = {
  name: "gh-release",
  matches: (m) => !!parseRelease(m),
  async mine(m) {
    const q = parseRelease(m)!;
    const full = q.owner + "/" + q.repo;
    const rel: any[] = (await GH("repos/" + full + "/releases?per_page=30")).filter((r: any) => !r.prerelease && !r.draft);
    const minors = rel.filter((r) => /^v\d+\.\d+(\.0)?$/.test(r.tag_name)).map((r) => ({ tag: r.tag_name, at: r.published_at as string }))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-8);
    const gaps = minors.slice(1).map((r, i) => (Date.parse(r.at) - Date.parse(minors[i].at)) / 864e5);
    const last = minors[minors.length - 1];
    const needGap = (Date.parse(q.deadline) - Date.parse(last.at)) / 864e5;
    const within = gaps.filter((g) => g <= needGap).length;
    const exists = (b: string) => GH("repos/" + full + "/branches/" + b).then(() => true, () => false);
    const want = "v" + q.major + "." + q.minor + "-release";
    const hasBranch = (await exists(want)) || (await exists("v" + q.major + "." + q.minor + ".0-release"));
    const relBranches: string[] = [];
    for (const r of minors.slice(-6)) { const v = r.tag.replace(/^v/, "").split(".").slice(0, 2).join("."); for (const b of ["v" + v + "-release", "v" + v + ".0-release"]) if (await exists(b)) { relBranches.push(b); break; } }
    const initPy = await fetch("https://raw.githubusercontent.com/" + full + "/main/src/" + q.repo + "/__init__.py").then((r) => r.ok ? r.text() : "");
    const ver = initPy.match(/__version__ = "([^"]+)"/)?.[1];
    const nowIso = new Date().toISOString().slice(0, 16) + "Z";
    const hoursLeft = Math.round((Date.parse(q.deadline) - Date.now()) / 36e5 * 10) / 10;
    const dl = new Date(q.deadline);
    const out: Evidence[] = [];
    // Fact 1: release-branch status. Every recent minor was cut on a vX.Y-release branch before tagging.
    const recentCut = relBranches;
    out.push({ market: m.address, miner: "gh-release", stance: hasBranch ? "YES" : "NO", confidence: hasBranch ? 0.65 : 0.7,
      factKey: "branch-" + want + "-" + hasBranch,
      note: "As of " + nowIso + " (" + hoursLeft + " h before the " + q.deadline + " deadline): " + full + " has " + (hasBranch ? "a" : "NO") + " " + want + " branch. " + recentCut.length + " of its last " + Math.min(6, minors.length) + " minor releases (" + minors.slice(-6).map((r) => r.tag).join(", ") + ") were each published from a matching vX.Y-release branch (existing release branches: " + relBranches.slice(-8).join(", ") + "). " +
        (ver ? "The version string on main (src/" + q.repo + "/__init__.py) is still \"" + ver + "\". " : "") + "Latest stable minor release: " + last.tag + " published " + last.at + ".",
      links: ["https://github.com/" + full + "/branches/all?query=-release", "https://raw.githubusercontent.com/" + full + "/main/src/" + q.repo + "/__init__.py"] });
    // Fact 2: cadence and weekday.
    const cad = minors.map((r) => r.tag + " " + r.at.slice(0, 10) + " (" + DOW[new Date(r.at).getUTCDay()] + ")").join(", ");
    const cadStance: "YES" | "NO" = within / Math.max(1, gaps.length) >= 0.5 ? "YES" : "NO";
    out.push({ market: m.address, miner: "gh-release", stance: cadStance, confidence: 0.55,
      factKey: "cadence-" + last.tag,
      note: "As of " + nowIso + ": " + full + " minor-release history from the GitHub releases API: " + cad + ". Gaps between consecutive minors: " + gaps.map((g) => g.toFixed(1)).join(", ") + " days. A qualifying v" + q.major + "." + q.minor + ".0 by the deadline needs a gap of at most " + needGap.toFixed(1) + " days after " + last.tag + "; " + within + " of the last " + gaps.length + " gaps were that short. The deadline falls on a " + DOW[dl.getUTCDay()] + " at " + q.deadline.slice(11, 16) + " UTC.",
      links: ["https://api.github.com/repos/" + full + "/releases?per_page=30"] });
    return out;
  },
};
