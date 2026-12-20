import type { Item } from "@/data/schema";
import { CATEGORY_ORDER, SEVERITY_ORDER, TOOL_KIND_ORDER } from "@/data/schema";
import { feed } from "@/data/feed";
import { SITE, abs } from "@/site";
import { MCP_PROTOCOL_VERSIONS, MCP_SERVER } from "../../cloudflare/edge/config.js";

/**
 * The read-only JSON API: static files under /api/, described by /openapi.json
 * and listed in /.well-known/api-catalog (RFC 9727). The edge Worker
 * (cloudflare/edge/) adds JSON errors and the MCP server on top.
 */

export const API_VERSION = "1.0.0";
export const OPENAPI_MEDIA_TYPE = "application/vnd.oai.openapi+json;version=3.1";

const CVE_RE = /CVE-\d{4}-\d{4,}/g;

/** One story, slim: what a list or a search result needs. Shape: StorySummary in the OpenAPI document. */
export const storySummary = (it: Item) => ({
  id: it.id,
  title: it.title,
  severity: it.severity,
  categories: it.categories,
  tags: it.tags,
  affected: it.affected ?? [],
  cve: it.cve ?? null,
  cvss: it.cvss ?? null,
  cves: [...new Set(JSON.stringify(it).match(CVE_RE) ?? [])].sort(),
  org: it.org,
  date: it.date,
  published: it.publishDate,
  summary: it.summary,
  url: abs(`/items/${it.id}/`),
  markdown_url: abs(`/items/${it.id}.md`),
  json_url: abs(`/api/items/${it.id}.json`),
  source_url: it.url,
});

/** One story in full: the feed item plus its URLs. Shape: Story in the OpenAPI document. */
export const storyFull = (it: Item) => ({
  ...it,
  affected: it.affected ?? [],
  page_url: abs(`/items/${it.id}/`),
  markdown_url: abs(`/items/${it.id}.md`),
});

export const apiIndex = () => ({
  name: `${SITE.name} API`,
  description: "Read-only JSON API for The Injection's AI security feed. No key, no account.",
  version: API_VERSION,
  generated_at: feed.generatedAt,
  openapi: abs("/openapi.json"),
  docs: abs("/developers/"),
  mcp: abs(MCP_SERVER.path),
  endpoints: {
    stories: abs("/api/items.json"),
    story: abs("/api/items/{id}.json"),
    story_markdown: abs("/items/{id}.md"),
    json_feed: abs("/feed.json"),
    tools: abs("/tools.json"),
  },
});

/** RFC 9727 API catalog, an RFC 9264 linkset. */
export const apiCatalog = () => ({
  linkset: [
    {
      anchor: abs("/api/"),
      "service-desc": [{ href: abs("/openapi.json"), type: OPENAPI_MEDIA_TYPE }],
      "service-doc": [{ href: abs("/developers/"), type: "text/html" }],
      "service-meta": [{ href: abs(MCP_SERVER.cardPath), type: "application/mcp-server-card+json" }],
    },
  ],
});

/** MCP Server Card (SEP-2127, schema v1). */
export const serverCard = () => ({
  $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
  name: MCP_SERVER.cardName,
  title: MCP_SERVER.title,
  version: MCP_SERVER.version,
  description: MCP_SERVER.description,
  websiteUrl: abs("/mcp/"),
  icons: [{ src: abs("/favicon.svg"), mimeType: "image/svg+xml" }],
  repository: { url: SITE.repoUrl, source: "github", subfolder: "cloudflare/edge" },
  remotes: [{ type: "streamable-http", url: abs(MCP_SERVER.path), supportedProtocolVersions: MCP_PROTOCOL_VERSIONS }],
});

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const str = (description: string, extra: Record<string, unknown> = {}) => ({ type: "string", description, ...extra });
const strList = (description: string) => ({ type: "array", items: { type: "string" }, description });
const nullable = (type: string, description: string, extra: Record<string, unknown> = {}) => ({ type: [type, "null"], description, ...extra });
const idParam = {
  name: "id",
  in: "path",
  required: true,
  description: "Story id: lowercase words joined by hyphens, as in /items/<id>/.",
  schema: { type: "string", pattern: "^[a-z0-9]+(-[a-z0-9]+)*$" },
  example: feed.items[0]?.id,
};
const notFound = { $ref: "#/components/responses/NotFound" };

