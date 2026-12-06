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
 * Map the raw request target to an absolute URL on TARGET_ORIGIN. Always
 * returns a URL on TARGET_ORIGIN: the result is the constant origin plus the
 * parsed pathname and search, and is re-checked before it is returned.
 * Over-long or unusable targets map to the home page. Leading slashes of the
 * final path are collapsed to one, so "//host" never follows the origin.
 */
export function buildLocation(rawUrl) {
  const home = `${TARGET_ORIGIN}/`;
  if (typeof rawUrl !== "string" || rawUrl.length > MAX_URL_LENGTH) return home;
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
    return home;
  }
  if (parsed.origin !== TARGET_ORIGIN) return home;
  // URL normalization can undo the collapse above: "/.//evil" -> "//evil".
  const pathname = parsed.pathname.replace(/^\/{2,}/, "/");
  return TARGET_ORIGIN + pathname + parsed.search;
}

const escapeHtml = (s) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// JSON string literal that is safe inside an inline <script>.
const jsString = (s) =>
  JSON.stringify(s)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

export function createServer() {
  return http.createServer((req, res) => {
    req.resume(); // discard any request body
    const location = buildLocation(req.url);
    // Access log: method and path only, never the query string.
    console.log(`${req.method} ${new URL(location).pathname}`);
    const safe = escapeHtml(location);
    const link = `<a href="${safe}">${safe}</a>`;
    const head = req.method === "HEAD";
    // Health-check fallback. Replit's promotion health check requests the app
    // directly on 127.0.0.1 without X-Forwarded-Proto and has failed on a 301
    // (forum thread replit.discourse.group/t/.../9492). Requests through
    // Replit's proxy carry X-Forwarded-Proto and get the real 301. Trade-off:
    // a client that reaches the app without that header gets a 200 page that
    // forwards by meta refresh and script instead of a 301. The target is the
    // same computed Location, so it cannot leave animosity.app either way.
    if (req.headers["x-forwarded-proto"] === undefined) {
      const body = `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${safe}"><title>Moved</title><p>Animosity has moved to ${link}.</p><script>location.replace(${jsString(location)})</script>\n`;
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
        "Cache-Control": "no-store",
      });
      res.end(head ? undefined : body);
      return;
    }
    const body = `<!doctype html><meta charset="utf-8"><title>Moved</title><p>Animosity has moved to ${link}.</p>\n`;
    res.writeHead(301, {
      Location: location,
      "Cache-Control": CACHE_CONTROL,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": Buffer.byteLength(body),
    });
    res.end(head ? undefined : body);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8080;
  createServer().listen(port, "0.0.0.0", () => {
    console.log(`replit-redirect listening on ${port}, redirecting to ${TARGET_ORIGIN}`);
  });
}
