# Spec: answer-first story pages, lighter feeds, honest metadata

Status: implemented on `claude/blissful-albattani-mcldnx`, waiting for review.
Date: 2026-12-12.

## Why

A teardown of ai-tldr.dev (read in a real browser on 2026-12-12) and a check of
Google's own documentation pointed to a short list of things The Injection gets
wrong or does worse. These are cheap to fix and affect every page.

1. **Story pages bury the answer.** On a story page, the facts box ("Case file")
   is the last thing in the HTML, after the sources. ai-tldr puts a 40-word
   "In short" answer and a facts table right under the H1, on every story,
   model and tool page.
2. **Section headings are not questions, and they read "01What happened".**
   The step number sits inside the `<h2>` with no space, so the heading text
   that crawlers and screen readers get is "01What happened".
3. **The homepage is 1.48 MB of HTML.** It renders all 531 stories with two
   images and an SVG meter each (708 `<img>`, 1,081 `<svg>`). The vulnerability
   category page is 651 KB. ai-tldr's homepage is 211 KB. LLM fetchers stop
   reading long before 1.5 MB.
4. **`NewsArticle.author` is the researchers, not the writer.** Google asks for
   the author to be whoever wrote the article
   ([Article structured data](https://developers.google.com/search/docs/appearance/structured-data/article)).
   The Injection writes the explainer; the researchers did the research.
   Example today: author `Person "Mubelotix"` on a GitLab story.
5. **`datePublished` is the disclosure date at a fake noon.** It should be
   when The Injection published the page. There is also no visible "updated"
   date, even though 44 stories were updated by later sweeps.
6. **No published editorial, automation or corrections policy**, and the
   Organization markup does not point at one.
7. **No news sitemap.** Google's rules: only articles from the last 2 days,
   at most 1,000 URLs
   ([News sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/news-sitemap)).

Corrected from the earlier research: the Organization logo is an SVG, and Google
**does** accept SVG for Organization logos (supported since 2020, minimum
112x112, per
[Organization structured data](https://developers.google.com/search/docs/appearance/structured-data/organization)).
That is not a bug and is not changed here.

## Out of scope (separate PRs)

- `/cve/<id>/` pages, researcher and org pages, "Is X safe?" product blocks.
- Newsletter, social accounts, Google Search Console and Bing verification.
- Sweep source coverage (the PostHog breach of 2026-12-11 is missing from the
  feed; that is a prompt and sources change, not a site change).
- Stats page: it already has question headings, one-sentence findings,
  copyable citations and Dataset JSON-LD.
- Translations, ads, comparison pages.

## Requirements

### R1. Story page: answer first

On `/items/<id>/`, in HTML source order:

1. Breadcrumb, badges, H1, tagline, byline (unchanged).
2. `<section id="in-short">` with an "In short" label, the item `summary`, the
   first three source chips, and a stamp:
   `Published <date> · Updated <date> (only if updated) · N sources, all fetched`.
3. `<section id="key-facts">` with an H2 "Key facts" and a two-column
   `<table>` (row headers in `<th scope="row">`): severity, disclosed, published
   by, CVE, CVSS, affects, then the item's own `quickFacts`. It ends with the
   "Read the original" button.
4. Cover or video.
5. The explainer sections, with question headings:
   "What happened?", "How does it work?", "Who is affected?", "What should you do?".
   The step number is outside the `<h2>` and `aria-hidden`.
6. Benchmarks, FAQ, Sources (the "N links, all fetched" note moves out of the
   `<h2>`), Related.

The sidebar keeps the table of contents, share, product links, tags and the week
link. The "Case file" box is removed from the sidebar, because its contents are
now in Key facts.

### R2. Real dates

- `datePublished` and `article:published_time` = `publishDate` (when The
  Injection published the story).
- `dateModified` and `article:modified_time` = the newest sweep that listed the
  story under `updated`, or `publishDate` if none did.
- The disclosure date stays visible in the byline and in Key facts.

### R3. Authorship markup

- `NewsArticle.author` = The Injection (`Organization`, `@id` `/#org`, name, url).
- Credited researchers move to `mentions`. A credit is an `Organization` when its
  name reads like a team or company (team, lab, labs, research, security, inc,
  group, institute, university), otherwise a `Person`. Affiliation and url are kept.
- `speakable` points at `#in-short` and `#what-happened`.

### R4. Lighter feed lists

`FeedList` renders the newest N stories as full rows (thumbnail, meter, summary,
share button) and the next ones as compact text rows (`FeedRowsCompact`, about
300 bytes each, global styles so there are no per-element scope attributes):
severity word, category, source, CVE, title and date. Search and filters work
across full and compact rows. A row labelled "Older stories" separates the two
groups and hides while a filter is on.

- Homepage: 40 full rows, at most 600 stories listed.
- Category pages: 30 full rows, at most 400 stories listed.
- Past the cap, a line links to `/week/`. Every story is always on its weekly
  digest page (`/week/<yyyy>-w<nn>/`), so no story loses its crawl path as the
  feed grows. Today (531 stories) every story is still on the homepage.
- Budgets: homepage HTML under 600 KB; each category page under 400 KB. With the
  caps, the homepage tops out near 400 KB, so the budget cannot block the hourly
  content deploys as the feed grows.

### R5. Editorial, automation and corrections policy

`/about/` gains three sections with stable anchors:

- `#how-it-is-made`: every story is found and written by an AI agent that runs
  on a schedule, following a published prompt; a script fetches every link before
  anything is published; every run is logged at `/log/`, including empty runs.
- `#verification`: the existing rules list (moved under this anchor).
- `#corrections`: how to report an error (the correction form in the feedback
  repo, and `/contact/`), how fixes are made (the story is updated, it shows an
  "Updated" date, and the sweep log records the change with a note).

The site graph's Organization becomes `NewsMediaOrganization` with
`publishingPrinciples` (`/about/`), `verificationFactCheckingPolicy`
(`/about/#verification`), `correctionsPolicy` (`/about/#corrections`) and
`actionableFeedbackPolicy` (`/contact/`).

No named editor is added: the site has no public editor name yet. `SITE.editor`
is added, empty, and the about page names the editor only when it is set.

### R6. News sitemap

`/news-sitemap.xml`: stories whose `publishDate` is within 48 hours of the
feed's `generatedAt`, newest first, at most 1,000, with `news:publication`
(name, language `en`), `news:publication_date` (= `publishDate`) and `news:title`.
An empty but valid `urlset` when there are none. `robots.txt` lists it.

### R7. Regression checks

`scripts/check-site.ts` fails the build if any of the following regress:

- homepage and category size budgets (R4); the homepage listing the newest
  min(600, N) stories; every story linked from a weekly digest page;
- on every story: `#in-short` and `#key-facts` before `#what-happened`, no `<h2>`
  that starts with a digit, `author` is `/#org`, `datePublished` equals `publishDate`;
- the Organization is a `NewsMediaOrganization` with `correctionsPolicy`;
- `/news-sitemap.xml` is well formed, has at most 1,000 URLs, and `robots.txt` names it;
- `/about/` has the three anchors.

## Tasks

- [x] T0. Baseline build and measurements (sizes, headings, JSON-LD) saved for the PR.
- [x] T1. `src/data/feed.ts`: `updatedAt(item)` from the sweep log.
- [x] T2. `src/pages/items/[id].astro`: R1, R2, R3.
- [x] T3. `src/components/FeedRowsCompact.astro` (new), `FeedList.astro` and
      `FeedFilters.tsx`: compact rows, divider, caps, filters skip the divider (R4).
      Homepage 40/600, categories 30/400.
- [x] T4. `src/pages/about.astro`, `src/site.ts`, `src/layouts/Base.astro`: R5.
- [x] T5. `src/pages/news-sitemap.xml.ts` and `src/pages/robots.txt.ts`: R6.
- [x] T6. `scripts/check-site.ts`: R7.
- [x] T7. `pnpm build` passes, measured again, before/after screenshots taken.
- [x] T8. Key facts drop quick facts that repeat a built-in row (a second
      "Disclosed" was shown on stories whose quick facts restate it).

## How to verify

```sh
pnpm build            # runs check-feed, check-tools, astro build, check-site
ls -l dist/index.html dist/category/*/index.html
open dist/news-sitemap.xml
```

The new checks were also run against the baseline build (`main` at 21b7861):
they report 2,142 failures there (531 stories x 4 story checks, 5 stories whose
old `dateModified` was before their `datePublished`, plus the Organization,
size, news sitemap, robots and about checks), and none on this branch.

Open any story page and check the order: H1, In short, Key facts, cover, then the
four question sections.
