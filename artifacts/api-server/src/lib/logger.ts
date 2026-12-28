import pino from "pino";
import { errSerializer, prepareLogArgs } from "./err-serializer";

const isProduction = process.env.NODE_ENV === "production";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  serializers: { err: errSerializer },
  hooks: {
    // With no message string, pino sets the top-level `msg` to err.message for logger.error(err) and
    // logger.error({ err }). `msg` does not go through the err serializer, so the raw message would
    // reach the log. prepareLogArgs (see lib/err-serializer.ts) therefore:
    //   - hands an error as the first argument to pino as { err: error }, with or without a message
    //     argument, and gives it the templated message (or "error") as msg when there is none, so pino
    //     never reads err.message or takes the error for a request. An error is an Error, a cross-realm
    //     one, anything with an Error toString tag, or any object with an own `message` or `stack` key;
    //   - copies any other object once, so a getter for err or msg is read once, and gives pino the copy;
    //   - leaves a call with no object alone.
    // Warning: logger.info({ message: "...", other }) is taken for an error. Only the error stub and
    // msg "error" are logged and the other keys are dropped. Log a plain object without a `message`
    // key, or pass the error as `err`.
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
