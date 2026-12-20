import { allItems } from "@/data/feed";
import { INDEX_MD_LIMIT, indexMarkdown, markdownResponse } from "@/lib/markdown";

export const GET = () => markdownResponse(indexMarkdown(allItems(), INDEX_MD_LIMIT));
