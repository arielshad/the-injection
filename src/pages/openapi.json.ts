import { openApi } from "@/lib/api";

/** OpenAPI 3.1 description of the API (see src/lib/api.ts). */
export const GET = () => new Response(JSON.stringify(openApi(), null, 2), { headers: { "Content-Type": "application/json; charset=utf-8" } });
