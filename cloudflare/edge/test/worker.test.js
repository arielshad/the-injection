import { test } from "node:test";
import assert from "node:assert/strict";
import { handle, markdownTwin, parseAccept, prefersJson, prefersMarkdown } from "../worker.js";
import { pagesOrigin } from "./pages-origin.js";

const ORIGIN = "https://theinjection.dev";
const card = JSON.stringify({ $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json", name: "dev.theinjection/ai-security-news", version: "1.0.0", description: "x" });
const files = {
  "/index.html": "<!doctype html><h1>Home</h1>",
  "/index.md": "# The Injection: AI security news\n",
  "/404.html": "<!doctype html><h1>Page not found</h1>",
  "/404.md": "# Page not found\n\nThere is no page at this address (HTTP 404). See https://theinjection.dev/llms.txt\n",
  "/items/foo/index.html": "<!doctype html><h1>Foo</h1>",
  "/items/foo.md": "# Foo\n",
  "/developers/index.html": "<!doctype html><h1>API</h1>",
  "/developers.md": "# The Injection API\n",
  "/category/attack/index.html": "<!doctype html><h1>Attack</h1>",
  "/api/index.json": '{"name":"The Injection API"}',
  "/api/items.json": '{"items":[]}',
  "/openapi.json": '{"openapi":"3.1.0"}',
  "/.well-known/api-catalog": '{"linkset":[]}',
  "/.well-known/mcp/server-card.json": card,
};
const run = (path, init = {}, origin = pagesOrigin(files)) => handle(new Request(`${ORIGIN}${path}`, init), { fetchOrigin: origin });
const md = { headers: { Accept: "text/markdown" } };
const html = { headers: { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" } };

test("parseAccept reads types, q-values and order", () => {
  assert.deepEqual(parseAccept("text/markdown, text/html;q=0.5"), [{ type: "text/markdown", q: 1, i: 0 }, { type: "text/html", q: 0.5, i: 1 }]);
  assert.deepEqual(parseAccept(""), []);
});

test("prefersMarkdown only when text/markdown is named and beats text/html", () => {
  assert.equal(prefersMarkdown("text/markdown"), true);
  assert.equal(prefersMarkdown("text/markdown, text/html;q=0.9"), true);
  assert.equal(prefersMarkdown("text/markdown, */*"), true);
  assert.equal(prefersMarkdown("text/markdown, text/html"), true);
  assert.equal(prefersMarkdown("text/html, text/markdown"), false);
  assert.equal(prefersMarkdown("text/html;q=1, text/markdown;q=0.5"), false);
  assert.equal(prefersMarkdown("text/markdown;q=0"), false);
  assert.equal(prefersMarkdown(html.headers.Accept), false);
  assert.equal(prefersMarkdown("*/*"), false);
  assert.equal(prefersMarkdown(null), false);
});

test("prefersJson for explicit JSON, not for browsers", () => {
  assert.equal(prefersJson("application/json"), true);
  assert.equal(prefersJson("application/problem+json"), true);
  assert.equal(prefersJson(html.headers.Accept), false);
});

test("markdownTwin maps page paths to their .md files", () => {
  assert.equal(markdownTwin("/"), "/index.md");
  assert.equal(markdownTwin("/items/foo/"), "/items/foo.md");
  assert.equal(markdownTwin("/developers/"), "/developers.md");
  assert.equal(markdownTwin("/items/foo"), null);
  assert.equal(markdownTwin("/feed.json"), null);
});

test("homepage: Accept text/markdown gets Markdown with Vary: Accept", async () => {
  const res = await run("/", md);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  assert.match(res.headers.get("Vary"), /\bAccept\b/);
  assert.equal(await res.text(), files["/index.md"]);
});

test("homepage: Accept text/html still gets HTML, with Vary: Accept kept beside Accept-Encoding", async () => {
  const res = await run("/", html);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type"), /^text\/html/);
  assert.equal(res.headers.get("Vary"), "Accept-Encoding, Accept");
  assert.match(res.headers.get("Link"), /rel="api-catalog"/);
  assert.equal(await res.text(), files["/index.html"]);
});

test("story and docs pages negotiate too", async () => {
  for (const [path, twin] of [["/items/foo/", "/items/foo.md"], ["/developers/", "/developers.md"]]) {
    const res = await run(path, md);
    assert.equal(res.headers.get("Content-Type"), "text/markdown; charset=utf-8", path);
    assert.equal(await res.text(), files[twin]);
  }
});

test("a page with no twin falls back to HTML, with Vary: Accept", async () => {
  const res = await run("/category/attack/", md);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type"), /^text\/html/);
  assert.match(res.headers.get("Vary"), /\bAccept\b/);
});

test("HEAD with Accept text/markdown: Markdown headers, no body", async () => {
  const res = await run("/", { method: "HEAD", ...md });
  assert.equal(res.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  assert.equal(await res.text(), "");
});

test("404 for Accept text/markdown: status 404 and a Markdown body linking llms.txt", async () => {
  const res = await run("/__ora-404-probe-kavdnqrd", md);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  assert.match(res.headers.get("Vary"), /\bAccept\b/);
  const body = await res.text();
  assert.ok(body.length >= 20);
  assert.match(body, /llms\.txt/);
});

test("404 Markdown falls back to a built-in body when /404.md is missing", async () => {
  const { "/404.md": _, ...rest } = files;
  const res = await run("/nope", md, pagesOrigin(rest));
  assert.equal(res.status, 404);
  assert.match(await res.text(), /^# Page not found[\s\S]*llms\.txt/);
});

test("404 for browsers stays the HTML page", async () => {
  const res = await run("/nope", html);
  assert.equal(res.status, 404);
  assert.match(res.headers.get("Content-Type"), /^text\/html/);
  assert.equal(await res.text(), files["/404.html"]);
});

test("404 for JSON clients is problem+json", async () => {
  const res = await run("/nope", { headers: { Accept: "application/json" } });
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("Content-Type"), "application/problem+json");
  const body = await res.json();
  assert.equal(body.status, 404);
  assert.equal(body.code, "not_found");
});

test("API: a missing resource is an RFC 9457 problem with code, hint and docs, whatever the Accept", async () => {
  for (const init of [{}, html, md]) {
    const res = await run("/api/items/does-not-exist.json", init);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("Content-Type"), "application/problem+json");
    const body = await res.json();
    assert.deepEqual(Object.keys(body).slice(0, 5), ["type", "title", "status", "detail", "instance"]);
    assert.equal(body.status, 404);
    assert.equal(body.code, "not_found");
    assert.match(body.hint, /openapi\.json/);
    assert.equal(body.docs, `${ORIGIN}/developers/`);
  }
});

test("API: writes are 405 problems with Allow", async () => {
  const res = await run("/api/items.json", { method: "POST", body: "{}" });
  assert.equal(res.status, 405);
  assert.equal(res.headers.get("Allow"), "GET, HEAD, OPTIONS");
  assert.equal((await res.json()).code, "method_not_allowed");
});

test("API: origin failures are 502 problems marked retryable", async () => {
  const res = await run("/api/items.json", {}, async () => new Response("down", { status: 503 }));
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.equal(body.code, "upstream_error");
  assert.equal(body.retryable, true);
});

test("API: /api and /api/ serve the index; files pass through with CORS", async () => {
  for (const p of ["/api", "/api/"]) {
    const res = await run(p);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).name, "The Injection API");
  }
  const res = await run("/api/items.json");
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.deepEqual(await res.json(), { items: [] });
});

test("OpenAPI document is served with the OpenAPI media type", async () => {
  const res = await run("/openapi.json");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "application/vnd.oai.openapi+json;version=3.1");
});

test("api-catalog gets the RFC 9727 linkset media type and its Link header", async () => {
  const res = await run("/.well-known/api-catalog");
  assert.equal(res.headers.get("Content-Type"), 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"');
  assert.match(res.headers.get("Link"), /rel="api-catalog"/);
  const head = await run("/.well-known/api-catalog", { method: "HEAD" });
  assert.match(head.headers.get("Link"), /rel="api-catalog"/);
});

test("MCP Server Card at /mcp/server-card: media type, CORS, caching, ETag and 304", async () => {
  const res = await run("/mcp/server-card");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "application/mcp-server-card+json");
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(res.headers.get("Access-Control-Allow-Methods"), "GET");
  assert.equal(res.headers.get("Access-Control-Allow-Headers"), "Content-Type, If-None-Match");
  assert.equal(res.headers.get("Access-Control-Expose-Headers"), "ETag");
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=3600");
  assert.equal(await res.text(), card);
  const etag = res.headers.get("ETag");
  assert.match(etag, /^"[0-9a-f]+"$/);
  const again = await run("/mcp/server-card", { headers: { "If-None-Match": etag } });
  assert.equal(again.status, 304);
});

test("GET /mcp from a browser redirects to the docs page; GET for SSE is 405", async () => {
  const page = await run("/mcp", html);
  assert.equal(page.status, 302);
  assert.equal(page.headers.get("Location"), `${ORIGIN}/mcp/`);
  const sse = await run("/mcp", { headers: { Accept: "text/event-stream" } });
  assert.equal(sse.status, 405);
  assert.equal(sse.headers.get("Allow"), "POST, OPTIONS");
});

test("other methods on pages pass through to the origin", async () => {
  const res = await run("/", { method: "POST", body: "x" });
  assert.equal(res.status, 405);
});
