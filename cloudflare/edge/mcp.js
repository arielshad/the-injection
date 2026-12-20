// A stateless MCP server over the Streamable HTTP transport
// (https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).
// Every POST carries one JSON-RPC message; requests are answered with a single
// application/json response, notifications and responses with 202 Accepted.
// No sessions (no Mcp-Session-Id) and no server-initiated messages, so GET,
// which would open an SSE stream, is answered 405.
//
// The data is the site's own static files, fetched through `load(path)`:
// /api/items.json (every story, slim), /items/<id>.md and /tools.json.

import { CATEGORIES, MCP_PROTOCOL_VERSIONS, MCP_SERVER, MCP_TOOLS, SEVERITIES, TOOL_KINDS } from "./config.js";

const JSONRPC = "2.0";
const LATEST = MCP_PROTOCOL_VERSIONS[0];

export const RPC = { PARSE: -32700, INVALID_REQUEST: -32600, METHOD_NOT_FOUND: -32601, INVALID_PARAMS: -32602, INTERNAL: -32603 };

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });
const rpcError = (id, code, message, data) => ({ jsonrpc: JSONRPC, id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } });

class ToolInputError extends Error {}

/**
 * Handle one HTTP request to the MCP endpoint.
 * @param {Request} request
 * @param {{ load: (path: string, as: "json" | "text") => Promise<any> }} deps
 */
export async function handleMcp(request, deps) {
  const allow = { Allow: "POST, OPTIONS" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...allow, ...cors() } });
  if (request.method !== "POST") {
    return json(rpcError(null, RPC.INVALID_REQUEST, `Method ${request.method} not allowed: this server is stateless and has no SSE stream. POST JSON-RPC messages to ${MCP_SERVER.path}.`), 405, { ...allow, ...cors() });
  }

  // DNS-rebinding protection: an Origin, when sent, must be a real web origin.
  // This server is public and read-only, so any such origin may call it.
  const origin = request.headers.get("Origin");
  if (origin && !/^https?:\/\/[^\s/]+$/.test(origin)) return json(rpcError(null, RPC.INVALID_REQUEST, "Invalid Origin header"), 403);

  const version = request.headers.get("MCP-Protocol-Version");
  if (version && !MCP_PROTOCOL_VERSIONS.includes(version)) {
    return json(rpcError(null, RPC.INVALID_REQUEST, `Unsupported MCP-Protocol-Version ${version}`, { supported: MCP_PROTOCOL_VERSIONS }), 400, cors());
  }

  let msg;
  try {
    msg = JSON.parse(await request.text());
  } catch {
    return json(rpcError(null, RPC.PARSE, "Parse error: the body must be one JSON-RPC 2.0 message"), 400, cors());
  }
  if (Array.isArray(msg)) return json(rpcError(null, RPC.INVALID_REQUEST, "Batches are not supported: send one JSON-RPC message per request"), 400, cors());
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== JSONRPC) return json(rpcError(msg?.id, RPC.INVALID_REQUEST, "Invalid Request: expected a JSON-RPC 2.0 object"), 400, cors());

  // A notification or a response from the client: accepted, nothing to say back.
  if (typeof msg.method !== "string" || msg.id === undefined) {
    if (typeof msg.method === "string" || "result" in msg || "error" in msg) return new Response(null, { status: 202, headers: cors() });
    return json(rpcError(msg.id, RPC.INVALID_REQUEST, "Invalid Request"), 400, cors());
  }

  return json(await dispatch(msg, deps), 200, cors());
}

const cors = () => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Authorization", "Access-Control-Allow-Methods": "POST, OPTIONS" });

