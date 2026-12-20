import { apiCatalog } from "@/lib/api";

/** RFC 9727 API catalog. GitHub Pages serves it without a media type; the edge Worker sets application/linkset+json. */
export const GET = () => new Response(JSON.stringify(apiCatalog(), null, 2), { headers: { "Content-Type": 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"' } });
