// Redirect-only server for the retired Replit deployment (Phase 7 of
// docs/MIGRATION_PLAN.md). Lives on the `replit-redirect` branch only.
// Plain node:http, no dependencies, reads only PORT, no database.
import http from "node:http";
import { fileURLToPath } from "node:url";

// Fixed on purpose: never taken from the environment or the request, so no
// configuration mistake can turn this into an open redirect.
export const TARGET_ORIGIN = "https://animosity.app";
export const MAX_URL_LENGTH = 2048;
const CACHE_CONTROL = "public, max-age=86400";

/**
 * Map the raw request target to an absolute URL on TARGET_ORIGIN.
 * Returns null when the target is too long. The result is always built by
 * concatenating the constant origin with a path that starts with a single "/",
 * then re-checked, so it can never point at another host.
 */
export function buildLocation(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.length > MAX_URL_LENGTH) return null;
  // Drop CR, LF and other control characters (header injection).
  let target = rawUrl.replace(/[\u0000-\u001f\u007f]/g, "");
  // Absolute-form ("http://evil.example/x"): keep only the path and query.
  const absolute = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i.exec(target);
  if (absolute) target = target.slice(absolute[0].length);
  // Not a path ("*", "evil.example:443", "@evil"): go to the home page.
  if (!/^[/\\?]/.test(target)) target = "/";
  if (target.startsWith("?")) target = `/${target}`;
  // "//host" and "/\host" are host-relative in browsers; collapse to one "/".
  target = target.replace(/^[/\\]+/, "/");
  // Fragments are never sent by clients; drop any literal "#".
  const hash = target.indexOf("#");
  if (hash !== -1) target = target.slice(0, hash);
  let parsed;
  try {
    parsed = new URL(TARGET_ORIGIN + target);
  } catch {
    return `${TARGET_ORIGIN}/`;
  }
  if (parsed.origin !== TARGET_ORIGIN) return `${TARGET_ORIGIN}/`;
  return parsed.origin + parsed.pathname + parsed.search;
}

const escapeHtml = (s) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function createServer() {
  return http.createServer((req, res) => {
    req.resume(); // discard any request body
    const location = buildLocation(req.url);
    if (location === null) {
      res.writeHead(414, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(req.method === "HEAD" ? undefined : `URI too long. Go to ${TARGET_ORIGIN}\n`);
      return;
    }
    // Access log: method and path only, never the query string.
    console.log(`${req.method} ${new URL(location).pathname}`);
    const safe = escapeHtml(location);
    const body = `<!doctype html><meta charset="utf-8"><title>Moved</title><p>Animosity has moved to <a href="${safe}">${safe}</a>.</p>\n`;
    res.writeHead(301, {
      Location: location,
      "Cache-Control": CACHE_CONTROL,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": Buffer.byteLength(body),
    });
    res.end(req.method === "HEAD" ? undefined : body);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8080;
  createServer().listen(port, "0.0.0.0", () => {
    console.log(`replit-redirect listening on ${port}, redirecting to ${TARGET_ORIGIN}`);
  });
}
