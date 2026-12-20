import { mcpMarkdown } from "@/lib/devdocs";
import { markdownResponse } from "@/lib/markdown";

/** Markdown twin of /mcp/. */
export const GET = () => markdownResponse(mcpMarkdown());
