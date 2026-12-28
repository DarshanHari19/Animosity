import "../server/zod-messages"; // zod 3 issue wording for every parse in the server process
import express, { type Express, type ErrorRequestHandler } from "express";
import pino from "pino";
import pinoHttp from "pino-http";
import router from "./routes";
import { errSerializer } from "./lib/err-serializer";
import { logger } from "./lib/logger";
import { securityHeaders } from "./security-headers";
import { mountFrontend } from "./static-site";
import { trustProxyHops } from "./trust-proxy";

const app: Express = express();
app.disable("x-powered-by");
// Trust only the proxy hops in front of the app, not arbitrary client-supplied chains.
// Default 1 (one reverse proxy). Railway's docs do not state a hop count for
// X-Forwarded-For (they document X-Real-IP as the client IP), so TRUST_PROXY_HOPS lets the
// deployer correct it after checking a staging request, without a code change. A wrong count
// breaks per-IP rate limiting: too low keys on the proxy, too high lets clients spoof their IP.
app.set("trust proxy", trustProxyHops(process.env.TRUST_PROXY_HOPS));

// Level by outcome: a 5xx or an attached error is an error, a 4xx (unknown /api paths, rate
// limits, bad bodies) is a warning, everything else is info.
export const requestLogger = pinoHttp({
  logger,
  customLogLevel(_req, res, error) {
    if (error || res.err || res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },
  // pino-http would wrap each serializer in pino-std-serializers' wrapper. For req and res that is
  // what the serializers below expect, so they are wrapped here, the same way. For err it would
  // flatten the whole cause chain into message and stack and drop `cause`, before errSerializer
  // could apply its allowlist (the error, three causes deep, and the message templates), so err is
  // passed through unwrapped.
  wrapSerializers: false,
  serializers: {
    err: errSerializer,
    req: pino.stdSerializers.wrapRequestSerializer((req) => ({
      id: req.id,
      method: req.method,
      url: req.url?.split("?")[0],
    })),
    res: pino.stdSerializers.wrapResponseSerializer((res) => ({
      statusCode: res.statusCode,
    })),
  },
});

app.use(securityHeaders);
app.use(requestLogger);

app.use("/api", router);
// Unknown /api paths stay JSON, never the SPA fallback or an HTML error page.
app.use("/api", (_req, res) => { res.status(404).json({ error: "Not found.", code: "NOT_FOUND" }); });
// Production: serve the built frontend from this process. Skipped when it was not built.
mountFrontend(app);

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error?.type === "entity.parse.failed") {
    res.status(400).json({ error: "Request body must be valid JSON.", code: "INVALID_JSON" });
  } else if (error?.type === "entity.too.large") {
    res.status(413).json({ error: "Request body is too large.", code: "REQUEST_TOO_LARGE" });
  } else {
    // Hand the cause to pino-http so the request's log line carries it. Client errors above are not
    // attached: a bad body is not something to diagnose.
    res.err = error;
    res.status(500).json({ error: "Unexpected server error.", code: "INTERNAL_ERROR" });
  }
};
app.use(errorHandler);

export default app;
