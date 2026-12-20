import { allItems } from "@/data/feed";
import { notFoundMarkdown, markdownResponse } from "@/lib/markdown";

/** The 404 page as Markdown. The edge Worker returns it, with status 404, to requests that prefer text/markdown. */
export const GET = () => markdownResponse(notFoundMarkdown(allItems().slice(0, 5)));
