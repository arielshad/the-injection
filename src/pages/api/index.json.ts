import { apiIndex } from "@/lib/api";

/** /api/ itself: where everything is. The edge Worker serves this for /api and /api/. */
export const GET = () => new Response(JSON.stringify(apiIndex(), null, 2), { headers: { "Content-Type": "application/json; charset=utf-8" } });
