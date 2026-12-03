import { createHash } from "node:crypto";
import type { RequestHandler } from "express";

// Styles: the built CSS @imports Google Fonts (stylesheet from googleapis, files from gstatic).
// Images: favicon/og images are same-origin; data: covers inline SVG backgrounds.
const DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
];

export const CONTENT_SECURITY_POLICY = DIRECTIVES.join("; ");

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  // Sent unconditionally: browsers ignore it over plain http, and behind the Railway proxy
  // req.secure depends on the trust-proxy hop count, which we do not want this to hinge on.
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "X-Frame-Options": "DENY",
};

/** Mounted first, so every response (API, static, SPA fallback, 404, errors) carries the headers. */
export const securityHeaders: RequestHandler = (_req, res, next) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  res.removeHeader("X-Powered-By"); // belt and braces with app.disable("x-powered-by")
  next();
};

const sha256 = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

/**
 * Generated share pages carry one inline <style> and one inline <script> (the redirect). Rather
 * than allow 'unsafe-inline', the policy for those files adds the SHA-256 of exactly those blocks.
 * The pages are build output, never user-controlled.
 */
export function cspForInlineHtml(html: string): string {
  const hashes = (tag: "script" | "style") =>
    [...html.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map((match) => sha256(match[1]!));
  const extend = (directive: string, tag: "script" | "style") => {
    const found = hashes(tag);
    return found.length ? `${directive} ${found.join(" ")}` : directive;
  };
  return DIRECTIVES.map((directive) =>
    directive.startsWith("script-src ") ? extend(directive, "script")
      : directive.startsWith("style-src ") ? extend(directive, "style") : directive).join("; ");
}
