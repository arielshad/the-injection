// Shared by the edge Worker (worker.js, mcp.js) and the Astro build
// (src/lib/api.ts), so the MCP server, its Server Card, the /mcp/ docs page
// and the OpenAPI description can never disagree. Plain JS, no dependencies.

export const MCP_SERVER = {
  /** Server Card name: reverse-DNS of the domain, one slash (SEP-2127 schema). */
  cardName: "dev.theinjection/ai-security-news",
  /** Implementation.name in the initialize result. */
  name: "the-injection",
  title: "The Injection MCP server",
  version: "1.0.0",
  /** Server Card description: 1 to 100 characters. */
  description: "Search and read verified AI security news, CVEs and research from The Injection.",
  /** Path of the Streamable HTTP endpoint. */
  path: "/mcp",
  /** Server Card's reserved location: <streamable-http-url>/server-card. */
  cardPath: "/mcp/server-card",
  /** Static copy of the card in the build (the Worker serves it at cardPath). */
  cardFile: "/.well-known/mcp/server-card.json",
  instructions:
    "The Injection is an hourly, human-verified feed of AI security news: prompt injection, agent and MCP supply chain, jailbreaks, vulnerabilities and CVEs in AI software. " +
    "Use search_stories to find stories (newest first; filter by text, severity, category, affected product or CVE), get_story for the full Markdown of one story, " +
    "get_cve for everything tracked about one CVE, and list_security_tools for the open-source AI security tools directory. " +
    "Severity is an editorial rating for defenders, not CVSS. When you answer from a story, cite the researchers and the primary source it links.",
};

/** MCP protocol revisions this server speaks, newest first. */
export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];

export const SEVERITIES = ["critical", "high", "medium", "low", "info"];
export const CATEGORIES = ["vulnerability", "attack", "supply-chain", "research", "incident", "tool", "benchmark", "lab-safety", "talk"];
export const TOOL_KINDS = ["scanner", "guardrail", "red-team", "eval", "sandbox"];

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/** MCP tool definitions (tools/list). Every input is typed and described. */
export const MCP_TOOLS = [
  {
    name: "search_stories",
    title: "Search AI security stories",
    description:
      "Search The Injection's verified AI security stories, newest first. With no arguments, returns the latest stories. " +
      "Each result has the story id (pass it to get_story), title, severity, date, CVE, affected products, summary and links.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words to match in the title, summary, tags, affected products, publisher or CVE, e.g. \"MCP tool poisoning\" or \"Claude Code\". All words must match." },
        severity: { type: "string", enum: SEVERITIES, description: "Only stories at exactly this editorial severity." },
        min_severity: { type: "string", enum: SEVERITIES, description: "Only stories at this severity or worse, e.g. \"high\" returns critical and high." },
        category: { type: "string", enum: CATEGORIES, description: "Only stories in this category." },
        product: { type: "string", description: "Only stories whose affected products include this name (case-insensitive substring), e.g. \"Cursor\" or \"MCP\"." },
        since: { type: "string", format: "date", description: "Only stories disclosed on or after this date (YYYY-MM-DD)." },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 10, description: "Maximum number of stories to return (1 to 50, default 10)." },
      },
      additionalProperties: false,
    },
    annotations: { title: "Search AI security stories", ...readOnly },
  },
  {
    name: "get_story",
    title: "Get one story",
    description:
      "Get one story in full as Markdown: severity, who found it, what happened, how it works, who is affected, what to do, FAQ and numbered sources.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", pattern: "^[a-z0-9]+(-[a-z0-9]+)*$", description: "The story id from search_stories, e.g. the last path segment of https://theinjection.dev/items/<id>/." } },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: { title: "Get one story", ...readOnly },
  },
  {
    name: "get_cve",
    title: "Look up a CVE",
    description:
      "Everything The Injection tracks about one CVE in AI software: the stories that cover or mention it, their severity, CVSS and affected products, and the CVE page URL.",
    inputSchema: {
      type: "object",
      properties: { cve_id: { type: "string", pattern: "^CVE-\\d{4}-\\d{4,}$", description: "The CVE ID, e.g. CVE-2025-54135." } },
      required: ["cve_id"],
      additionalProperties: false,
    },
    annotations: { title: "Look up a CVE", ...readOnly },
  },
  {
    name: "list_security_tools",
    title: "List open-source AI security tools",
    description:
      "List the directory of open-source AI security tools (scanners, guardrails, red-team kits, evals, sandboxes) with repo, license, maintainer and what each covers.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: TOOL_KINDS, description: "Only tools of this kind." },
        covers: { type: "string", description: "Only tools that cover this product or artifact (case-insensitive substring), e.g. \"MCP servers\"." },
      },
      additionalProperties: false,
    },
    annotations: { title: "List open-source AI security tools", ...readOnly },
  },
];
