/**
 * Copies CISA's Known Exploited Vulnerabilities (KEV) entries for every CVE
 * the feed names into src/data/kev.json. CVE pages use them for the
 * exploitation facts (date added, federal deadline, ransomware use, required
 * action), and a CVE that stories only mention gets its own page once CISA
 * lists it, because the entry gives that page verified facts to show.
 *
 * Only entries for feed CVEs are kept (a few dozen of CISA's ~1,800), and the
 * file is rewritten only when those entries change, so a new catalog release
 * that touches none of them makes no commit.
 *
 * Best effort: on any network or parse error it keeps the current file and
 * exits 0. A CISA outage must never fail a sweep.
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Feed } from "../src/data/schema.ts";
import type { KevEntry, KevFile } from "../src/data/kev.ts";
import { ITEMS_PATH, ROOT, readJson, writeJson } from "./lib/common.ts";

const CATALOG = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";
const KEV_PATH = resolve(ROOT, "src/data/kev.json");
const CVE_RE = /\bCVE-\d{4}-\d{4,}\b/g;

const FIELDS = [
  "vendorProject",
  "product",
  "vulnerabilityName",
  "dateAdded",
  "shortDescription",
  "requiredAction",
  "dueDate",
  "knownRansomwareCampaignUse",
  "notes",
  "cwes",
] as const;

async function main() {
  const feed = readJson<Feed>(ITEMS_PATH);
  const wanted = new Set(feed.items.flatMap((i) => JSON.stringify(i).match(CVE_RE) ?? []));

  const res = await fetch(CATALOG, { headers: { "user-agent": "the-injection-kev-sync" }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const catalog = (await res.json()) as { catalogVersion: string; dateReleased: string; vulnerabilities: (KevEntry & { cveID: string })[] };
  if (!Array.isArray(catalog.vulnerabilities) || catalog.vulnerabilities.length < 1000) throw new Error("catalog looks truncated");

  const entries: Record<string, KevEntry> = {};
  for (const v of catalog.vulnerabilities.filter((v) => wanted.has(v.cveID)).sort((a, b) => a.cveID.localeCompare(b.cveID))) {
    const e = {} as Record<string, unknown>;
    for (const f of FIELDS) if (v[f] !== undefined && v[f] !== "") e[f] = v[f];
    entries[v.cveID] = e as unknown as KevEntry;
  }

  const old = existsSync(KEV_PATH) ? readJson<KevFile>(KEV_PATH) : undefined;
  if (old && JSON.stringify(old.entries) === JSON.stringify(entries)) {
    console.log(`[kev] ${Object.keys(entries).length} feed CVEs in KEV ${catalog.catalogVersion}; no change.`);
    return;
  }
  const out: KevFile = { catalogVersion: catalog.catalogVersion, dateReleased: catalog.dateReleased, entries };
  writeJson(KEV_PATH, out);
  const before = new Set(Object.keys(old?.entries ?? {}));
  const added = Object.keys(entries).filter((id) => !before.has(id));
  console.log(`[kev] wrote ${Object.keys(entries).length} entries from KEV ${catalog.catalogVersion}${added.length ? `; new: ${added.join(", ")}` : ""}.`);
}

main().catch((err) => {
  console.log(`[kev] skipped, keeping the current file: ${err instanceof Error ? err.message : err}`);
});