async function dispatch({ id, method, params = {} }, deps) {
  const ok = (result) => ({ jsonrpc: JSONRPC, id, result });
  switch (method) {
    case "initialize": {
      const asked = params?.protocolVersion;
      return ok({
        protocolVersion: MCP_PROTOCOL_VERSIONS.includes(asked) ? asked : LATEST,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: MCP_SERVER.name, title: MCP_SERVER.title, version: MCP_SERVER.version, websiteUrl: "https://theinjection.dev/mcp/" },
        instructions: MCP_SERVER.instructions,
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: MCP_TOOLS });
    case "tools/call": {
      const tool = MCP_TOOLS.find((t) => t.name === params?.name);
      if (!tool) return rpcError(id, RPC.INVALID_PARAMS, `Unknown tool: ${params?.name}`, { tools: MCP_TOOLS.map((t) => t.name) });
      try {
        return ok(await TOOLS[tool.name](params.arguments ?? {}, deps));
      } catch (e) {
        if (e instanceof ToolInputError) return ok({ content: [{ type: "text", text: e.message }], isError: true });
        return ok({ content: [{ type: "text", text: `The Injection could not load its data: ${e.message}. Try again in a minute.` }], isError: true });
      }
    }
    default:
      return rpcError(id, RPC.METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}

const str = (v, name) => {
  if (v === undefined) return undefined;
  if (typeof v !== "string") throw new ToolInputError(`${name} must be a string`);
  return v.trim();
};
const oneOf = (v, name, values) => {
  if (v !== undefined && !values.includes(v)) throw new ToolInputError(`${name} must be one of: ${values.join(", ")}`);
  return v;
};
const structured = (data, text) => ({ content: [{ type: "text", text: text ?? JSON.stringify(data, null, 2) }], structuredContent: data });

export const TOOLS = {
  async search_stories(args, { load }) {
    const query = str(args.query, "query")?.toLowerCase();
    const severity = oneOf(args.severity, "severity", SEVERITIES);
    const minSeverity = oneOf(args.min_severity, "min_severity", SEVERITIES);
    const category = oneOf(str(args.category, "category"), "category", CATEGORIES);
    const product = str(args.product, "product")?.toLowerCase();
    const since = str(args.since, "since");
    if (since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new ToolInputError("since must be a date in YYYY-MM-DD form");
    const limit = args.limit === undefined ? 10 : args.limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new ToolInputError("limit must be an integer from 1 to 50");

    const { items } = await load("/api/items.json", "json");
    const words = query ? query.split(/\s+/).filter(Boolean) : [];
    const matches = items.filter((s) => {
      if (severity && s.severity !== severity) return false;
      if (minSeverity && SEVERITIES.indexOf(s.severity) > SEVERITIES.indexOf(minSeverity)) return false;
      if (category && !s.categories.includes(category)) return false;
      if (product && !s.affected.some((a) => a.toLowerCase().includes(product))) return false;
      if (since && s.date < since) return false;
      if (words.length) {
        const hay = [s.title, s.summary, s.org, s.cve ?? "", ...s.tags, ...s.affected, ...s.cves].join(" ").toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
    return structured({ total: matches.length, returned: Math.min(limit, matches.length), stories: matches.slice(0, limit) });
  },

  async get_story(args, { load }) {
    const id = str(args.id, "id");
    if (!id || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw new ToolInputError("id must be a story id such as the one search_stories returns (lowercase letters, digits and hyphens)");
    const md = await load(`/items/${id}.md`, "text");
    if (md === null) throw new ToolInputError(`No story with id "${id}". Use search_stories to find story ids.`);
    return { content: [{ type: "text", text: md }] };
  },

  async get_cve(args, { load }) {
    const cve = str(args.cve_id, "cve_id")?.toUpperCase();
    if (!cve || !/^CVE-\d{4}-\d{4,}$/.test(cve)) throw new ToolInputError("cve_id must look like CVE-2025-54135");
    const { items } = await load("/api/items.json", "json");
    const primary = items.filter((s) => s.cve === cve);
    const mentions = items.filter((s) => s.cve !== cve && s.cves.includes(cve));
    if (!primary.length && !mentions.length) {
      throw new ToolInputError(`The Injection has no story about ${cve}. It tracks CVEs in AI software only; see https://theinjection.dev/cve/ for the full list.`);
    }
    const cvss = primary.find((s) => typeof s.cvss === "number")?.cvss ?? null;
    return structured({ cve, page_url: `https://theinjection.dev/cve/${cve}/`, cvss, stories: primary, mentioned_in: mentions });
  },

  async list_security_tools(args, { load }) {
    const kind = oneOf(str(args.kind, "kind"), "kind", TOOL_KINDS);
    const covers = str(args.covers, "covers")?.toLowerCase();
    const { tools } = await load("/tools.json", "json");
    const list = tools
      .filter((t) => (!kind || t.kind === kind) && (!covers || t.covers.some((c) => c.toLowerCase().includes(covers))))
      .map(({ name, repo, kind, description, license, maintainer, covers, homepage }) => ({ name, repo: `https://github.com/${repo}`, kind, description, license, maintainer, covers, homepage: homepage ?? null }));
    return structured({ total: list.length, tools: list });
  },
};
