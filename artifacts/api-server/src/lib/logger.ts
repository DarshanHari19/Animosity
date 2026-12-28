import pino from "pino";
import { errSerializer, prepareLogArgs } from "./err-serializer";

const isProduction = process.env.NODE_ENV === "production";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  serializers: { err: errSerializer },
  hooks: {
    // With no message string, pino sets the top-level `msg` to err.message for logger.error(err) and
    // logger.error({ err }). `msg` does not go through the err serializer, so the raw message would
    // reach the log. prepareLogArgs gives pino the templated message (or "error") and a copy of the
    // object read once, so pino never reads err.message, err or msg from a getter itself; every other
    // call is left alone.
    logMethod(args, method) {
      method.apply(this, prepareLogArgs(args) as Parameters<typeof method>);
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
