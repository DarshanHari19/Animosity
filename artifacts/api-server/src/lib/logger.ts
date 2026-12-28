import pino from "pino";
import { errSerializer, safeLogMessage } from "./err-serializer";

const isProduction = process.env.NODE_ENV === "production";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  serializers: { err: errSerializer },
  hooks: {
    // With no message string, pino sets the top-level `msg` to err.message for logger.error(err) and
    // logger.error({ err }). `msg` does not go through the err serializer, so the raw message would
    // reach the log. Give pino the scrubbed message instead; leave every other call alone.
    logMethod(args, method) {
      const [first, second] = args as unknown[];
      if (second === undefined) {
        const source = first instanceof Error ? first : (first as { err?: unknown; msg?: unknown } | null)?.err;
        const own = first instanceof Error ? undefined : (first as { msg?: unknown } | null)?.msg;
        if (own === undefined) {
          const message = safeLogMessage(source);
          if (message !== undefined) (args as unknown[])[1] = message;
        }
      }
      method.apply(this, args);
    },
  },
  redact: [
    "req.headers.authorization",
    "req.headers.cookie",
    "res.headers['set-cookie']",
  ],
  ...(isProduction
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: { colorize: true },
        },
      }),
});
