import { allItems, feed } from "@/data/feed";
import { storySummary } from "@/lib/api";

/** Every story, slim, newest first: StoryList in /openapi.json. The MCP server searches this. */
export function GET() {
  const items = allItems().map(storySummary);
  return new Response(JSON.stringify({ generated_at: feed.generatedAt, count: items.length, items }), { headers: { "Content-Type": "application/json; charset=utf-8" } });
}
