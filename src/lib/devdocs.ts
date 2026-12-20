import { SITE, abs } from "@/site";
import { MCP_PROTOCOL_VERSIONS, MCP_SERVER, MCP_TOOLS } from "../../cloudflare/edge/config.js";

/**
 * Content of the developer pages (/developers/ and /mcp/), shared by the HTML
 * pages and their Markdown twins so the two never drift.
 */

export const API_TITLE = `${SITE.name} API`;
export const MCP_TITLE = MCP_SERVER.title;

/** [path, media type, what it is] */
export const ENDPOINTS: [string, string, string][] = [
  ["/openapi.json", "application/json", "OpenAPI 3.1 description of every endpoint below, with operation IDs and typed schemas."],
  ["/api/items.json", "application/json", "Every story, newest first: id, title, severity, categories, affected products, CVEs, summary and URLs."],
  ["/api/items/<id>.json", "application/json", "One story in full: credits, explainer, FAQ, benchmarks and numbered sources."],
  ["/items/<id>.md", "text/markdown", "One story as Markdown: severity, credits, explainer, FAQ and numbered sources."],
  ["/feed.json", "application/feed+json", "JSON Feed 1.1 of the latest 100 stories, with severity, CVE, CVSS, affected products and sources under _injection."],
  ["/tools.json", "application/json", "The open-source AI security tools directory: name, repo, kind (scanner, guardrail, red-team, eval, sandbox), license, maintainer and what it covers."],
  [MCP_SERVER.path, "MCP (Streamable HTTP)", "The MCP server: search stories, read one, look up a CVE, list tools."],
  ["/llms.txt", "text/plain", "Index for language models: what the site is, when to use it, and the latest stories."],
  ["/llms-full.txt", "text/plain", "Every story in full, as one Markdown document."],
  ["/index.md", "text/markdown", "The latest stories as Markdown. The homepage returns it for Accept: text/markdown."],
  ["/rss.xml", "application/rss+xml", "RSS 2.0 of the latest 50 stories."],
  ["/.well-known/api-catalog", "application/linkset+json", "RFC 9727 API catalog pointing at the OpenAPI document, these docs and the MCP Server Card."],
  ["/sitemap-index.xml", "application/xml", "Every page, with lastmod."],
];

export const ERROR_EXAMPLE = {
  type: abs("/developers/#errors"),
  title: "Not Found",
  status: 404,
  detail: "There is no API resource at /api/items/no-such-story.json.",
  instance: "/api/items/no-such-story.json",
  code: "not_found",
  hint: `Every endpoint is described in the OpenAPI document at ${abs("/openapi.json")}; the docs are at ${abs("/developers/")}. Everything is read-only GET, with no key.`,
  docs: abs("/developers/"),
};

export const ERROR_CODES: [string, number, string][] = [
  ["not_found", 404, "No such story, page or endpoint. Check the id against /api/items.json."],
  ["method_not_allowed", 405, "The API is read-only: use GET (or HEAD)."],
  ["upstream_error", 502, "The static origin failed. Retry in a minute; retryable is true."],
];

export const mcpClientConfig = () =>
  JSON.stringify({ mcpServers: { "the-injection": { type: "http", url: abs(MCP_SERVER.path) } } }, null, 2);

export const mcpInitExample = () =>
  `curl -s ${abs(MCP_SERVER.path)} \\
  -H 'Content-Type: application/json' \\
  -H 'Accept: application/json, text/event-stream' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_stories","arguments":{"query":"MCP","min_severity":"high","limit":5}}}'`;

const table = (head: string[], rows: string[][]) =>
  [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`)].join("\n");

export function developersMarkdown(sampleId: string): string {
  return [
    `# ${API_TITLE}: AI security data for developers and agents`,
    "",
    `> ${SITE.name} publishes its whole AI security feed as a read-only API: JSON, Markdown, RSS and an MCP server. No key, no account. The feed refreshes every hour.`,
    "",
    "## Endpoints",
    "",
    table(["Path", "Type", "What it is"], ENDPOINTS.map(([p, t, d]) => [`\`${p}\``, `\`${t}\``, d])),
    "",
    `The OpenAPI 3.1 description is at ${abs("/openapi.json")}. Every page with a Markdown version also returns it for \`Accept: text/markdown\`.`,
    "",
    "## Examples",
    "",
    "```sh",
    "# The latest critical and high severity stories",
    `curl -s ${abs("/api/items.json")} | jq '.items[] | select(.severity == "critical" or .severity == "high") | {title, url, cve}'`,
    "",
    "# One story as Markdown",
    `curl -s ${abs(`/items/${sampleId}.md`)}`,
    "",
    "# The homepage as Markdown",
    `curl -s -H 'Accept: text/markdown' ${abs("/")}`,
    "```",
    "",
    "## Errors",
    "",
    "Errors keep the right HTTP status. API paths, and any request that prefers JSON, get RFC 9457 problem details (`application/problem+json`) with a machine-readable `code` and a `hint`. Requests that prefer Markdown get a Markdown 404.",
    "",
    table(["Code", "Status", "Meaning"], ERROR_CODES.map(([c, s, m]) => [`\`${c}\``, String(s), m])),
    "",
    "```json",
    JSON.stringify(ERROR_EXAMPLE, null, 2),
    "```",
    "",
    "## MCP server",
    "",
    `${MCP_TITLE} is at ${abs(MCP_SERVER.path)} (Streamable HTTP). See ${abs("/mcp/")}.`,
    "",
    "## Using it well",
    "",
    "- Cite the original research. Each story names who found the issue and links the primary source; quote them, not us.",
    "- Severity is our editorial rating for defenders, not a CVSS score. Where an official CVSS exists it is in its own field.",
    "- Poll no more than every hour; nothing changes between the hourly sweeps.",
    `- Source code: ${SITE.repoUrl}`,
    "",
  ].join("\n");
}

export function mcpMarkdown(): string {
  return [
    `# ${MCP_TITLE}`,
    "",
    `> A remote MCP server for ${SITE.name}'s verified AI security news, CVEs and research. Streamable HTTP, read-only, no key.`,
    "",
    `- **Endpoint:** ${abs(MCP_SERVER.path)}`,
    "- **Transport:** Streamable HTTP (stateless; JSON responses)",
    `- **Protocol versions:** ${MCP_PROTOCOL_VERSIONS.join(", ")}`,
    `- **Server Card:** ${abs(MCP_SERVER.cardPath)}`,
    "- **Authentication:** none",
    "",
    "## Connect",
    "",
    "Add it to any MCP client that supports remote servers:",
    "",
    "```json",
    mcpClientConfig(),
    "```",
    "",
    "In Claude Code:",
    "",
    "```sh",
    `claude mcp add --transport http the-injection ${abs(MCP_SERVER.path)}`,
    "```",
    "",
    "## Tools",
    "",
    ...MCP_TOOLS.flatMap((t) => [
      `### ${t.name}`,
      "",
      t.description,
      "",
      ...Object.entries(t.inputSchema.properties as Record<string, { type: string; description: string }>).map(
        ([k, v]) => `- \`${k}\` (${v.type}${(t.inputSchema as { required?: string[] }).required?.includes(k) ? ", required" : ""}): ${v.description}`,
      ),
      "",
    ]),
    "## Try it",
    "",
    "```sh",
    mcpInitExample(),
    "```",
    "",
    `The same data is available without MCP: see the ${API_TITLE} at ${abs("/developers/")}.`,
    "",
  ].join("\n");
}
