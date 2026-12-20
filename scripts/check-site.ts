/**
 * Post-build checks on dist/: the machine-readable surface agents and
 * crawlers depend on. Run by `pnpm build` after `astro build`, so CI fails if
 * any of it regresses. Exits non-zero with a list of failures.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { TOPIC_TAGS, isTopicTag } from "../src/data/tags.ts";

const DIST = new URL("../dist/", import.meta.url).pathname;
const feed = JSON.parse(readFileSync(new URL("../src/data/items.json", import.meta.url), "utf8")) as { generatedAt: string; items: { id: string; publishDate: string }[] };
const fails: string[] = [];
const check = (ok: unknown, msg: string) => { if (!ok) fails.push(msg); };
const read = (p: string) => readFileSync(join(DIST, p), "utf8");
const textOf = (html: string) =>
  html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<template[\s\S]*?<\/template>/g, "").replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
const jsonLd = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

// Homepage: one H1, real content in raw HTML, and enough of it relative to markup.
const home = read("index.html");
const homeText = textOf(home);
check((home.match(/<h1[\s>]/g) ?? []).length === 1, "homepage: exactly one <h1>");
check(homeText.length >= 500, `homepage: >= 500 chars of text without JS (got ${homeText.length})`);
const ratio = homeText.length / home.length;
check(ratio >= 0.05, `homepage: text/HTML ratio >= 5% (got ${(ratio * 100).toFixed(1)}%)`);
check(home.includes('rel="alternate" type="text/markdown"'), "homepage: links its Markdown twin");

// Organization JSON-LD: a news publisher with a description, a contact point and its policies.
const org = jsonLd(home).flatMap((o) => o["@graph"] ?? [o]).find((o) => o["@type"] === "NewsMediaOrganization");
check(org, "Organization JSON-LD: NewsMediaOrganization in the site graph");
check(org?.description, "Organization JSON-LD: description");
check(org?.contactPoint, "Organization JSON-LD: contactPoint");
check(org?.publishingPrinciples && org?.correctionsPolicy && org?.verificationFactCheckingPolicy, "Organization JSON-LD: publishingPrinciples, correctionsPolicy, verificationFactCheckingPolicy");

// Size budgets: long lists must stay readable to the end by crawlers and LLM fetchers.
// The homepage lists the newest 600 (older ones as compact rows); every story is
// always on its weekly digest page, so none loses its crawl path.
const kb = (p: string) => Math.round(Buffer.byteLength(read(p)) / 1024);
check(kb("index.html") < 600, `homepage: under 600 KB of HTML (got ${kb("index.html")} KB)`);
const homeLinks = feed.items.filter((i) => home.includes(`/items/${i.id}/"`)).length;
check(homeLinks === Math.min(600, feed.items.length), `homepage: lists the newest ${Math.min(600, feed.items.length)} stories (got ${homeLinks})`);
const weekPages = readdirSync(join(DIST, "week")).filter((d) => /^\d{4}-w\d\d$/.test(d)).map((d) => read(`week/${d}/index.html`)).join("");
for (const { id } of feed.items) check(weekPages.includes(`/items/${id}/"`), `items/${id}/: linked from a weekly digest page`);
for (const d of readdirSync(join(DIST, "category"))) {
  const p = `category/${d}/index.html`;
  if (existsSync(join(DIST, p))) check(kb(p) < 400, `${p}: under 400 KB of HTML (got ${kb(p)} KB)`);
}

// Markdown twins for the homepage and every story.
check(existsSync(join(DIST, "index.md")) && read("index.md").startsWith("# "), "index.md: exists and starts with an H1");
for (const { id } of feed.items) {
  const md = join(DIST, "items", `${id}.md`);
  check(existsSync(md) && readFileSync(md, "utf8").startsWith("# "), `items/${id}.md: exists and starts with an H1`);
  check(read(`items/${id}/index.html`).includes(`type="text/markdown" href="`) && read(`items/${id}/index.html`).includes(`/items/${id}.md"`), `items/${id}/: links its Markdown twin`);
  check(existsSync(join(DIST, "covers", `${id}.svg`)), `covers/${id}.svg: exists`);
}

// Share cards: every story unfurls with its own 1200x630 PNG and its full headline, not the site card.
const meta = (html: string, key: string) =>
  [...html.matchAll(/<meta\s+(?:property|name)="([^"]+)"\s+content="([^"]*)"/g)].filter((m) => m[1] === key).map((m) => m[2].replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"'));
const pngSize = (p: string) => { const b = readFileSync(join(DIST, p)); return b.toString("ascii", 1, 4) === "PNG" ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null; };
for (const item of feed.items as { id: string; title: string }[]) {
  const html = read(`items/${item.id}/index.html`);
  const [img] = meta(html, "og:image");
  check(img?.endsWith(`/og/${item.id}.png`), `items/${item.id}/: og:image is its own card (got ${img})`);
  check(meta(html, "twitter:image")[0] === img, `items/${item.id}/: twitter:image matches og:image`);
  check(meta(html, "og:title")[0] === item.title, `items/${item.id}/: og:title is the full headline`);
  check(meta(html, "og:image:alt")[0] && meta(html, "twitter:label1")[0], `items/${item.id}/: og:image:alt and twitter:label1`);
  const size = existsSync(join(DIST, "og", `${item.id}.png`)) ? pngSize(`og/${item.id}.png`) : null;
  check(size?.join("x") === "1200x630", `og/${item.id}.png: a 1200x630 PNG (got ${size?.join("x") ?? "missing"})`);
  check(jsonLd(html).some((o) => o["@type"] === "NewsArticle" && o.image?.url === img), `items/${item.id}/: NewsArticle JSON-LD image is the card`);
}

// Story pages: the answer and the facts come before the explainer; headings are clean
// text; the article is authored by the site, published when it went up.
for (const item of feed.items) {
  const html = read(`items/${item.id}/index.html`);
  const at = (s: string) => html.indexOf(s);
  check(at('id="in-short"') > 0 && at('id="in-short"') < at('id="key-facts"') && at('id="key-facts"') < at('id="what-happened"'), `items/${item.id}/: In short, then Key facts, then What happened`);
  check(!/<h2[^>]*>\s*(<[^>]+>\s*)*\d/.test(html), `items/${item.id}/: no <h2> starts with a digit`);
  const art = jsonLd(html).find((o) => o["@type"] === "NewsArticle");
  check(art?.author?.["@id"]?.endsWith("/#org"), `items/${item.id}/: NewsArticle author is the site`);
  check(art?.datePublished === item.publishDate, `items/${item.id}/: datePublished is publishDate`);
  check(art?.dateModified >= art?.datePublished, `items/${item.id}/: dateModified is not before datePublished`);
}

// Share and Ask AI on every story; topic tags link to their glossary page.
for (const item of feed.items as { id: string; tags: string[] }[]) {
  const html = read(`items/${item.id}/index.html`);
  check(html.includes("data-copy-url=") && html.includes("linkedin.com/sharing") && html.includes("claude.ai/new?q="), `items/${item.id}/: share and Ask AI links`);
  for (const t of item.tags.filter(isTopicTag)) check(html.includes(`/learn/${t}/"`), `items/${item.id}/: tag "${t}" links its glossary page`);
}
check(home.includes("max-image-preview:large"), "homepage: robots meta allows large image previews");
check(home.includes('id="digest-h"'), "homepage: has the answer-first digest");

// Hub pages: glossary (one per topic tag), products, weeks, stats, log. Each with its own share card.
const hubPage = (p: string, card: string) => {
  check(existsSync(join(DIST, p)), `${p}: exists`);
  if (!existsSync(join(DIST, p))) return;
  const html = read(p);
  check((html.match(/<h1[\s>]/g) ?? []).length === 1, `${p}: exactly one <h1>`);
  check(meta(html, "og:image")[0]?.endsWith(`/og/hub/${card}.png`), `${p}: og:image is /og/hub/${card}.png`);
  check(existsSync(join(DIST, `og/hub/${card}.png`)) && pngSize(`og/hub/${card}.png`)?.join("x") === "1200x630", `og/hub/${card}.png: a 1200x630 PNG`);
};
for (const t of TOPIC_TAGS) hubPage(`learn/${t}/index.html`, `learn/${t}`);
for (const p of ["learn", "products", "week", "stats", "log"]) hubPage(`${p}/index.html`, p);
for (const d of readdirSync(join(DIST, "products")).filter((d) => !d.includes("."))) hubPage(`products/${d}/index.html`, `products/${d}`);
for (const d of readdirSync(join(DIST, "week")).filter((d) => /^\d{4}-w\d\d$/.test(d))) hubPage(`week/${d}/index.html`, `week/${d}`);
check(readdirSync(join(DIST, "products")).length > 1, "products: at least one product hub");
check(jsonLd(read("learn/prompt-injection/index.html")).some((o) => o["@type"] === "DefinedTerm"), "learn: DefinedTerm JSON-LD");
check(jsonLd(read("stats/index.html")).some((o) => o["@type"] === "Dataset"), "stats: Dataset JSON-LD");
check(existsSync(join(DIST, "week/rss.xml")) && read("week/rss.xml").includes("<item>"), "week/rss.xml: has entries");

// llms.txt in the llmstxt.org shape, with when-to-use guidance; and the full-text companion.
const llms = read("llms.txt");
check(/^# .+\n\n> .+/.test(llms), "llms.txt: H1 then a summary blockquote");
check(llms.includes("## When to use"), "llms.txt: has a When to use section");
check(llms.includes("## How to use"), "llms.txt: has a How to use section");
check(existsSync(join(DIST, "llms-full.txt")) && read("llms-full.txt").length > 2000, "llms-full.txt: exists with content");

// Contact routes to the public feedback repo.
check(read("contact/index.html").includes("github.com/arielshad/the-injection-feedback/issues/new?template=correction.yml"), "contact: links the correction form");
check(llms.includes("the-injection-feedback"), "llms.txt: links the feedback repo");
check(org?.sameAs?.some((s: string) => s.includes("the-injection-feedback")), "Organization JSON-LD: sameAs the feedback repo");

// Trust pages with real content.
for (const page of ["about", "contact", "privacy", "developers"]) {
  const p = `${page}/index.html`;
  check(existsSync(join(DIST, p)), `${page}: page exists`);
  // ~400 chars of header/footer chrome are on every page, so 900 means 500+ of the page's own.
  if (existsSync(join(DIST, p))) check(textOf(read(p)).length >= 900, `${page}: >= 500 chars of its own content`);
}

// Tools directory: every tool from tools.json is in the HTML, and the JSON twin exists.
const toolReg = JSON.parse(readFileSync(new URL("../src/data/tools.json", import.meta.url), "utf8")) as { tools: { repo: string }[] };
check(existsSync(join(DIST, "tools/index.html")), "tools: page exists");
if (existsSync(join(DIST, "tools/index.html"))) for (const t of toolReg.tools) check(read("tools/index.html").includes(`github.com/${t.repo}"`), `tools: lists ${t.repo}`);
check(existsSync(join(DIST, "tools.json")), "tools.json: exists");

// Exposure page: the strips' stories are in the HTML, not only in the island.
check(existsSync(join(DIST, "exposure/index.html")) && read("exposure/index.html").includes("/items/"), "exposure: page exists and links its stories");

// 404 page: exists, not indexed, points agents at the index.
check(existsSync(join(DIST, "404.html")), "404.html: exists");
if (existsSync(join(DIST, "404.html"))) {
  const nf = read("404.html");
  check(nf.includes('content="noindex"'), "404.html: noindex");
  check(nf.includes("llms.txt") && nf.includes("sitemap-index.xml"), "404.html: links llms.txt and the sitemap");
}

// Sitemap with lastmod; robots pointing at it.
const sm = readdirSync(DIST).filter((f) => /^sitemap-\d+\.xml$/.test(f)).map(read).join("");
check(sm.includes("<lastmod>"), "sitemap: has lastmod");
check(read("robots.txt").includes("Sitemap: "), "robots.txt: names the sitemap");

// News sitemap: well formed, only the last 2 days, at most 1,000 URLs, named in robots.txt.
check(existsSync(join(DIST, "news-sitemap.xml")), "news-sitemap.xml: exists");
if (existsSync(join(DIST, "news-sitemap.xml"))) {
  const ns = read("news-sitemap.xml");
  const locs = ns.match(/<url>/g)?.length ?? 0;
  check(ns.startsWith("<?xml") && ns.includes('xmlns:news="http://www.google.com/schemas/sitemap-news/0.9"') && ns.trim().endsWith("</urlset>"), "news-sitemap.xml: well formed urlset with the news namespace");
  check(locs <= 1000 && locs === (ns.match(/<news:publication_date>/g)?.length ?? 0), `news-sitemap.xml: <= 1000 URLs, each with a publication date (got ${locs})`);
  const now = new Date(feed.generatedAt).getTime();
  const dates = [...ns.matchAll(/<news:publication_date>([^<]+)</g)].map((m) => new Date(m[1]).getTime());
  check(dates.every((d) => now - d <= 2 * 86400000), "news-sitemap.xml: only stories from the last 2 days");
}
check(read("robots.txt").includes("/news-sitemap.xml"), "robots.txt: names the news sitemap");

// Entity pages: one per CVE, publisher and credited researcher, linked both ways with their stories.
const cveItems = (feed.items as { id: string; cve?: string }[]).filter((i) => i.cve);
const cveIndex = existsSync(join(DIST, "cve/index.html")) ? read("cve/index.html") : "";
check(cveIndex, "cve/: index exists");
for (const { id, cve } of cveItems) {
  const p = `cve/${cve}/index.html`;
  check(existsSync(join(DIST, p)), `${p}: exists for story ${id}`);
  if (!existsSync(join(DIST, p))) continue;
  const html = read(p);
  const ld = jsonLd(html);
  check((html.match(/<h1[\s>]/g) ?? []).length === 1 && new RegExp(`<h1[^>]*>${cve}</h1>`).test(html), `${p}: one <h1>, the CVE ID`);
  check(new RegExp(`<link rel="canonical" href="[^"]*/cve/${cve}/"`).test(html), `${p}: canonical is itself`);
  check(/<title>CVE-\d{4}-\d+/.test(html), `${p}: title starts with the CVE ID`);
  check(html.indexOf('id="in-short"') > 0 && html.indexOf('id="in-short"') < html.indexOf('id="key-facts"'), `${p}: in-short before key-facts`);
  check(html.includes(`/items/${id}/"`), `${p}: links its story`);
  check(read(`items/${id}/index.html`).includes(`/cve/${cve}/"`), `items/${id}/: links /cve/${cve}/`);
  check(cveIndex.includes(`/cve/${cve}/"`), `cve/: links ${cve}`);
  check(ld.some((o) => o["@type"] === "WebPage" && o.about?.termCode === cve), `${p}: WebPage JSON-LD about the CVE`);
  check(ld.some((o) => o["@type"] === "FAQPage") && ld.some((o) => o["@type"] === "BreadcrumbList"), `${p}: FAQPage and BreadcrumbList JSON-LD`);
  check(sm.includes(`/cve/${cve}/</loc><lastmod>`), `${p}: in the sitemap with lastmod`);
}
// CISA KEV: KEV-listed CVEs that stories only mention have pages too, every
// KEV page says so, and /cve/exploited/ lists them all.
const kevIds = new Set(Object.keys((JSON.parse(readFileSync(new URL("../src/data/kev.json", import.meta.url), "utf8")) as { entries: Record<string, unknown> }).entries));
const primary = new Set(cveItems.map((i) => i.cve));
const exploited = existsSync(join(DIST, "cve/exploited/index.html")) ? read("cve/exploited/index.html") : "";
check(exploited, "cve/exploited/: index exists");
const cvePages = existsSync(join(DIST, "cve")) ? readdirSync(join(DIST, "cve")).filter((d) => /^CVE-/.test(d)) : [];
for (const cve of cvePages) {
  const p = `cve/${cve}/index.html`;
  const html = read(p);
  if (kevIds.has(cve)) {
    check(html.includes("Exploited in the wild · CISA KEV") && html.includes('id="cisa"'), `${p}: shows the CISA KEV listing`);
    check(exploited.includes(`/cve/${cve}/"`), `cve/exploited/: links ${cve}`);
  }
  if (primary.has(cve)) continue;
  check(kevIds.has(cve), `${p}: a CVE without its own story has a page only when CISA lists it`);
  check((html.match(/<h1[\s>]/g) ?? []).length === 1 && new RegExp(`<h1[^>]*>${cve}</h1>`).test(html), `${p}: one <h1>, the CVE ID`);
  check(new RegExp(`<link rel="canonical" href="[^"]*/cve/${cve}/"`).test(html), `${p}: canonical is itself`);
  check(html.indexOf('id="in-short"') > 0 && html.indexOf('id="in-short"') < html.indexOf('id="key-facts"'), `${p}: in-short before key-facts`);
  const stories = [...new Set([...html.matchAll(/href="\/items\/([^/"]+)\/"/g)].map((m) => m[1]))];
  check(stories.length >= 1, `${p}: links at least one story`);
  for (const id of stories) check(read(`items/${id}/index.html`).includes(`/cve/${cve}/"`), `items/${id}/: links back to /cve/${cve}/`);
  check(cveIndex.includes(`/cve/${cve}/"`), `cve/: links ${cve}`);
  check(jsonLd(html).some((o) => o["@type"] === "WebPage" && o.about?.termCode === cve), `${p}: WebPage JSON-LD about the CVE`);
  check(sm.includes(`/cve/${cve}/</loc><lastmod>`), `${p}: in the sitemap with lastmod`);
}
check(sm.includes("/cve/exploited/</loc><lastmod>"), "cve/exploited/: in the sitemap with lastmod");
for (const kind of ["publishers", "researchers"]) {
  const idx = existsSync(join(DIST, `${kind}/index.html`)) ? read(`${kind}/index.html`) : "";
  hubPage(`${kind}/index.html`, kind);
  const slugs = existsSync(join(DIST, kind)) ? readdirSync(join(DIST, kind)).filter((d) => !d.includes(".")) : [];
  check(slugs.length > 0, `${kind}/: at least one page`);
  for (const slug of slugs) {
    const p = `${kind}/${slug}/index.html`;
    check(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug), `${p}: ASCII slug`);
    hubPage(p, kind);
    const html = read(p);
    const stories = [...new Set([...html.matchAll(/href="\/items\/([^/"]+)\/"/g)].map((m) => m[1]))];
    check(stories.length >= 2, `${p}: lists at least 2 stories (got ${stories.length})`);
    for (const id of stories) check(read(`items/${id}/index.html`).includes(`/${kind}/${slug}/"`), `items/${id}/: links back to /${kind}/${slug}/`);
    check(idx.includes(`/${kind}/${slug}/"`), `${kind}/: links ${slug}`);
    if (kind === "researchers") check(jsonLd(html).some((o) => o["@type"] === "ProfilePage" && o.mainEntity?.name), `${p}: ProfilePage JSON-LD`);
    check(kb(p) < 400, `${p}: under 400 KB (got ${kb(p)} KB)`);
  }
}
check(llms.includes("/cve/exploited/") && llms.includes("/researchers/") && llms.includes("/publishers/"), "llms.txt: lists the CVE, researcher and publisher indexes");

// Agent surface: the API, its OpenAPI description, discovery files, Markdown twins and the MCP docs.
// (The edge Worker that negotiates and returns JSON errors is tested in cloudflare/edge/test/.)
const json = (p: string) => (existsSync(join(DIST, p)) ? JSON.parse(read(p)) : null);
check(read("index.md").length < 100_000, `index.md: under 100K chars, an agent's ~25K tokens (got ${read("index.md").length})`);
check(read("index.md").includes("/api/items.json") && read("index.md").includes("/week/"), "index.md: links the full list for older stories");
const nf404 = existsSync(join(DIST, "404.md")) ? read("404.md") : "";
check(nf404.startsWith("# Page not found") && nf404.length >= 20 && nf404.includes("/llms.txt") && nf404.includes("/sitemap-index.xml"), "404.md: a Markdown 404 linking llms.txt and the sitemap");
for (const p of ["developers.md", "mcp.md"]) check(existsSync(join(DIST, p)) && read(p).startsWith("# "), `${p}: Markdown twin exists and starts with an H1`);

const apiItems = json("api/items.json");
check(apiItems?.count === feed.items.length && apiItems.items.length === feed.items.length, `api/items.json: lists every story (got ${apiItems?.count})`);
for (const { id } of feed.items) check(json(`api/items/${id}.json`)?.id === id, `api/items/${id}.json: exists`);
check(json("api/index.json")?.openapi?.endsWith("/openapi.json"), "api/index.json: points at the OpenAPI document");

const oa = json("openapi.json");
check(oa?.openapi === "3.1.0" && oa.info?.title && oa.info?.version && oa.servers?.[0]?.url, "openapi.json: OpenAPI 3.1.0 with info and servers");
const ops = Object.entries((oa?.paths ?? {}) as Record<string, Record<string, Record<string, any>>>).flatMap(([path, item]) => Object.entries(item).map(([method, op]) => ({ path, method, op })));
check(ops.length >= 5, `openapi.json: describes the endpoints (got ${ops.length} operations)`);
check(new Set(ops.map((o) => o.op.operationId)).size === ops.length, "openapi.json: operationIds are unique");
const resolve = (r: string) => r.replace(/^#\//, "").split("/").reduce((o: any, k) => o?.[k], oa);
const refs = [...JSON.stringify(oa ?? {}).matchAll(/"\$ref":"([^"]+)"/g)].map((m) => m[1]);
for (const r of refs) check(r.startsWith("#/") && resolve(r), `openapi.json: $ref ${r} resolves`);
const sampleId = feed.items[0].id;
for (const { path, method, op } of ops) {
  const where = `openapi.json: ${method.toUpperCase()} ${path}`;
  check(/^[a-z][A-Za-z]+$/.test(op.operationId ?? ""), `${where}: camelCase operationId`);
  check(op.summary && op.description?.length >= 20, `${where}: summary and description`);
  for (const p of op.parameters ?? []) check(p.schema?.type && p.description, `${where}: parameter ${p.name} is typed and described`);
  const ok = op.responses?.["200"];
  const schemas = Object.values(ok?.content ?? {}) as { schema?: unknown }[];
  check(ok?.description && schemas.length && schemas.every((c) => c.schema), `${where}: 200 response with a schema`);
  const file = path.replace("{id}", sampleId).replace(/^\//, "");
  check(existsSync(join(DIST, file)), `${where}: ${file} exists in the build`);
}

const catalog = json(".well-known/api-catalog");
check(Array.isArray(catalog?.linkset) && catalog.linkset[0]?.anchor && catalog.linkset[0]["service-desc"]?.[0]?.href?.endsWith("/openapi.json"), ".well-known/api-catalog: RFC 9727 linkset pointing at openapi.json");
const card = json(".well-known/mcp/server-card.json");
check(card?.$schema === "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json", "server-card.json: v1 $schema");
check(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/.test(card?.name ?? "") && card.version && card.description?.length >= 1 && card.description.length <= 100, "server-card.json: name, version and a 1-100 char description");
check(card?.remotes?.[0]?.type === "streamable-http" && card.remotes[0].url.endsWith("/mcp"), "server-card.json: a streamable-http remote at /mcp");

const dev = read("developers/index.html");
check(/<title>[^<]*API[^<]*<\/title>/.test(dev) && /<h1[^>]*>The Injection API<\/h1>/.test(dev), "developers: title and H1 name The Injection API");
check(dev.includes('id="errors"') && dev.includes("/openapi.json"), "developers: documents errors and links the OpenAPI document");
check(existsSync(join(DIST, "mcp/index.html")) && /<title>The Injection MCP server/.test(read("mcp/index.html")), "mcp: page exists, titled The Injection MCP server");
check(home.includes('rel="service-desc"') && home.includes('rel="api-catalog"'), "homepage: links the OpenAPI document and the API catalog");
check(home.includes('<meta name="keywords"') && /<meta name="keywords" content="[^"]*AI security news/.test(home), "homepage: meta keywords name the main product terms");
check(home.includes('href="https://github.com/arielshad/the-injection"'), "homepage: links the GitHub repo");
check(home.includes('href="/developers/"') && home.includes('href="/mcp/"'), "homepage: links the API docs and the MCP server");
check(llms.includes("/openapi.json") && llms.includes("/mcp") && llms.includes("/api/items.json"), "llms.txt: names the OpenAPI document, the API and the MCP server");

// About page states the policies the Organization JSON-LD points at.
const about = read("about/index.html");
for (const id of ["how-it-is-made", "verification", "corrections"]) check(about.includes(`id="${id}"`), `about: has #${id}`);

if (fails.length) {
  console.error(`check-site: ${fails.length} failure(s)\n - ${fails.join("\n - ")}`);
  process.exit(1);
}
console.log(`check-site ok: ${feed.items.length} stories, homepage text ratio ${(ratio * 100).toFixed(1)}%`);
