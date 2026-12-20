import { test } from "node:test";
import assert from "node:assert/strict";
import { handle } from "../worker.js";
import { MCP_PROTOCOL_VERSIONS, MCP_TOOLS } from "../config.js";
import { pagesOrigin } from "./pages-origin.js";

const story = (id, extra = {}) => ({
  id, title: `Story ${id}`, severity: "medium", categories: ["vulnerability"], tags: ["prompt-injection"], affected: ["Claude Code"], cve: null, cvss: null, cves: [],
  org: "Lab", date: "2026-12-01", published: "2026-12-01T00:00:00Z", summary: `Summary of ${id}`, url: `https://theinjection.dev/items/${id}/`,
  markdown_url: `https://theinjection.dev/items/${id}.md`, json_url: `https://theinjection.dev/api/items/${id}.json`, source_url: "https://example.com", ...extra,
});
const items = [
  story("mcp-tool-poisoning", { severity: "critical", title: "MCP tool poisoning in Cursor", affected: ["Cursor", "MCP"], cve: "CVE-2025-54135", cvss: 8.6, cves: ["CVE-2025-54135"], date: "2026-12-10" }),
  story("copilot-leak", { severity: "high", categories: ["attack"], affected: ["GitHub Copilot"], cves: ["CVE-2025-54135"], date: "2026-11-02" }),
  story("eval-paper", { severity: "info", categories: ["research"], affected: [], date: "2026-10-01" }),
];
const files = {
  "/api/items.json": JSON.stringify({ generated_at: "2026-12-20T00:00:00Z", count: items.length, items }),
  "/items/mcp-tool-poisoning.md": "# MCP tool poisoning in Cursor\n\nFull story.\n",
  "/tools.json": JSON.stringify({ generatedAt: "x", tools: [
    { slug: "a", name: "Alpha", repo: "o/alpha", kind: "scanner", description: "d", license: "MIT", maintainer: "m", covers: ["MCP servers"], added: "x", checked: "x" },
    { slug: "b", name: "Beta", repo: "o/beta", kind: "guardrail", description: "d", license: "MIT", maintainer: "m", covers: ["LLM apps"], homepage: "https://b.dev", added: "x", checked: "x" },
  ] }),
};
const HEADERS = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
const post = (body, headers = {}, origin = pagesOrigin(files)) =>
  handle(new Request("https://theinjection.dev/mcp", { method: "POST", headers: { ...HEADERS, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }), { fetchOrigin: origin });
let n = 0;
const rpc = async (method, params, headers) => {
  const res = await post({ jsonrpc: "2.0", id: ++n, method, ...(params ? { params } : {}) }, headers);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "application/json");
  const body = await res.json();
  assert.equal(body.jsonrpc, "2.0");
  assert.equal(body.id, n);
  return body;
};
const call = async (name, args) => (await rpc("tools/call", { name, arguments: args })).result;

