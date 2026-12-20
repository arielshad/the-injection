// Edge Worker in front of the static site (GitHub Pages). GitHub Pages serves
// files by extension and cannot negotiate, so this Worker adds what needs a
// request-time decision:
//
// - Markdown content negotiation: GET / or a page that has a Markdown twin,
//   with Accept preferring text/markdown, gets the twin (text/markdown,
//   Vary: Accept). HTML stays the answer for browsers. See src/lib/markdown.ts.
// - Agent-friendly 404s: the same 404 status, with a Markdown body for
//   Accept: text/markdown and an RFC 9457 problem+json body for JSON clients.
// - JSON errors for the API: anything under /api/ that is missing, or a
//   method other than GET/HEAD/OPTIONS, gets application/problem+json.
// - The MCP server (Streamable HTTP) at /mcp, and its Server Card at
//   /mcp/server-card (see mcp.js and config.js).
// - Media types GitHub Pages cannot know: /.well-known/api-catalog (RFC 9727)
//   and the Server Card.
//
// Everything else passes through untouched. Deploy: see README.md.

import { MCP_SERVER } from "./config.js";
import { handleMcp } from "./mcp.js";

export const MARKDOWN = "text/markdown; charset=utf-8";
export const PROBLEM = "application/problem+json";
export const LINKSET = 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"';
export const SERVER_CARD = "application/mcp-server-card+json";
const DOCS = "/developers/";

/** Parse an Accept header into [{ type, q, i }] (RFC 9110 section 12.5.1). */
export function parseAccept(header) {
  return (header ?? "")
    .split(",")
    .map((part, i) => {
      const [type, ...params] = part.trim().toLowerCase().split(";").map((s) => s.trim());
      const qp = params.find((p) => p.startsWith("q="));
      const q = qp ? Number(qp.slice(2)) : 1;
      return { type, q: Number.isFinite(q) ? Math.min(Math.max(q, 0), 1) : 0, i };
    })
    .filter((r) => r.type);
}

/** The q and position the most specific matching range gives `type`, or null. */
function weight(ranges, type, { wildcards = true } = {}) {
  const [major] = type.split("/");
  const exact = ranges.find((r) => r.type === type);
  if (exact) return exact;
  if (!wildcards) return null;
  return ranges.find((r) => r.type === `${major}/*`) ?? ranges.find((r) => r.type === "*/*") ?? null;
}

/** True when the client prefers `type` (named explicitly) over text/html. */
export function prefers(accept, types) {
  const ranges = parseAccept(accept);
  const want = types.map((t) => weight(ranges, t, { wildcards: false })).filter(Boolean).sort((a, b) => b.q - a.q || a.i - b.i)[0];
  if (!want || want.q === 0) return false;
  const html = weight(ranges, "text/html");
  if (!html || html.q < want.q) return true;
  // Equal q: an explicit text/html listed first wins; a wildcard never beats an explicit type.
  return html.q === want.q && (html.type !== "text/html" || want.i < html.i);
}
export const prefersMarkdown = (accept) => prefers(accept, ["text/markdown", "text/x-markdown"]);
export const prefersJson = (accept) => prefers(accept, ["application/json", "application/problem+json"]);

/** The Markdown twin of an HTML page path, or null. Pages with twins are built by src/pages/**.md.ts. */
export function markdownTwin(path) {
  if (path === "/" || path === "/index.html") return "/index.md";
  const m = /^\/((?:[a-z0-9-]+\/)*[a-z0-9-]+)\/(?:index\.html)?$/.exec(path);
  return m ? `/${m[1]}.md` : null;
}

const withVary = (headers, value) => {
  const have = (headers.get("Vary") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!have.some((h) => h.toLowerCase() === value.toLowerCase() || h === "*")) headers.set("Vary", [...have, value].join(", "));
};

const DISCOVERY_LINKS = '</.well-known/api-catalog>; rel="api-catalog", </openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json;version=3.1", </developers/>; rel="service-doc", </llms.txt>; rel="describedby"; type="text/plain"';

/** An RFC 9457 problem details response, with a machine code and a hint for agents. */
export function problem(origin, status, code, title, detail, path, extra = {}) {
  const body = {
    type: `${origin}${DOCS}#errors`,
    title,
    status,
    detail,
    instance: path,
    code,
    hint: `Every endpoint is described in the OpenAPI document at ${origin}/openapi.json; the docs are at ${origin}${DOCS}. Everything is read-only GET, with no key.`,
    docs: `${origin}${DOCS}`,
    ...extra,
  };
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": PROBLEM, "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", Vary: "Accept" },
  });
}

const FALLBACK_404 = (origin, path) =>
  `# Page not found\n\nThere is no page at \`${path}\` on The Injection. It may have been mistyped, or a story's URL may have changed.\n\n- Index for agents: ${origin}/llms.txt\n- Every page: ${origin}/sitemap-index.xml\n- API docs: ${origin}${DOCS}\n`;

/**
 * Handle a request. `fetchOrigin(input)` fetches from the static origin
 * (a path string or a Request); it is injected so tests can stub the origin.
 */
