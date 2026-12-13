/**
 * Entity pages derived from the feed at build time: one page per CVE
 * (/cve/<id>/), per publisher (/publishers/<slug>/) and per credited
 * researcher or team (/researchers/<slug>/). Story pages link to these only
 * when the page exists, so every rule about which pages exist lives here.
 */
import { allItems } from "@/data/feed";
import type { Item } from "@/data/schema";
import { kevEntry, kevUrl, type KevEntry } from "@/data/kev";

/** A publisher or researcher needs this many stories before it gets a page. */
export const MIN_ENTITY_STORIES = 2;

export const CVE_RE = /\bCVE-\d{4}-\d{4,}\b/g;

// Letters NFKD does not split into a base letter and an accent.
const FOLD: Record<string, string> = { "ı": "i", "ł": "l", "ø": "o", "đ": "d", "ß": "ss", "æ": "ae", "œ": "oe" };

/** URL slug for a name: lowercase ASCII, accents folded, hyphens between words. */
export const slugify = (name: string): string =>
  name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[ıłøđßæœ]/g, (c) => FOLD[c])
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const byDate = (a: Item, b: Item) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id.localeCompare(b.id));

const memo = <T>(fn: () => T): (() => T) => {
  let v: T | undefined;
  return () => (v ??= fn());
};

/** Every text field of a story an agent or reader would see, for finding CVE mentions. */
const storyText = (i: Item): string =>
  [
    i.title,
    i.summary,
    ...Object.values(i.explainer),
    ...(i.quickFacts ?? []).map((f) => `${f.label} ${f.value}`),
    ...(i.faq ?? []).map((f) => `${f.q} ${f.a}`),
    ...i.links.map((l) => `${l.label} ${l.url}`),
  ].join("\n");

// ---------------------------------------------------------------- CVEs

export interface CveHub {
  id: string;
  /** Stories whose primary CVE this is, newest first. Empty for a CVE that stories only mention. */
  items: Item[];
  /** Other stories that mention the CVE in their text, newest first. */
  mentions: Item[];
  /** CISA's KEV entry, when CISA lists the CVE as exploited. */
  kev?: KevEntry;
}

/** The story a CVE page is dated and sorted by: its own story, else the newest mention. */
export const leadItem = (h: CveHub): Item => h.items[0] ?? h.mentions[0];

/**
 * A CVE gets a page when at least one story names it as its primary `cve`,
 * or when stories mention it and CISA lists it as exploited: the KEV entry
 * gives that page verified facts. Other CVEs mentioned in passing get no
 * page; it would have nothing to show but a link.
 */
export const cveHubs = memo((): CveHub[] => {
  const items = allItems();
  const m = new Map<string, CveHub>();
  const hub = (id: string) => {
    if (!m.has(id)) m.set(id, { id, items: [], mentions: [], kev: kevEntry(id) });
    return m.get(id)!;
  };
  for (const it of items) if (it.cve) hub(it.cve).items.push(it);
  for (const it of items) {
    for (const id of new Set(storyText(it).match(CVE_RE) ?? [])) {
      if (!m.has(id) && !kevEntry(id)) continue;
      const h = hub(id);
      if (!h.items.includes(it)) h.mentions.push(it);
    }
  }
  for (const h of m.values()) {
    h.items.sort(byDate);
    h.mentions.sort(byDate);
  }
  return [...m.values()].sort((a, b) => byDate(leadItem(a), leadItem(b)) || a.id.localeCompare(b.id));
});

const cveIds = memo(() => new Set(cveHubs().map((h) => h.id)));
/** Path of a CVE's page, or undefined when it has none. */
export const cvePath = (id: string | undefined): string | undefined => (id && cveIds().has(id) ? `/cve/${id}/` : undefined);

// ---------------------------------------------------------------- publishers

export interface EntityHub {
  slug: string;
  name: string;
  items: Item[];
}

/** Publishers: the `org` that put out the primary source of each story. */
export const publisherHubs = memo((): EntityHub[] => group(allItems().map((i) => [i, [i.org]])));

// ---------------------------------------------------------------- researchers

export interface ResearcherHub extends EntityHub {
  /** The researcher's own profile or homepage, from the first credit that has one. */
  url?: string;
  /** Teams and affiliations they were credited with, most frequent first. */
  orgs: string[];
  isOrg: boolean;
}

const TEAM_WORD = /\b(team|lab|labs|research|security|inc|group|institute|university|project|maintainers|intelligence|center|centre|agency|operations|initiative)\b/i;

