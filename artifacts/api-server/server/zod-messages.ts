import { z } from "zod";

// zod 4 reworded its default issue messages. They reach the public INVALID_REQUEST
// error, narration diagnostics and the corrective retry prompt sent to the model, so
// keep zod 3's English wording (zod/v3 locales/en.ts) for the issues our schemas raise.
// Messages only: what a schema accepts or rejects is unchanged. Messages set by a
// schema (refine, addIssue, new ZodError) win over this map; any issue not handled
// here falls back to zod 4's default. Wherever issues become text, pass them through
// textIssues() below as well.
//
// Accepted differences from zod 3 (acceptance is identical; only the issue list differs):
// - Oversized arrays (GHSA-mrhx-c7xc-m3w5, the reason for the upgrade; keep it). An array
//   longer than its .max() is rejected before its items are parsed, and that issue aborts:
//   it hides the array's own item issues, every refine on it and above it, and its
//   ancestors' length checks. Example: 3 beats where one fact_ids has 4 IDs. zod 3 reported
//   "at least 4" beats, "at most 3" fact_ids and "distinct IDs"; zod 4 reports only the
//   "at most 3". Likewise 8 tool beats ending in "finish" lose the enum error. The
//   corrective retry then names fewer problems at once, which could lower the retry pass
//   rate; only a paid eval can measure that, and running one is the owner's decision.
// - Issue order: an array's size issue now follows its item issues (zod 3 put it first), so
//   withOffendingText may quote a beat where zod 3 quoted the raw model JSON.
// - Mirror matches: z.enum([a.name, b.name]) dedupes, so "Expected 'Lion'" where zod 3 said
//   "Expected 'Lion' | 'Lion'".
// - .datetime() requires seconds ("...T00:00Z" now fails); diagnostics use toISOString().
// - z.number() rejects Infinity even without .finite(); JSON input can't carry Infinity.

/** zod 3's getParsedType names. */
function parsedType(input: unknown): string {
  if (typeof input === "number") return Number.isNaN(input) ? "nan" : "number";
  if (typeof input !== "object") return typeof input;
  if (input === null) return "null";
  if (Array.isArray(input)) return "array";
  const thenable = input as { then?: unknown; catch?: unknown };
  if (typeof thenable.then === "function" && typeof thenable.catch === "function") return "promise";
  if (input instanceof Map) return "map";
  if (input instanceof Set) return "set";
  if (input instanceof Date) return "date";
  return "object";
}

/** zod 3's util.joinValues: strings in single quotes. */
const joinValues = (values: readonly unknown[], separator = " | ") =>
  values.map((value) => typeof value === "string" ? `'${value}'` : String(value)).join(separator);

const required = (input: unknown, otherwise: string) => input === undefined ? "Required" : otherwise;

export function zod3Message(issue: z.core.$ZodRawIssue): string | undefined {
  switch (issue.code) {
    case "invalid_type":
      if (issue.expected === "int") return "Expected integer, received float";
      // zod 4 rejects non-finite numbers as invalid_type; zod 3's .finite() said this.
      if (issue.expected === "number" && typeof issue.input === "number" && !Number.isNaN(issue.input)) {
        return "Number must be finite";
      }
      return required(issue.input,
        `Expected ${issue.expected === "record" ? "object" : issue.expected}, received ${parsedType(issue.input)}`);
    case "invalid_value": {
      // zod 3 split this code into invalid_literal and invalid_enum_value.
      const def = issue.inst?._zod.def;
      const type = def && "type" in def ? def.type : undefined;
      if (type === "literal" && issue.values.length === 1) {
        return `Invalid literal value, expected ${JSON.stringify(issue.values[0])}`;
      }
      if (type !== "enum") return undefined;
      if (typeof issue.input !== "string") {
        return required(issue.input, `Expected ${joinValues(issue.values)}, received ${parsedType(issue.input)}`);
      }
      return `Invalid enum value. Expected ${joinValues(issue.values)}, received '${issue.input}'`;
    }
    case "unrecognized_keys":
      return `Unrecognized key(s) in object: ${joinValues(issue.keys, ", ")}`;
    case "invalid_union": {
      // A discriminated union with no matching discriminator lists its options.
      const options: unknown = issue.options;
      return Array.isArray(options) && options.length
        ? `Invalid discriminator value. Expected ${joinValues(options)}`
        : "Invalid input";
    }
    case "too_small": {
      const { origin, minimum, exact, inclusive } = issue;
      if (origin === "array") return `Array must contain ${exact ? "exactly" : inclusive ? "at least" : "more than"} ${minimum} element(s)`;
      if (origin === "string") return `String must contain ${exact ? "exactly" : inclusive ? "at least" : "over"} ${minimum} character(s)`;
      if (origin === "number") return `Number must be ${exact ? "exactly equal to " : inclusive ? "greater than or equal to " : "greater than "}${minimum}`;
      return undefined;
    }
    case "too_big": {
      const { origin, maximum, exact, inclusive } = issue;
      if (origin === "array") return `Array must contain ${exact ? "exactly" : inclusive ? "at most" : "less than"} ${maximum} element(s)`;
      if (origin === "string") return `String must contain ${exact ? "exactly" : inclusive ? "at most" : "under"} ${maximum} character(s)`;
      if (origin === "number") return `Number must be ${exact ? "exactly" : inclusive ? "less than or equal to" : "less than"} ${maximum}`;
      return undefined;
    }
    case "invalid_format":
      return issue.format === "datetime" ? "Invalid datetime" : undefined;
    default:
      return undefined;
  }
}

z.config({ customError: zod3Message });

const samePath = (a: readonly PropertyKey[], b: readonly PropertyKey[]) =>
  a.length === b.length && a.every((key, index) => key === b[index]);

/**
 * zod 4 still runs length checks on a value that failed its type check (a string where an
 * array belongs, or the reverse), adding e.g. "String must contain at most 7 character(s)".
 * zod 3 stopped at the type error. Drop those size issues so text built from issues matches
 * zod 3. Only removes issues, never adds; the parse result is unchanged.
 */
export function textIssues<T extends { code: string; path: readonly PropertyKey[] }>(issues: readonly T[]): T[] {
  const wrongType = issues.filter((issue) => issue.code === "invalid_type").map((issue) => issue.path);
  return issues.filter((issue) => (issue.code !== "too_small" && issue.code !== "too_big") ||
    !wrongType.some((path) => samePath(path, issue.path)));
}