export async function handle(request, { fetchOrigin }) {
  const url = new URL(request.url);
  const origin = url.origin;
  const path = url.pathname;
  const method = request.method;
  const read = method === "GET" || method === "HEAD";
  const accept = request.headers.get("Accept");
  const get = (p) => fetchOrigin(new Request(new URL(p, origin), { method: "GET", headers: { Accept: "*/*" } }));
  const body = (res) => (method === "HEAD" ? null : res.body);

  // MCP server and its Server Card.
  if (path === MCP_SERVER.path) {
    // A plain GET (a browser, a link) gets the docs page; GET for an SSE stream gets 405.
    if (read && !(accept ?? "").includes("text/event-stream")) return Response.redirect(`${origin}/mcp/`, 302);
    const load = async (p, as) => {
      const res = await get(p);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${p}`);
      return as === "json" ? res.json() : res.text();
    };
    return handleMcp(request, { load });
  }
  if (path === MCP_SERVER.cardPath || path === MCP_SERVER.cardFile) return serverCard(request, get);

  // The API: JSON in, JSON out, errors included.
  const api = path === "/api" || path.startsWith("/api/") || path === "/openapi.json";
  if (api) {
    if (method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { Allow: "GET, HEAD, OPTIONS", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS", "Access-Control-Allow-Headers": "Accept, If-None-Match" } });
    }
    if (!read) {
      const res = problem(origin, 405, "method_not_allowed", "Method Not Allowed", `${method} is not supported: the API is read-only. Use GET.`, path);
      res.headers.set("Allow", "GET, HEAD, OPTIONS");
      return res;
    }
    const target = path === "/api" || path === "/api/" ? "/api/index.json" : path;
    const res = await get(target);
    if (res.status === 404) return problem(origin, 404, "not_found", "Not Found", `There is no API resource at ${path}.`, path);
    if (!res.ok) return problem(origin, 502, "upstream_error", "Bad Gateway", `The static origin answered HTTP ${res.status}. Retry in a minute.`, path, { retryable: true });
    const out = new Response(body(res), res);
    out.headers.set("Access-Control-Allow-Origin", "*");
    if (path === "/openapi.json") out.headers.set("Content-Type", "application/vnd.oai.openapi+json;version=3.1");
    return out;
  }

  if (!read) return fetchOrigin(request);

  const wantsMarkdown = prefersMarkdown(accept);
  const twin = markdownTwin(path);
  if (wantsMarkdown && twin) {
    const md = await get(twin);
    if (md.ok) {
      const res = new Response(body(md), { status: 200, headers: { "Content-Type": MARKDOWN, Vary: "Accept", "Cache-Control": md.headers.get("Cache-Control") ?? "max-age=600", "Access-Control-Allow-Origin": "*", Link: `<${origin}${path === "/index.html" ? "/" : path}>; rel="canonical"; type="text/html"` } });
      const etag = md.headers.get("ETag");
      if (etag) res.headers.set("ETag", etag);
      return res;
    }
  }

  const res = await fetchOrigin(request);
  if (res.status === 404) {
    if (wantsMarkdown) {
      const page = await get("/404.md");
      const text = page.ok ? await page.text() : FALLBACK_404(origin, path);
      return new Response(method === "HEAD" ? null : text, { status: 404, headers: { "Content-Type": MARKDOWN, Vary: "Accept", "Cache-Control": "no-store" } });
    }
    if (prefersJson(accept)) return problem(origin, 404, "not_found", "Not Found", `There is no page at ${path}.`, path, { llms_txt: `${origin}/llms.txt`, sitemap: `${origin}/sitemap-index.xml` });
  }

  const out = new Response(body(res), res);
  if (path === "/.well-known/api-catalog") {
    out.headers.set("Content-Type", LINKSET);
    out.headers.set("Link", `<${origin}/.well-known/api-catalog>; rel="api-catalog"`);
  }
  if (twin || res.status === 404) withVary(out.headers, "Accept");
  if (path === "/" && res.ok) out.headers.set("Link", DISCOVERY_LINKS);
  return out;
}

/** The MCP Server Card, with the media type, CORS and caching headers its discovery doc asks for. */
async function serverCard(request, get) {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET", "Access-Control-Allow-Headers": "Content-Type, If-None-Match", "Access-Control-Expose-Headers": "ETag" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD, OPTIONS", ...cors } });
  const res = await get(MCP_SERVER.cardFile);
  if (!res.ok) return problem(new URL(request.url).origin, 502, "upstream_error", "Bad Gateway", "The Server Card could not be loaded. Retry in a minute.", new URL(request.url).pathname, { retryable: true });
  const text = await res.text();
  const etag = `"${await sha256(text)}"`;
  const headers = { ...cors, "Content-Type": SERVER_CARD, "Cache-Control": "public, max-age=3600", ETag: etag };
  if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers });
  return new Response(request.method === "HEAD" ? null : text, { status: 200, headers });
}

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default {
  async fetch(request) {
    // On a route in front of the origin, fetch() to the same host reaches the origin.
    return handle(request, { fetchOrigin: (input) => fetch(input, { cf: { cacheTtl: 300, cacheEverything: false } }) });
  },
};
