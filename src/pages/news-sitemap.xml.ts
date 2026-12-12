import { allItems, feed } from "@/data/feed";
import { SITE, abs } from "@/site";

/**
 * Google News sitemap: only stories published in the last 2 days, at most
 * 1,000 (https://developers.google.com/search/docs/crawling-indexing/sitemaps/news-sitemap).
 * "Now" is the feed's generatedAt, because the site is rebuilt on every sweep.
 * With nothing recent it is an empty, valid urlset.
 */
const WINDOW_MS = 2 * 24 * 60 * 60 * 1000;
const MAX = 1000;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function GET() {
  const now = new Date(feed.generatedAt).getTime();
  const recent = allItems()
    .filter((i) => now - new Date(i.publishDate).getTime() <= WINDOW_MS)
    .slice(0, MAX);
  const urls = recent.map((i) =>
    [
      "  <url>",
      `    <loc>${esc(abs(`/items/${i.id}/`))}</loc>`,
      "    <news:news>",
      "      <news:publication>",
      `        <news:name>${esc(SITE.name)}</news:name>`,
      `        <news:language>${SITE.locale}</news:language>`,
      "      </news:publication>",
      `      <news:publication_date>${i.publishDate}</news:publication_date>`,
      `      <news:title>${esc(i.title)}</news:title>`,
      "    </news:news>",
      "  </url>",
    ].join("\n"),
  );
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
