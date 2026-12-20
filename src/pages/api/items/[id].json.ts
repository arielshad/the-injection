import type { APIRoute } from "astro";
import { allItems } from "@/data/feed";
import { storyFull } from "@/lib/api";

export function getStaticPaths() {
  return allItems().map((item) => ({ params: { id: item.id }, props: { item } }));
}

/** One story in full: Story in /openapi.json. */
export const GET: APIRoute = ({ props }) =>
  new Response(JSON.stringify(storyFull(props.item), null, 2), { headers: { "Content-Type": "application/json; charset=utf-8" } });
