// A stand-in for GitHub Pages in tests: serves files from a directory (or an
// in-memory map) by extension, redirects directories to their slash form and
// answers 404 with 404.html, the way Pages does. It never negotiates.
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};
const typeOf = (p) => TYPES[extname(p)] ?? "application/octet-stream";
const headers = (p) => ({ "Content-Type": typeOf(p), Vary: "Accept-Encoding", "Cache-Control": "max-age=600", "Access-Control-Allow-Origin": "*", ETag: '"pages"' });

/** files: { "/index.html": "...", ... } or a directory path. Records every request in `.log`. */
export function pagesOrigin(files) {
  const has = typeof files === "string" ? (p) => existsSync(join(files, p)) && statSync(join(files, p)).isFile() : (p) => p in files;
  const isDir = typeof files === "string" ? (p) => existsSync(join(files, p)) && statSync(join(files, p)).isDirectory() : (p) => Object.keys(files).some((k) => k.startsWith(`${p}/`));
  const read = typeof files === "string" ? (p) => readFileSync(join(files, p)) : (p) => files[p];
  const log = [];
  const fetchOrigin = async (input) => {
    const req = input instanceof Request ? input : new Request(input);
    const url = new URL(req.url);
    const path = decodeURIComponent(url.pathname);
    log.push({ method: req.method, path, accept: req.headers.get("Accept") });
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("<h1>405</h1>", { status: 405, headers: { "Content-Type": "text/html; charset=utf-8" } });
    const file = path.endsWith("/") ? `${path}index.html` : path;
    if (has(file)) return new Response(req.method === "HEAD" ? null : read(file), { status: 200, headers: headers(file) });
    if (!path.endsWith("/") && isDir(path) && has(`${path}/index.html`)) return new Response(null, { status: 301, headers: { Location: `${url.origin}${path}/` } });
    return new Response(req.method === "HEAD" ? null : has("/404.html") ? read("/404.html") : "<h1>404</h1>", { status: 404, headers: headers("/404.html") });
  };
  fetchOrigin.log = log;
  return fetchOrigin;
}
