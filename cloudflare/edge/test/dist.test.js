// End to end: the Worker in front of the real build (dist/), served the way
// GitHub Pages serves it. Run after `astro build`; skipped when dist/ is missing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { handle } from "../worker.js";
import { pagesOrigin } from "./pages-origin.js";

const DIST = new URL("../../../dist/", import.meta.url).pathname;
const skip = !existsSync(`${DIST}index.html`) && "dist/ not built";
const ORIGIN = "https://theinjection.dev";
const fetchOrigin = skip ? null : pagesOrigin(DIST.replace(/\/$/, ""));
const get = (path, headers = {}, init = {}) => handle(new Request(`${ORIGIN}${path}`, { headers, ...init }), { fetchOrigin });
const mcp = async (method, params) => {
  const res = await get("/mcp", { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  return (await res.json()).result;
};

test("homepage negotiates Markdown and HTML", { skip }, async () => {
  const md = await get("/", { Accept: "text/markdown" });
  assert.equal(md.status, 200);
  assert.equal(md.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  assert.match(md.headers.get("Vary"), /\bAccept\b/);
  const body = await md.text();
  assert.match(body, /^# The Injection/);
  assert.ok(body.length < 100_000, `homepage Markdown under 100K chars (got ${body.length})`);
  const html = await get("/", { Accept: "text/html" });
  assert.match(html.headers.get("Content-Type"), /^text\/html/);
  assert.match(html.headers.get("Vary"), /\bAccept\b/);
  assert.match(await html.text(), /^<!DOCTYPE html>/i);
});

test("a story, /developers/ and /mcp/ negotiate Markdown", { skip }, async () => {
  const { items } = JSON.parse(readFileSync(`${DIST}api/items.json`, "utf8"));
  for (const path of [`/items/${items[0].id}/`, "/developers/", "/mcp/"]) {
    const res = await get(path, { Accept: "text/markdown" });
    assert.equal(res.headers.get("Content-Type"), "text/markdown; charset=utf-8", path);
    assert.match(await res.text(), /^# /, path);
  }
});

test("404s: Markdown, problem+json and HTML, all status 404", { skip }, async () => {
  const md = await get("/__ora-404-probe-kavdnqrd", { Accept: "text/markdown" });
  assert.equal(md.status, 404);
  assert.equal(md.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  const text = await md.text();
  assert.match(text, /^# Page not found/);
  assert.match(text, /llms\.txt/);
  const api = await get("/api/items/no-such-story.json");
  assert.equal(api.status, 404);
  assert.equal(api.headers.get("Content-Type"), "application/problem+json");
  assert.equal((await api.json()).code, "not_found");
  const html = await get("/__nope", { Accept: "text/html" });
  assert.equal(html.status, 404);
  assert.match(await html.text(), /Page not found/);
});

test("OpenAPI, api-catalog and Server Card are served with their media types", { skip }, async () => {
  const oa = await get("/openapi.json");
  assert.equal(oa.headers.get("Content-Type"), "application/vnd.oai.openapi+json;version=3.1");
  assert.equal((await oa.json()).openapi, "3.1.0");
  const cat = await get("/.well-known/api-catalog");
  assert.match(cat.headers.get("Content-Type"), /^application\/linkset\+json/);
  assert.ok((await cat.json()).linkset[0]["service-desc"][0].href.endsWith("/openapi.json"));
  const card = await get("/mcp/server-card");
  assert.equal(card.headers.get("Content-Type"), "application/mcp-server-card+json");
  const c = await card.json();
  assert.equal(c.remotes[0].type, "streamable-http");
  assert.equal(c.remotes[0].url, `${ORIGIN}/mcp`);
});

test("the MCP tools work on the real data", { skip }, async () => {
  const search = await mcp("tools/call", { name: "search_stories", arguments: { limit: 3 } });
  assert.equal(search.structuredContent.returned, 3);
  const id = search.structuredContent.stories[0].id;
  const story = await mcp("tools/call", { name: "get_story", arguments: { id } });
  assert.match(story.content[0].text, /^# /);
  const withCve = search.structuredContent.stories.find((s) => s.cve) ?? (await mcp("tools/call", { name: "search_stories", arguments: { query: "CVE", limit: 50 } })).structuredContent.stories.find((s) => s.cve);
  const cve = await mcp("tools/call", { name: "get_cve", arguments: { cve_id: withCve.cve } });
  assert.ok(cve.structuredContent.stories.length >= 1);
  const tools = await mcp("tools/call", { name: "list_security_tools", arguments: { kind: "scanner" } });
  assert.ok(tools.structuredContent.total >= 1);
});
