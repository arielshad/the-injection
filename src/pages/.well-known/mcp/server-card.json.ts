import { serverCard } from "@/lib/api";

/** MCP Server Card (SEP-2127). The edge Worker also serves it at /mcp/server-card, its reserved location. */
export const GET = () => new Response(JSON.stringify(serverCard(), null, 2), { headers: { "Content-Type": "application/mcp-server-card+json" } });