/** OpenAPI 3.1 description of every machine-readable endpoint. */
export function openApi() {
  return {
    openapi: "3.1.0",
    info: {
      title: `${SITE.name} API`,
      version: API_VERSION,
      summary: "Read-only API for verified AI security news, CVEs and research.",
      description:
        `${SITE.description}\n\nEverything is static, public JSON or Markdown: no key, no account. The feed refreshes every hour; poll no more often. ` +
        `Errors are RFC 9457 problem details (application/problem+json) with a machine-readable \`code\` and a \`hint\`. ` +
        `An MCP server (Streamable HTTP) at ${abs(MCP_SERVER.path)} exposes the same data as tools.`,
      contact: { name: `${SITE.name} feedback`, url: SITE.feedbackUrl, ...(SITE.contactEmail ? { email: SITE.contactEmail } : {}) },
    },
    servers: [{ url: SITE.url, description: "Production" }],
    // Public, read-only: no authentication on any operation.
    security: [],
    externalDocs: { description: "Developers and agents", url: abs("/developers/") },
    tags: [
      { name: "stories", description: "AI security stories: vulnerabilities, attacks, supply chain, research." },
      { name: "tools", description: "The open-source AI security tools directory." },
      { name: "agents", description: "Indexes written for language models." },
    ],
    paths: {
      "/api/items.json": {
        get: {
          operationId: "listStories",
          tags: ["stories"],
          summary: "List every story",
          description: "Every story on the site, newest first, in a slim shape (no explainer or FAQ). Filter client-side by severity, category, affected product or CVE. Fetch one story in full with getStory.",
          responses: {
            "200": { description: "All stories, newest first.", content: { "application/json": { schema: ref("StoryList") } } },
          },
        },
      },
      "/api/items/{id}.json": {
        get: {
          operationId: "getStory",
          tags: ["stories"],
          summary: "Get one story",
          description: "One story in full: severity, credits, the plain-English explainer, quick facts, FAQ, benchmarks and numbered sources.",
          parameters: [idParam],
          responses: {
            "200": { description: "The story.", content: { "application/json": { schema: ref("Story") } } },
            "404": notFound,
          },
        },
      },
      "/items/{id}.md": {
        get: {
          operationId: "getStoryMarkdown",
          tags: ["stories", "agents"],
          summary: "Get one story as Markdown",
          description: "The same story as getStory, rendered as Markdown for a language model's context.",
          parameters: [idParam],
          responses: {
            "200": { description: "The story as Markdown.", content: { "text/markdown": { schema: { type: "string" } } } },
            "404": notFound,
          },
        },
      },
      "/feed.json": {
        get: {
          operationId: "getJsonFeed",
          tags: ["stories"],
          summary: "Get the JSON Feed",
          description: "JSON Feed 1.1 (https://jsonfeed.org/version/1.1) of the latest 100 stories. Structured fields are under each item's _injection extension.",
          responses: {
            "200": { description: "The JSON Feed.", content: { "application/feed+json": { schema: ref("JsonFeed") } } },
          },
        },
      },
      "/tools.json": {
        get: {
          operationId: "listSecurityTools",
          tags: ["tools"],
          summary: "List open-source AI security tools",
          description: "The directory of open-source AI security tools: scanners, guardrails, red-team kits, evals and sandboxes, with repo, license, maintainer and coverage.",
          responses: {
            "200": { description: "The tools directory.", content: { "application/json": { schema: ref("ToolRegistry") } } },
          },
        },
      },
      "/index.md": {
        get: {
          operationId: "getLatestMarkdown",
          tags: ["agents"],
          summary: "Get the latest stories as Markdown",
          description: "The homepage as Markdown: the newest stories with severity, date, publisher and summary. The homepage itself returns this for Accept: text/markdown.",
          responses: { "200": { description: "Markdown.", content: { "text/markdown": { schema: { type: "string" } } } } },
        },
      },
      "/llms.txt": {
        get: {
          operationId: "getLlmsTxt",
          tags: ["agents"],
          summary: "Get llms.txt",
          description: "The llmstxt.org index: what the site is, when to use it, how to use it and the latest stories.",
          responses: { "200": { description: "llms.txt.", content: { "text/plain": { schema: { type: "string" } } } } },
        },
      },
    },
    components: {
      responses: {
        NotFound: {
          description: "No such resource. The body is RFC 9457 problem details.",
          content: { "application/problem+json": { schema: ref("Problem") } },
        },
      },
      schemas: {
        Severity: { type: "string", enum: SEVERITY_ORDER, description: "Editorial severity for defenders, most to least urgent. Not a CVSS score." },
        Category: { type: "string", enum: CATEGORY_ORDER, description: "Story category. The first in a story's list is its primary one." },
        StorySummary: {
          type: "object",
          description: "One story, slim.",
          required: ["id", "title", "severity", "categories", "tags", "affected", "cve", "cvss", "cves", "org", "date", "published", "summary", "url", "markdown_url", "json_url", "source_url"],
          properties: {
            id: str("Story id."),
            title: str("Headline."),
            severity: ref("Severity"),
            categories: { type: "array", items: ref("Category"), description: "Categories, primary first." },
            tags: strList("Topic tags."),
            affected: strList("Products, models or ecosystems affected."),
            cve: nullable("string", "The story's own CVE, when an official source assigned one."),
            cvss: nullable("number", "Official CVSS base score, when published."),
            cves: strList("Every CVE ID the story mentions, its own included."),
            org: str("Who published the original research or advisory."),
            date: str("Original public date.", { format: "date" }),
            published: str("When The Injection added it.", { format: "date-time" }),
            summary: str("Answer-first summary, at most 240 characters."),
            url: str("The story page.", { format: "uri" }),
            markdown_url: str("The story as Markdown.", { format: "uri" }),
            json_url: str("The story as JSON (getStory).", { format: "uri" }),
            source_url: str("The primary source.", { format: "uri" }),
          },
        },
        StoryList: {
          type: "object",
          required: ["generated_at", "count", "items"],
          properties: {
            generated_at: str("When the feed was last updated.", { format: "date-time" }),
            count: { type: "integer", description: "Number of stories." },
            items: { type: "array", items: ref("StorySummary"), description: "Every story, newest first." },
          },
        },
        Credit: {
          type: "object",
          required: ["name"],
          properties: { name: str("Researcher or team."), org: str("Their organization."), url: str("Their page.", { format: "uri" }) },
        },
        Link: { type: "object", required: ["label", "url"], properties: { label: str("What the source is."), url: str("Source URL.", { format: "uri" }) } },
        Story: {
          type: "object",
          description: "One story in full.",
          required: ["id", "categories", "title", "org", "date", "publishDate", "url", "summary", "severity", "tags", "affected", "credits", "explainer", "links", "page_url", "markdown_url"],
          properties: {
            id: str("Story id."),
            categories: { type: "array", items: ref("Category"), description: "Categories, primary first." },
            title: str("Headline."),
            org: str("Who published the original research or advisory."),
            date: str("Original public date.", { format: "date" }),
            publishDate: str("When The Injection added it.", { format: "date-time" }),
            url: str("The primary source.", { format: "uri" }),
            summary: str("Answer-first summary."),
            severity: ref("Severity"),
            tags: strList("Topic tags."),
            affected: strList("Products, models or ecosystems affected."),
            cve: str("The story's CVE, when assigned."),
            cvss: { type: "number", description: "Official CVSS base score, when published." },
            credits: { type: "array", items: ref("Credit"), description: "Who did the research." },
            explainer: {
              type: "object",
              description: "The plain-English explainer.",
              required: ["tagline", "whatHappened", "howItWorks", "whoIsAffected"],
              properties: {
                tagline: str("One sentence."),
                whatHappened: str("What happened."),
                howItWorks: str("How the attack, flaw or tool works."),
                whoIsAffected: str("Who and what is exposed."),
                whatToDo: str("What a defender should do now."),
              },
            },
            quickFacts: { type: "array", items: { type: "object", required: ["label", "value"], properties: { label: { type: "string" }, value: { type: "string" } } }, description: "Short labelled facts." },
            faq: { type: "array", items: { type: "object", required: ["q", "a"], properties: { q: str("Question."), a: str("Self-contained answer.") } }, description: "Follow-up questions and answers." },
            links: { type: "array", items: ref("Link"), description: "Numbered sources, primary first." },
            image: { type: "object", properties: { url: { type: "string", format: "uri" }, alt: { type: "string" }, credit: { type: "string" } }, description: "The source's preview image." },
            benchmarks: {
              type: "array",
              description: "Measured results exactly as the source published them.",
              items: {
                type: "object",
                required: ["name", "results", "source"],
                properties: {
                  name: str("What was measured."),
                  unit: str("Suffix for scores; default %."),
                  max: { type: "number", description: "Top of the scale; default 100." },
                  note: str("How to read it."),
                  results: { type: "array", items: { type: "object", required: ["name", "score"], properties: { name: { type: "string" }, score: { type: "number" }, highlight: { type: "boolean" } } } },
                  source: str("Where the numbers come from.", { format: "uri" }),
                },
              },
            },
            video: {
              type: "object",
              description: "A talk on YouTube.",
              required: ["youtubeId", "channel", "channelUrl"],
              properties: { youtubeId: { type: "string" }, channel: { type: "string" }, channelUrl: { type: "string", format: "uri" }, event: { type: "string" } },
            },
            page_url: str("The story page.", { format: "uri" }),
            markdown_url: str("The story as Markdown.", { format: "uri" }),
          },
        },
        JsonFeed: {
          type: "object",
          description: "JSON Feed 1.1.",
          required: ["version", "title", "items"],
          properties: {
            version: { const: "https://jsonfeed.org/version/1.1" },
            title: { type: "string" },
            home_page_url: { type: "string", format: "uri" },
            feed_url: { type: "string", format: "uri" },
            description: { type: "string" },
            items: {
              type: "array",
              items: {
                type: "object",
                required: ["id", "url", "title", "date_published", "_injection"],
                properties: {
                  id: { type: "string" },
                  url: { type: "string", format: "uri" },
                  external_url: { type: "string", format: "uri" },
                  title: { type: "string" },
                  summary: { type: "string" },
                  content_text: { type: "string" },
                  date_published: { type: "string", format: "date-time" },
                  authors: { type: "array", items: { type: "object", properties: { name: { type: "string" }, url: { type: "string" } } } },
                  tags: strList("Severity, categories and topic tags."),
                  _injection: {
                    type: "object",
                    description: "The Injection's structured fields.",
                    properties: {
                      severity: ref("Severity"),
                      categories: { type: "array", items: ref("Category") },
                      affected: strList("Products affected."),
                      cve: nullable("string", "CVE ID."),
                      cvss: nullable("number", "CVSS base score."),
                      links: { type: "array", items: ref("Link") },
                      benchmarks: { type: "array", items: { type: "object" } },
                      video: { type: ["object", "null"] },
                    },
                  },
                },
              },
            },
          },
        },
        Tool: {
          type: "object",
          required: ["slug", "name", "repo", "kind", "description", "license", "maintainer", "covers", "added", "checked"],
          properties: {
            slug: str("Unique id."),
            name: str("Tool name."),
            repo: str("owner/repo on GitHub."),
            kind: { type: "string", enum: TOOL_KIND_ORDER, description: "What the tool is for." },
            description: str("What it does."),
            license: str("SPDX license id(s)."),
            maintainer: str("Who maintains it."),
            covers: strList("Products, protocols or artifacts it covers."),
            homepage: str("Docs or homepage.", { format: "uri" }),
            relatedItems: strList("Story ids about this tool."),
            added: str("When it was added.", { format: "date" }),
            checked: str("When it was last checked against its repo.", { format: "date" }),
          },
        },
        ToolRegistry: {
          type: "object",
          required: ["generatedAt", "tools"],
          properties: { generatedAt: str("Last update.", { format: "date-time" }), tools: { type: "array", items: ref("Tool") } },
        },
        Problem: {
          type: "object",
          description: "RFC 9457 problem details, with a machine-readable code and a hint.",
          required: ["type", "title", "status", "code", "detail"],
          properties: {
            type: str("A URI for the error type.", { format: "uri" }),
            title: str("Short summary of the error."),
            status: { type: "integer", description: "The HTTP status code." },
            detail: str("What went wrong for this request."),
            instance: str("The path that was requested."),
            code: { type: "string", enum: ["not_found", "method_not_allowed", "upstream_error"], description: "Machine-readable error code." },
            hint: str("How to recover."),
            docs: str("Documentation URL.", { format: "uri" }),
            retryable: { type: "boolean", description: "True when retrying later may succeed." },
          },
        },
      },
    },
  };
}