/** True when a credit names a team or company rather than a person. */
export const isTeam = (name: string): boolean => TEAM_WORD.test(name) || publisherNames().has(name);
const publisherNames = memo(() => new Set(allItems().map((i) => i.org)));

export const researcherHubs = memo((): ResearcherHub[] => {
  const items = allItems();
  return group(items.map((i) => [i, i.credits.map((c) => c.name)])).map((h) => {
    const credits = h.items.flatMap((i) => i.credits.filter((c) => slugify(c.name) === h.slug));
    const orgCount = new Map<string, number>();
    for (const c of credits) if (c.org && c.org !== h.name) orgCount.set(c.org, (orgCount.get(c.org) ?? 0) + 1);
    return {
      ...h,
      url: credits.find((c) => c.url)?.url,
      orgs: [...orgCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([o]) => o),
      isOrg: isTeam(h.name),
    };
  });
});

/**
 * Groups stories by name. Names that slug the same ("OpenAI" and "openai")
 * are one entity, shown under the spelling used most often.
 */
function group(pairs: [Item, string[]][]): EntityHub[] {
  const m = new Map<string, { names: Map<string, number>; items: Item[] }>();
  for (const [it, names] of pairs) {
    for (const name of new Set(names.map((n) => n.trim()).filter(Boolean))) {
      const slug = slugify(name);
      if (!slug) continue;
      if (!m.has(slug)) m.set(slug, { names: new Map(), items: [] });
      const g = m.get(slug)!;
      g.names.set(name, (g.names.get(name) ?? 0) + 1);
      if (!g.items.includes(it)) g.items.push(it);
    }
  }
  return [...m.entries()]
    .filter(([, g]) => g.items.length >= MIN_ENTITY_STORIES)
    .map(([slug, g]) => ({
      slug,
      name: [...g.names.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
      items: g.items.sort(byDate),
    }))
    .sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
}

const publisherSlugs = memo(() => new Set(publisherHubs().map((h) => h.slug)));
const researcherSlugs = memo(() => new Set(researcherHubs().map((h) => h.slug)));
/** Path of a publisher's page, or undefined when it has none. */
export const publisherPath = (name: string): string | undefined => (publisherSlugs().has(slugify(name)) ? `/publishers/${slugify(name)}/` : undefined);
/** Path of a researcher's page, or undefined when they have none. */
export const researcherPath = (name: string): string | undefined => (researcherSlugs().has(slugify(name)) ? `/researchers/${slugify(name)}/` : undefined);

/** Newest publish time among a set of stories, for dateModified and sitemap lastmod. */
export const newestPublish = (items: Item[]): string => items.map((i) => i.publishDate).sort().pop()!;

/**
 * Where to see a CVE listed in CISA's Known Exploited Vulnerabilities
 * catalog: the catalog entry when the KEV snapshot has it, else a CISA link
 * from the story's own sources (the CVE's catalog entry, then CISA's "adds to
 * catalog" alert, then the catalog itself).
 */
export const kevLink = (h: Pick<CveHub, "id" | "items" | "kev">): { label: string; url: string } | undefined => {
  if (h.kev) return { label: "CISA KEV catalog", url: kevUrl(h.id) };
  const links = h.items.flatMap((i) => i.links).filter((l) => /cisa\.gov\/.*known-exploited-vulnerabilities/i.test(l.url));
  return links.find((l) => /field_cve=/i.test(l.url)) ?? links.find((l) => /\/alerts\//i.test(l.url)) ?? links[0];
};

/** CVE pages for the KEV-listed CVEs a story mentions but is not about. */
export const exploitedMentions = (item: Item): CveHub[] =>
  cveHubs().filter((h) => h.kev && h.id !== item.cve && h.mentions.includes(item));

/**
 * Vendor and product without repeats: "Linux Kernel", "Palo Alto Networks
 * PAN-OS", but "Langflow" (Langflow / Langflow), "PHP" (PHP Group / PHP) and
 * "MONAI Label" (Project MONAI / MONAI Label).
 */
export const kevProduct = (e: KevEntry): string => {
  if (/^multiple products$/i.test(e.product)) return `multiple ${e.vendorProject} products`;
  const first = e.product.split(/\s+/)[0].toLowerCase();
  const repeats = e.vendorProject.split(/\s+/).some((w) => w.length >= 3 && w.toLowerCase() === first);
  return repeats || e.product.toLowerCase().startsWith(e.vendorProject.toLowerCase()) ? e.product : `${e.vendorProject} ${e.product}`;
};
