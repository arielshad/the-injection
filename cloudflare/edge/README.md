# edge

A Cloudflare Worker in front of the static site on GitHub Pages. GitHub Pages
serves files by extension and cannot look at request headers, so everything
that depends on the request lives here:

| Request | Response |
|---|---|
| `GET /` (or a story, `/developers/`, `/mcp/`) with `Accept: text/markdown` | The page's Markdown twin, `Content-Type: text/markdown`, `Vary: Accept` |
| The same pages for browsers | HTML, unchanged, plus `Vary: Accept` |
| A missing page with `Accept: text/markdown` | `404` with the Markdown body from `/404.md` |
| A missing page with `Accept: application/json` | `404` with RFC 9457 `application/problem+json` |
| Anything missing under `/api/`, or a write to it | `404`/`405`/`502` as `application/problem+json` with `code`, `hint`, `docs` |
| `POST /mcp` | The MCP server (Streamable HTTP, stateless, JSON responses) |
| `GET /mcp/server-card` | The MCP Server Card (`application/mcp-server-card+json`, CORS, ETag) |
| `GET /.well-known/api-catalog` | RFC 9727 linkset with `application/linkset+json` |

Everything else passes through untouched. The static files it reads
(`/index.md`, `/items/<id>.md`, `/404.md`, `/api/items.json`, `/openapi.json`,
`/.well-known/...`) are built by Astro from `src/pages/`; `config.js` is shared
with the build so the MCP tools, the Server Card and the docs page agree.

## Tests

```sh
pnpm test:edge
```

`test/dist.test.js` runs the Worker against `dist/` served the way GitHub Pages
serves it, so run `pnpm build` first for the end-to-end checks (they skip
without `dist/`).

## Deploy (one time)

1. Move `theinjection.dev` DNS to Cloudflare (add the site in the dashboard,
   then point the registrar's nameservers at Cloudflare). Keep the GitHub Pages
   `A`/`AAAA`/`CNAME` records as they are and set them to **Proxied**.
2. SSL/TLS mode: **Full**. GitHub Pages keeps its own certificate.
3. From this folder:

   ```sh
   npx wrangler login
   npx wrangler deploy
   ```

4. Check:

   ```sh
   curl -sS -i -H 'Accept: text/markdown' https://theinjection.dev/
   curl -sS -i -H 'Accept: text/markdown' https://theinjection.dev/__no-such-page
   curl -sS -i https://theinjection.dev/api/items/no-such-story.json
   curl -sS -X POST https://theinjection.dev/mcp -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
   ```

Redeploy after changing anything in this folder. Site content needs no
redeploy: the Worker reads the static files on every request.