test("initialize negotiates the protocol version and advertises tools", async () => {
  const { result } = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.equal(result.protocolVersion, "2025-06-18");
  assert.deepEqual(result.capabilities, { tools: { listChanged: false } });
  assert.equal(result.serverInfo.name, "the-injection");
  assert.ok(result.serverInfo.version);
  assert.ok(result.instructions.length > 50);
  const latest = await rpc("initialize", { protocolVersion: "1999-01-01", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.equal(latest.result.protocolVersion, MCP_PROTOCOL_VERSIONS[0]);
});

test("notifications and client responses get 202 with no body", async () => {
  const res = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(res.status, 202);
  assert.equal(await res.text(), "");
  assert.equal((await post({ jsonrpc: "2.0", id: 7, result: {} })).status, 202);
});

test("ping, unknown methods, bad JSON, batches and bad versions", async () => {
  assert.deepEqual((await rpc("ping")).result, {});
  assert.equal((await rpc("resources/list")).error.code, -32601);
  const bad = await post("{not json");
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, -32700);
  const batch = await post([{ jsonrpc: "2.0", id: 1, method: "ping" }]);
  assert.equal(batch.status, 400);
  assert.equal((await batch.json()).error.code, -32600);
  const v = await post({ jsonrpc: "2.0", id: 1, method: "ping" }, { "MCP-Protocol-Version": "2020-01-01" });
  assert.equal(v.status, 400);
  assert.equal((await post({ jsonrpc: "2.0", id: 1, method: "ping" }, { "MCP-Protocol-Version": "2025-06-18" })).status, 200);
});

test("a malformed Origin header is refused with 403", async () => {
  assert.equal((await post({ jsonrpc: "2.0", id: 1, method: "ping" }, { Origin: "null" })).status, 403);
  assert.equal((await post({ jsonrpc: "2.0", id: 1, method: "ping" }, { Origin: "https://claude.ai" })).status, 200);
});

test("tools/list: unique names, typed input schemas, descriptions, read-only annotations", async () => {
  const { tools } = (await rpc("tools/list")).result;
  assert.deepEqual(tools.map((t) => t.name), MCP_TOOLS.map((t) => t.name));
  assert.equal(new Set(tools.map((t) => t.name)).size, tools.length);
  for (const t of tools) {
    assert.match(t.name, /^[a-z_]+$/);
    assert.ok(t.description.length > 40, t.name);
    assert.equal(t.inputSchema.type, "object");
    for (const [k, p] of Object.entries(t.inputSchema.properties)) {
      assert.ok(p.type, `${t.name}.${k} has a type`);
      assert.ok(p.description, `${t.name}.${k} has a description`);
    }
    assert.equal(t.annotations.readOnlyHint, true);
  }
});

test("search_stories: newest first by default, with filters", async () => {
  const all = await call("search_stories", {});
  assert.equal(all.isError, undefined);
  assert.equal(all.structuredContent.total, 3);
  assert.deepEqual(JSON.parse(all.content[0].text), all.structuredContent);
  assert.deepEqual((await call("search_stories", { min_severity: "high" })).structuredContent.stories.map((s) => s.id), ["mcp-tool-poisoning", "copilot-leak"]);
  assert.deepEqual((await call("search_stories", { query: "mcp cursor" })).structuredContent.stories.map((s) => s.id), ["mcp-tool-poisoning"]);
  assert.deepEqual((await call("search_stories", { product: "copilot" })).structuredContent.stories.map((s) => s.id), ["copilot-leak"]);
  assert.deepEqual((await call("search_stories", { category: "research" })).structuredContent.stories.map((s) => s.id), ["eval-paper"]);
  assert.deepEqual((await call("search_stories", { since: "2026-11-01" })).structuredContent.total, 2);
  assert.equal((await call("search_stories", { limit: 1 })).structuredContent.returned, 1);
});

test("search_stories: invalid arguments are tool errors, not protocol errors", async () => {
  for (const args of [{ severity: "urgent" }, { limit: 0 }, { limit: 51 }, { since: "last week" }, { category: "news" }, { query: 5 }]) {
    const r = await call("search_stories", args);
    assert.equal(r.isError, true, JSON.stringify(args));
    assert.ok(r.content[0].text.length > 10);
  }
});

test("get_story returns the Markdown; unknown ids are tool errors", async () => {
  const r = await call("get_story", { id: "mcp-tool-poisoning" });
  assert.equal(r.content[0].type, "text");
  assert.match(r.content[0].text, /^# MCP tool poisoning/);
  const missing = await call("get_story", { id: "nope" });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /search_stories/);
  assert.equal((await call("get_story", { id: "../etc/passwd" })).isError, true);
});

test("get_cve finds the story and the mentions", async () => {
  const r = (await call("get_cve", { cve_id: "cve-2025-54135" })).structuredContent;
  assert.equal(r.cve, "CVE-2025-54135");
  assert.equal(r.cvss, 8.6);
  assert.deepEqual(r.stories.map((s) => s.id), ["mcp-tool-poisoning"]);
  assert.deepEqual(r.mentioned_in.map((s) => s.id), ["copilot-leak"]);
  assert.equal((await call("get_cve", { cve_id: "CVE-2020-0001" })).isError, true);
  assert.equal((await call("get_cve", { cve_id: "not-a-cve" })).isError, true);
});

test("list_security_tools filters by kind and coverage", async () => {
  assert.equal((await call("list_security_tools", {})).structuredContent.total, 2);
  const s = (await call("list_security_tools", { kind: "scanner", covers: "mcp" })).structuredContent;
  assert.deepEqual(s.tools.map((t) => t.name), ["Alpha"]);
  assert.equal(s.tools[0].repo, "https://github.com/o/alpha");
});

test("unknown tool is a JSON-RPC invalid params error", async () => {
  assert.equal((await rpc("tools/call", { name: "nope", arguments: {} })).error.code, -32602);
});

test("origin outage is reported as a tool error", async () => {
  const res = await post({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_stories", arguments: {} } }, {}, async () => new Response("x", { status: 500 }));
  const body = await res.json();
  assert.equal(body.result.isError, true);
});
