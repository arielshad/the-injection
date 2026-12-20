import { allItems } from "@/data/feed";
import { developersMarkdown } from "@/lib/devdocs";
import { markdownResponse } from "@/lib/markdown";

/** Markdown twin of /developers/. */
export const GET = () => markdownResponse(developersMarkdown(allItems()[0]?.id ?? "example"));
