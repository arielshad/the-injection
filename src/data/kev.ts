/**
 * CISA Known Exploited Vulnerabilities entries for CVEs the feed names,
 * copied from CISA's catalog by scripts/kev-sync.ts. Field names match
 * CISA's JSON feed.
 */
import data from "./kev.json";

export interface KevEntry {
  vendorProject: string;
  product: string;
  vulnerabilityName: string;
  /** YYYY-MM-DD */
  dateAdded: string;
  shortDescription: string;
  requiredAction: string;
  /** YYYY-MM-DD: the remediation deadline for US federal civilian agencies. */
  dueDate: string;
  /** "Known" or "Unknown". */
  knownRansomwareCampaignUse: string;
  /** Source URLs, separated by " ; ". */
  notes?: string;
  cwes?: string[];
}

export interface KevFile {
  catalogVersion: string;
  dateReleased: string;
  entries: Record<string, KevEntry>;
}

export const KEV = data as KevFile;
export const KEV_CATALOG = "https://www.cisa.gov/known-exploited-vulnerabilities-catalog";

export const kevEntry = (id: string | undefined): KevEntry | undefined => (id ? KEV.entries[id] : undefined);
/** CISA's catalog filtered to one CVE. */
export const kevUrl = (id: string) => `${KEV_CATALOG}?field_cve=${id}`;
/** The URLs in an entry's notes, minus CISA's own catalog link. */
export const kevSources = (e: KevEntry): string[] => [
  ...new Set((e.notes ?? "").match(/https?:\/\/[^\s;]+/g)?.filter((s) => !s.startsWith(KEV_CATALOG)) ?? []),
];
