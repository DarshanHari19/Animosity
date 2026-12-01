// Pure .env loader (no side effects on import). Shell variables win over the file.
// Node's parser can fold the next line into a value when a line ends with
// whitespace (`A= ` above `B=x` gives A="B=x"). Such values are dropped with a
// warning that names only the variable, never the value.
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const FOLDED_LINE = /^(export\s+)?[A-Za-z_][A-Za-z0-9_]*=/;

// Parses .env content with Node's parser. Returns one entry per variable, in
// Node's order (not file order); `folded` marks a value that absorbed the next
// line (the loader ignores those).
export function parseDotEnv(content) {
  return Object.entries(parseEnv(content)).map(([name, value]) => ({
    name,
    value,
    folded: FOLDED_LINE.test(value),
  }));
}

export function loadDotEnv(file, env = process.env, warn = console.warn) {
  let content;
  try { content = readFileSync(file, "utf8"); }
  catch (error) { if (error?.code === "ENOENT") return; throw error; }
  for (const { name, value, folded } of parseDotEnv(content)) {
    if (name in env) continue;
    if (folded) {
      warn(`.env: ${name} looks like it absorbed the next line (trailing whitespace on its line?). Ignoring ${name}; remove the trailing whitespace in .env.`);
      continue;
    }
    env[name] = value;
  }
}
