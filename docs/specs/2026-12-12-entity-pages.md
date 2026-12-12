# Spec: static pages for CVEs, researchers and publishers

Status: implemented on `claude/cve-and-entity-pages`, waiting for review.
Stacked on PR #10 (`claude/blissful-albattani-mcldnx`).
Date: 2026-12-12.

## Why

Search on the site finds a CVE, but only after JavaScript runs, and only for
someone already on the site. People and answer engines search for a CVE ID, a
researcher's name or a vendor's name. Before this change none of those had a
page of its own:

- 188 stories carry a CVE. A search for `CVE-2026-144435` could only land on the
  story, whose title does not contain the ID.
- 923 researchers and teams are credited, and 227 organizations published the
  sources. The stats page counted them, but none had a page, so the names were
  plain text everywhere.
- The product pages listed CVEs as plain text, with no link to anything.

The editor's name was also empty, so `/about/` named no one responsible.

## Out of scope

- Pages for CVEs that a story only mentions in passing (177 IDs). Those have no
  verified facts of their own; a page would be a link and nothing else.
- Publisher or researcher pages for anyone with a single story (thin pages).
- A newsletter, Search Console and Bing verification: these need accounts and
  tokens from the owner.

## Requirements

- **R1 CVE pages.** `/cve/<CVE-ID>/` for every CVE that is the primary `cve` of
  a story. It has:
  - the ID as the only `<h1>` and at the start of the `<title>`;
  - an "In short" answer, then a Key facts table (CVSS, severity, affects,
    disclosed, publisher, KEV listing when a fetched source links CISA's
    listing, fixed version when the story states one, who found it);
  - what to do and who is affected, the sources, NVD and CVE.org lookups,
    other stories that mention the CVE, and other CVEs in the same products;
  - JSON-LD: `WebPage` about a `DefinedTerm` with the CVE ID, `FAQPage`,
    `BreadcrumbList`;
  - sitemap `lastmod` equal to the story's.
- **R2 CVE index.** `/cve/` lists every CVE page with CVSS, severity, affects,
  disclosed date and story, with a one-paragraph answer built from counts.
- **R3 Publisher pages.** `/publishers/<slug>/` for every organization that
  published the source of at least 2 stories, with counts, CVEs, every story,
  the researchers it credits, and products. `/publishers/` lists them.
- **R4 Researcher pages.** `/researchers/<slug>/` for every person or team
  credited on at least 2 stories, with `ProfilePage` JSON-LD (Person or
  Organization, `sameAs` their own profile when a credit links one).
  `/researchers/` lists them.
- **R5 Links both ways.** Story pages link the CVE, the publisher and each
  credited researcher to their page when it exists. Product pages link their
  CVEs. Stats links the top publishers and researchers. Every entity page
  links its stories.
- **R6 Discoverable.** The new indexes are in the "More" menu, the footer,
  `llms.txt` and the sitemap.
- **R7 Editor.** `SITE.editor` is Ariel Shadkhan. `/about/` names the editor,
  carries `AboutPage` JSON-LD with the editor, and discloses, counted from the
  feed, the stories that credit the editor as a researcher.
- **R8 Checked on every build.** `scripts/check-site.ts` fails the build if any
  of R1 to R6 breaks.

## Tasks

- [x] T1 `src/lib/entities.ts`: which CVE, publisher and researcher pages exist,
      slugs (with accents folded, so "Akıner Kısa" becomes `akiner-kisa`),
      path helpers that return nothing when no page exists, KEV detection.
- [x] T2 `src/components/CveTable.astro`, reused by the CVE index, product,
      publisher and researcher pages.
- [x] T3 `src/pages/cve/[id].astro` and `src/pages/cve/index.astro`.
- [x] T4 `src/components/EntityHub.astro`, `src/pages/publishers/*`,
      `src/pages/researchers/*`.
- [x] T5 Share cards for the three indexes (`src/lib/hub-cards.ts`); CVE pages
      reuse their story's card.
- [x] T6 Links from story pages (Key facts, byline, `mentions` JSON-LD), product
      pages and stats; menu, footer, `llms.txt`; sitemap `lastmod`.
- [x] T7 `SITE.editor`, `/about/` disclosure and `AboutPage` JSON-LD.
- [x] T8 New checks in `scripts/check-site.ts`.
- [x] T9 Build, run the new checks against PR #10's build, take screenshots.

## How to verify

```
pnpm build
```

It ends with `check-site ok`. To see that the checks do catch the gap, copy
`scripts/check-site.ts` into a checkout of PR #10's branch, build it with
`astro build`, and run the copy: it reports 194 failures (188 missing CVE
pages, the missing indexes, publisher and researcher pages, and `llms.txt`).
On this branch it reports none.

Screenshots are in `docs/specs/2026-12-12-entity-evidence/`.
