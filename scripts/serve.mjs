// A tiny web server for looking at the page on this computer.
// Run with: npm run serve   then open http://localhost:4173
// (A phone cannot reach "localhost" on your computer. To use the page with a
// real chip, it has to be put on a public https:// address. See the README.)

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(fileURLToPath(import.meta.url), "../..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const PUBLIC = ["index.html", "src", "vendor"]; // nothing else is served

export async function serveFile(request, response) {
  const path = decodeURIComponent(new URL(request.url, "http://x").pathname);
  const relative = normalize(path === "/" ? "index.html" : path.slice(1));
  const top = relative.replaceAll("\\", "/").split("/")[0];
  if (relative.startsWith("..") || !PUBLIC.includes(top)) {
    response.writeHead(404).end("Not found");
    return;
  }
  try {
    const body = await readFile(join(ROOT, relative));
    response.writeHead(200, { "content-type": TYPES[extname(relative)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
  } catch {
    response.writeHead(404).end("Not found");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4173);
  createServer(serveFile).listen(port, "127.0.0.1", () => console.log(`Chip claim is at http://localhost:${port}`));
}
