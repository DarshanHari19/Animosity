import pino from "pino";
import { errSerializer, implicitMessage } from "./err-serializer";

const isProduction = process.env.NODE_ENV === "production";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  serializers: { err: errSerializer },
  hooks: {
    // With no message string, pino sets the top-level `msg` to err.message for logger.error(err) and
    // logger.error({ err }). `msg` does not go through the err serializer, so the raw message would
    // reach the log. implicitMessage gives pino the gated message (or "error") for those calls, so
    // pino never reads err.message itself; every other call is left alone.
    logMethod(args, method) {
      const message = implicitMessage(args);
      if (message !== undefined) (args as unknown[])[1] = message;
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
