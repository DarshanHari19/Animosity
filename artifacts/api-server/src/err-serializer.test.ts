import assert from "node:assert/strict";
import { test } from "node:test";
import pino from "pino";
import { errSerializer, redactLines, redactStack, safeLogMessage } from "./lib/err-serializer";

// Every value here is obviously fake.
const FAKE_PG = "postgres://u:p@host/db";
const MARK = "[redacted: possible secret]";
const NO_LIMIT = 10_000_000;
const LINE_SEPARATOR = String.fromCharCode(0x2028);

class UpstreamError extends Error {
  config = { headers: { authorization: "Bearer test-not-a-secret" } };
  connectionString = FAKE_PG;
  response = { data: "response-body-marker" };
  query = "select-marker";
  parameters = ["param-marker"];
  detail = "detail-marker";
  where = "where-marker";
  code: unknown = "ECONNREFUSED";
}

function out(value: unknown): Record<string, unknown> {
  return errSerializer(value) as Record<string, unknown>;
}

test("errSerializer: keeps only the allowlisted keys of an Error", () => {
  const error = new UpstreamError("upstream failed");
  const result = out(error);
  assert.deepEqual(Object.keys(result), ["type", "message", "code", "stack"]);
  assert.equal(result["type"], "UpstreamError");
  assert.equal(result["message"], "upstream failed");
  assert.equal(result["code"], "ECONNREFUSED");
  assert.equal(typeof result["stack"], "string");
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|u:p@host|response-body-marker|select-marker|param-marker|detail-marker|where-marker/);
});

test("errSerializer: code is kept only as a string or number", () => {
  const withCode = (code: unknown) => { const e = new UpstreamError("x"); e.code = code; return out(e); };
  assert.equal(withCode(42)["code"], 42);
  assert.ok(!("code" in withCode({ nested: "object" })));
  assert.ok(!("code" in withCode(undefined)));
  assert.ok(!("code" in withCode(null)));
});

// ---------------------------------------------------------------------------------------------
// A URL with credentials redacts the whole field, however the credentials are split
// ---------------------------------------------------------------------------------------------

test("redactLines: a non-file :// followed by an @ anywhere later redacts the whole field", () => {
  assert.equal(redactLines("first line\nconnect to https://user:fakepw@host.example.test/x failed\nlast line", NO_LIMIT), MARK);
  assert.equal(redactLines("fetch https://host.example.test/ok, mail someone@example.test", NO_LIMIT), MARK);
});

test("redactLines: credentials split by a line break, or by several, redact the whole field", () => {
  const cases = [
    "https://user:fake\npw@host.example.test/x",
    "https://user:fake\r\npw@host.example.test/x",
    "https://user:fake\rpw@host.example.test/x",
    `https://user:fake${LINE_SEPARATOR}pw@host.example.test/x`,
    "https://user:fa\nke\npw\nmore\nlines@host.example.test/x",
    "https://user:p@ss\nword",
    "https://user:fake\n\n\n\n\n\n\n\npw@host.example.test/x",
    "postgres://user:fake\npw@host.example.test/db",
    "amqp://:fakepw\n@host",
  ];
  for (const text of cases) {
    assert.equal(redactLines(`ok before\n${text}\nok after`, NO_LIMIT), MARK, JSON.stringify(text));
  }
});

test("redactLines: a file:// URL with an @ later is not credentials", () => {
  const text = "Cannot find module 'file:///app/node_modules/.pnpm/@anthropic-ai+sdk@0.1.0/node_modules/@anthropic-ai/sdk/index.js'";
  assert.equal(redactLines(text, NO_LIMIT), text);
});

test("redactLines: a URL without an @ is kept, with the lines around it", () => {
  assert.equal(redactLines("see https://api.example.test/docs\nnext line", NO_LIMIT), "see https://api.example.test/docs\nnext line");
});

test("redactLines: a cut that falls right after a line break still redacts the URL line before it", () => {
  // The text is cut to four times the cap before anything else. Here the cut is right after the
  // line break that follows the start of a URL; the credentials' @ is on the next line, cut away.
  // Earlier lines shrink when redacted, so the end of the cut text can be seen in the output.
  const shrinking = ("sk-" + "a".repeat(200) + "\n").repeat(36); // 7344 characters
  const text = shrinking + "x".repeat(8000 - 16 - shrinking.length) + "https://u:fakep\n" + "w@host.example.test/db";
  const result = redactLines(text, 2000);
  assert.ok(result.length > 1000 && result.length < 2000, `${result.length}`);
  assert.doesNotMatch(result, /fake|https|u:f|x{5}/);
  assert.ok(result.endsWith(`${MARK}\n`), JSON.stringify(result.slice(-60)));
});

// ---------------------------------------------------------------------------------------------
// Line markers: strong (unconditional) and weak (name followed by : or =)
// ---------------------------------------------------------------------------------------------

test("redactLines: a line with a marker is replaced whole, other lines are kept", () => {
  assert.equal(redactLines("first line\nsent Bearer fakekey123456 to the api\nlast line", NO_LIMIT), `first line\n${MARK}\nlast line`);
});

test("redactLines: each strong marker redacts its line, in any case", () => {
  const strong = [
    "postgres://host.example.test/db", "postgresql+asyncpg://host.example.test/db", "mongodb+srv://host.example.test/db",
    "MONGODB://host.example.test", "redis://host.example.test", "rediss://host.example.test", "mysql://host.example.test",
    "amqp://host.example.test", "amqps://host.example.test",
    "Bearer fakekey123456", "bearer\tfakekey", "Basic ZmFrZXVzZXI6ZmFrZXB3", "Authorization: x", "authorization=x", "Authorization : x",
    "api-key", "api_key", "apikey", "x-api-key", "private key", "PRIVATE_KEY", "-----BEGIN RSA PRIVATE KEY-----",
    "sk-fakekey123", "sk-ant-api03-fake-key-123456",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.fakesig",
    "ghp_fakefakefakefake", "gho_fakefakefakefake", "ghu_fakefakefakefake", "ghs_fakefakefakefake", "ghr_fakefakefakefake",
    "Set-Cookie: a=b", "Cookie: a=b", "set-cookie : a=b",
    "https://host.example.test/x?key=fakekey", "https://host.example.test/x?sig=fakesig", "https://host.example.test/x?X-Amz-Signature=fakesig",
    "https://host.example.test/x?a=1&auth=fake", "https://host.example.test/x?access_key=fake", "https://host.example.test/x?access_token=fake",
    "https://host.example.test/x?token=fake", "https://host.example.test/x?password=fake", "https://host.example.test/x?pw=fake",
    "https://host.example.test/x?signature=fake",
  ];
  for (const line of strong) assert.equal(redactLines(`before ${line} after`, NO_LIMIT), MARK, line);
});

test("redactLines: a weak marker redacts its line only in name: value or name=value form", () => {
  const weak = [
    "token: fake", "token=fake", '{"token":"fake"}', "secret=x", "password: x", "passwd=x", "pwd=x", "pass=x", "passphrase=x",
    "access_token=x", "refresh_token: x", "client_secret=x", "PASSWORD = x", "{'secret' : 'x'}", '{"password":"fake pw"}',
    '{"password":"fake,pw"}', '{"password":"fake&pw"}',
  ];
  for (const line of weak) assert.equal(redactLines(`before ${line} after`, NO_LIMIT), MARK, line);
});

test("redactLines: ordinary messages that only mention a keyword are kept", () => {
  const ordinary = [
    `Unexpected token '<', "<!DOCTYPE "... is not valid JSON`,
    "prompt is too long: 250000 tokens > 200000 maximum",
    'password authentication failed for user "x"',
    "Cannot read properties of undefined (reading 'token')",
    "invalid token",
    "task-1 failed",
    "Tokenizer exceeded budget",
    "max_tokens: 4096 is too large",
    "connect ECONNREFUSED 127.0.0.1:5432",
    "Unexpected end of JSON input",
    "https://api.example.test:8443/v1/path",
    "mail me at someone@example.test",
    'relation "fights" does not exist',
    "Authorization failed",
    "the cookie banner",
    "plain message",
    "",
  ];
  for (const text of ordinary) assert.equal(redactLines(text, NO_LIMIT), text, text);
});

test("redactLines: a PEM private key block is redacted line by line, up to its END line", () => {
  const block = "before\n-----BEGIN PRIVATE KEY-----\nMIIfakefakefake\nabcfakefake\n-----END PRIVATE KEY-----\nafter";
  assert.equal(redactLines(block, NO_LIMIT), `before\n${MARK}\n${MARK}\n${MARK}\n${MARK}\nafter`);
  assert.equal(redactLines("-----BEGIN RSA PRIVATE KEY-----\nMIIfakefakefake", NO_LIMIT), `${MARK}\n${MARK}`);
});

// ---------------------------------------------------------------------------------------------
// Every secret shape reported so far, in every field that is kept
// ---------------------------------------------------------------------------------------------

const LEAKY = [
  "https://:fakepw@host.example.test/x",
  "amqp://:fakepw@host.example.test",
  "https://user:fake'pw@host.example.test/x",
  "postgres://user:fake)pw@host.example.test/db",
  "postgres://user:fake pw@host.example.test/db",
  "postgres://user:fakepw@[::1]:5432/db?sslmode=require&password=fakepw-query",
  "postgresql://user:fakepw@[2001:db8::1]:5432/db?options=-c%20search_path%3Dfakepw",
  "redis://:fakepw@[::1]:6379/0",
  '{"password":"fake pw"}',
  '{"password":"fake,pw"}',
  '{"password":"fake&pw"}',
  '{"x-api-key":"fake key"}',
  '{"a":"https://host.example.test/x","b":"postgres://user:fakepw@host.example.test/db"}',
  "postgres://user:fake\tpw@host.example.test/db",
  "https://user:fake\tpw@host.example.test/x",
  "https://user:fake\npw@host.example.test/x",
  "postgres://user:fake\r\npw@host.example.test/db",
  "sk-fakekey123",
  "Bearer fakekey123456",
  "https://host.example.test/x?key=fakekey",
  "https://host.example.test/x?sig=fakesig",
  "https://host.example.test/x?X-Amz-Signature=fakesig",
  "pass=fakepw",
  "Basic ZmFrZXVzZXI6ZmFrZXB3",
  "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.fakesig",
  "ghp_fakefakefakefake",
  "-----BEGIN PRIVATE KEY-----\nMIIfakefakefake\n-----END PRIVATE KEY-----",
];
const LEAK_MARKER = /fake|pw@|::1|2001:db8/;

test("errSerializer: no secret shape leaks through message, stack, code, type, syscall, address or cause", () => {
  for (const secret of LEAKY) {
    class Named extends Error {}
    Object.defineProperty(Named, "name", { value: secret });
    const error = Object.assign(new Named(`message ${secret}`, { cause: new Named(`cause ${secret}`) }), { syscall: secret, address: secret });
    error.stack = `Error: message ${secret}\n    at somewhere (file:///app.ts:1:1)`;
    Object.defineProperty(error, "code", { value: secret, enumerable: true });
    const raw = JSON.stringify(out(error));
    assert.doesNotMatch(raw, LEAK_MARKER, JSON.stringify(secret));
  }
});

test("errSerializer: a redacted type, code, syscall or address is the marker", () => {
  const error = Object.assign(new Error("x"), { code: "postgres://user:fakepw@host/db", syscall: "token=fakepw", address: "Bearer fakekey123456" });
  const result = out(error);
  assert.equal(result["code"], MARK);
  assert.equal(result["syscall"], MARK);
  assert.equal(result["address"], MARK);
  assert.equal(out({ type: "postgres://user:fakepw@host/db", message: "m" })["type"], MARK);
});

// ---------------------------------------------------------------------------------------------
// The stack: its header is rebuilt, frames are recognised strictly
// ---------------------------------------------------------------------------------------------

const REAL_FRAMES = [
  "    at refreshToken (file:///app/src/auth.ts:10:5)",
  "    at Anthropic.makeRequest (file:///app/node_modules/.pnpm/@anthropic-ai+sdk@0.1.0/node_modules/@anthropic-ai/sdk/index.js:1:1)",
  "    at file:///app/node_modules/.pnpm/pg@8.11.0/node_modules/pg/lib/client.js:20:9",
  "    at new Promise (<anonymous>)",
  "    at Array.map (native)",
  "    at async Promise.all (index 0)",
  "    at processTicksAndRejections (node:internal/process/task_queues:95:5)",
];

test("errSerializer: a stack keeps its frames, including node_modules paths with an @ in them", () => {
  const error = new Error("boom");
  error.stack = ["Error: boom", ...REAL_FRAMES].join("\n");
  assert.equal(out(error)["stack"], ["Error: boom", ...REAL_FRAMES].join("\n"));
});

test("errSerializer: the stack header is rebuilt from the type and the redacted message", () => {
  const error = new UpstreamError("failed password=fakepw");
  const stack = out(error)["stack"] as string;
  assert.equal(stack.split("\n")[0], `UpstreamError: ${MARK}`);
  assert.doesNotMatch(stack, /fakepw/);
  assert.match(stack, /\n {4}at /, "the frames after the header are kept");
});

test("errSerializer: a message of several lines replaces that many header lines of the stack", () => {
  const error = new Error("line one\nline two token=fakepw\nline three");
  error.stack = ["Error: line one", "line two token=fakepw", "line three", ...REAL_FRAMES].join("\n");
  const stack = out(error)["stack"] as string;
  assert.equal(stack, ["Error: line one", MARK, "line three", ...REAL_FRAMES].join("\n"));
});

test("errSerializer: a frame holding a URL with credentials, or a database scheme, is redacted", () => {
  const error = new Error("boom");
  error.stack = [
    "Error: boom",
    "    at fetchIt (https://user:fakepw@host.example.test/app.js:1:1)",
    "    at paren (https://user:fake)pw@host.example.test/app.js:1:1)",
    "    at slash (https://user:fake/pw@host.example.test/app.js:1:1)",
    "    at connect (postgres://host.example.test/db:2:2)",
    "    at ok (file:///app/src/ok.ts:3:3)",
  ].join("\n");
  assert.equal(out(error)["stack"], ["Error: boom", MARK, MARK, MARK, MARK, "    at ok (file:///app/src/ok.ts:3:3)"].join("\n"));
});

test("errSerializer: a line that is not strictly frame-shaped gets the normal rules, not the frame rules", () => {
  const error = new Error("boom");
  error.stack = ["Error: boom", "    at password=fakepw", "    at Bearer fakekey123456", "    at token (file:///app.ts)", REAL_FRAMES[0]!].join("\n");
  assert.equal(out(error)["stack"], ["Error: boom", MARK, MARK, "    at token (file:///app.ts)", REAL_FRAMES[0]!].join("\n"));
});

test("errSerializer: a frame-shaped line smuggled into a message does not survive, in the error, its cause or an aggregate entry", () => {
  const smuggled = "failed\n    at Bearer fakekey123456 (file:///app.ts:1:1)";
  const results = [
    out(new Error(smuggled)),
    out(new Error("top", { cause: new Error(smuggled) })),
    out(new AggregateError([new Error(smuggled)], "all failed")),
  ];
  for (const result of results) assert.doesNotMatch(JSON.stringify(result), /fakekey/);
  const message = results[0]!["message"];
  assert.equal(message, `failed\n${MARK}`);
  assert.equal((results[0]!["stack"] as string).split("\n").slice(0, 2).join("\n"), `Error: failed\n${MARK}`);
});

test("errSerializer: header lines that the message does not account for get the normal rules", () => {
  // The stack was built from another message, so its header is longer than the message says.
  let reads = 0;
  const error = new Error("x");
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "first read" : "later\nline two password=fakepw"; } });
  assert.doesNotMatch(JSON.stringify(out(error)), /fakepw/);
});

// ---------------------------------------------------------------------------------------------
// Caps and the cut
// ---------------------------------------------------------------------------------------------

test("errSerializer: caps message at 2000 and stack at 4000 characters", () => {
  const error = new Error("m".repeat(10_000));
  error.stack = ["Error: " + "m".repeat(10_000), ...Array.from({ length: 1000 }, () => "    at f (file:///app.ts:1:1)")].join("\n");
  const result = out(error);
  assert.equal((result["message"] as string).length, 2000);
  assert.equal((result["stack"] as string).length, 4000);
});

test("errSerializer: a marker inside the 4x window redacts its line even past the cap", () => {
  const result = out(new Error("m".repeat(2500) + " password=fakepw"));
  assert.equal(result["message"], MARK);
});

test("errSerializer: text beyond four times the cap is never looked at, and never shown", () => {
  const result = out(new Error("m".repeat(9000) + " password=fakepw"));
  assert.equal(result["message"], "m".repeat(2000));
});

test("errSerializer: a secret cut by the 4x window leaves no secret and no prefix of one", () => {
  // The secret sits so that the cut falls after 0, 1, 2 ... all of its characters. Earlier lines
  // shrink when redacted, so the end of the cut text is inside the 2000-character output.
  const shrinking = ("sk-" + "a".repeat(200) + "\n").repeat(36); // 7344 characters
  const secrets = [
    "https://user:fakepw@host.example.test/db",
    "postgres://user:fakepw@host.example.test/db",
    "password=fakepw",
    "sk-fakekey123456",
    "Authorization: Bearer fakekey123456",
    '{"x-api-key":"fakekey 123456"}',
    '{"password":"fake,pw"}',
  ];
  for (const secret of secrets) {
    for (let kept = 0; kept <= secret.length; kept++) {
      const pad = 8000 - kept - shrinking.length;
      const text = shrinking + "x".repeat(pad) + secret + "y".repeat(20);
      const message = redactLines(text, 2000);
      // Once the cut text holds the secret's @, the whole field is redacted; before that the lines are.
      assert.ok(message === MARK || (message.length > 1000 && message.length <= 2000), `${secret} cut after ${kept}: ${message.length}`);
      assert.doesNotMatch(message, /fake|user|pw/i, `${secret} cut after ${kept} characters`);
    }
  }
});

test("errSerializer: ghp_ and JWT secrets cut at every position leave no part of the token once its prefix is visible", () => {
  // From the prefix on (ghp_ is 4 characters, eyJ is 3) the cut line must be redacted; before it,
  // there is nothing of the secret to see. The earlier check looked for "fake", which a JWT's first
  // characters do not contain, so it is checked here by what the line ends with.
  const shrinking = ("sk-" + "a".repeat(200) + "\n").repeat(36);
  const secrets: Array<[string, number]> = [
    ["ghp_fakefakefakefake", 4],
    ["gho_fakefakefakefake", 4],
    ["eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.fakesig", 3],
  ];
  for (const [secret, prefixLength] of secrets) {
    for (let kept = 0; kept <= secret.length; kept++) {
      const text = shrinking + "x".repeat(8000 - kept - shrinking.length) + secret + "y".repeat(20);
      const message = redactLines(text, 2000);
      if (kept >= prefixLength) assert.ok(message.endsWith(MARK), `${secret} cut after ${kept}: ...${JSON.stringify(message.slice(-30))}`);
      else assert.ok(message.length <= 2000, `${secret} cut after ${kept}`);
    }
  }
});

test("errSerializer: a cut line that ends in the start of any marker or name is redacted", () => {
  const shrinking = ("sk-" + "a".repeat(200) + "\n").repeat(36);
  const stubs = [
    "ghp_", "ghp_fake", "gho_", "ghu_", "ghs_", "ghr_", "eyJ", "eyJhbGci", "bearer", "Bearer", "basic", "Basic", "-----BEGIN", "-----BEGIN PRIV",
    "sk-", "sk-fa", "x-api-key", "authorization", "Authorization", "api-key", "api_key", "apikey",
    "token", "secret", "password", "passwd", "pwd", "pass", "passphrase", "access_token", "refresh_token", "client_secret",
    "://", ":", "=",
  ];
  for (const stub of stubs) {
    const text = shrinking + "x".repeat(8000 - stub.length - shrinking.length) + stub + "yyyy";
    const message = redactLines(text, 2000);
    assert.ok(message.endsWith(MARK), `${stub}: ...${JSON.stringify(message.slice(-30))}`);
  }
  // A cut line that holds none of them is kept.
  const plain = shrinking + "x".repeat(8000 - 10 - shrinking.length) + "just words";
  assert.ok(redactLines(plain, 2000).endsWith("x".repeat(100) + "just words"));
});

test("errSerializer: a cut can leave a stub of sk-, a colon or an equals sign, and the boundary line is still redacted", () => {
  const shrinking = ("sk-" + "a".repeat(200) + "\n").repeat(36);
  for (const [tail, kept] of [["sk-fakekey123456", 3], ["https://user:fakepw@host", 9], ["=fakepw", 1]] as const) {
    const text = shrinking + "x".repeat(8000 - kept - shrinking.length) + tail;
    assert.ok(redactLines(text, 2000).endsWith(MARK), tail);
  }
});

test("errSerializer: a cut that removes the marker itself leaves nothing from the secret", () => {
  const shrinking = ("sk-" + "a".repeat(200) + "\n").repeat(36);
  // "pas" is not a marker and holds nothing; "pass" is the start of one (password, passwd, passphrase), so it goes.
  const cutAt = (kept: number) => redactLines(shrinking + "x".repeat(8000 - kept - shrinking.length) + "password=fakepw".slice(0, kept) + "word=fakepw", 2000);
  assert.ok(cutAt(3).endsWith("x".repeat(100) + "pas"), cutAt(3).slice(-30));
  assert.ok(cutAt(4).endsWith(MARK));
  assert.doesNotMatch(cutAt(3), /fake|word/);
});

// ---------------------------------------------------------------------------------------------
// Scaling
// ---------------------------------------------------------------------------------------------

function perRun(run: (input: string) => unknown, input: string, iterations: number): number {
  const samples: number[] = [];
  for (let sample = 0; sample < 5; sample++) {
    const started = performance.now();
    for (let i = 0; i < iterations; i++) run(input);
    samples.push((performance.now() - started) / iterations);
  }
  return samples.sort((a, b) => a - b)[2]!;
}

test("redactLines and redactStack: the cost scales linearly (16 KB takes about 8 times 2 KB, not 64 times)", () => {
  const fill = (unit: string, size: number) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
  const units: Record<string, string> = {
    dots: "a.",
    schemes: "http://",
    databases: "postgres://",
    databasesWithAt: "postgres://u:p w@",
    schemeColons: "://",
    fileSchemes: "file:///a.js ",
    plusSchemes: "postgres+",
    ats: "@",
    lines: "a\n",
    urlLines: "http://a\n",
    urlLinesWithAt: "http://a\nb@\n",
    crlf: "a\r\n",
    frames: "    at f (file:///a.js:1:1)\n",
    framesWithUrls: "    at f (https://a:b/c.js:1:1)\n",
    bearer: "Bearer ",
    bearerSpaces: "bearer       ",
    basic: "basic ",
    keywords: "password=",
    quotedKeywords: 'password="',
    weakNames: "token  ",
    headers: "authorization:",
    keys: "sk-",
    shortKeys: "sk-abcdefg ",
    jwtDashes: "eyJ-",
    jwts: "eyJ",
    jwtRuns: "eyJabcdefghij",
    github: "ghp_abc ",
    pem: "-----BEGIN ",
    pemLines: "-----BEGIN PRIVATE KEY-----\nabc\n",
    queries: "http://a?x=1&k ",
    cookies: "cookie ",
    tabs: "token\t",
    urlsPerRun: "http://a ",
    mixed: "https://u:p@[::1]/?password=x&token=y Bearer sk-aaaaaaaaaa\n",
  };
  const runs: Array<[string, (input: string) => unknown]> = [
    ["redactLines", (input) => redactLines(input, NO_LIMIT)],
    ["redactStack", (input) => redactStack(input, "Error", "x", "x")],
  ];
  for (const [, run] of runs) run(fill("http://u:p@h password=x\n", 4096)); // let the JIT settle first
  for (const [runName, run] of runs) {
    for (const [name, unit] of Object.entries(units)) {
      const small = perRun(run, fill(unit, 2 * 1024), 100);
      const large = perRun(run, fill(unit, 16 * 1024), 100);
      // Linear is about 8, a quadratic rule about 64. 20 leaves room for timer noise on a busy machine.
      assert.ok(large / small < 20, `${runName} ${name}: 2 KB ${small.toFixed(4)} ms, 16 KB ${large.toFixed(4)} ms, ratio ${(large / small).toFixed(1)}`);
      // And a loose ceiling, so a uniformly slow rule cannot pass on the ratio alone.
      assert.ok(large < 100, `${runName} ${name}: 16 KB took ${large.toFixed(2)} ms`);
    }
  }
});

// ---------------------------------------------------------------------------------------------
// The rest of the allowlist
// ---------------------------------------------------------------------------------------------

test("errSerializer: type is capped at 200 characters", () => {
  assert.equal((out({ type: "T".repeat(5000), message: "m" })["type"] as string).length, 200);
});

test("errSerializer: follows cause three levels deep with the same allowlist, and stops", () => {
  const level4 = new Error("level4-marker");
  const level3 = new UpstreamError("level3 failed postgres://u:p@host/db", { cause: level4 });
  const level2 = new UpstreamError("level2 failed", { cause: level3 });
  const level1 = new UpstreamError("level1 failed", { cause: level2 });
  const top = new UpstreamError("top failed", { cause: level1 });
  const result = out(top);
  const c1 = result["cause"] as Record<string, unknown>;
  const c2 = c1["cause"] as Record<string, unknown>;
  const c3 = c2["cause"] as Record<string, unknown>;
  assert.equal(c1["message"], "level1 failed");
  assert.equal(c2["message"], "level2 failed");
  assert.equal(c3["message"], MARK);
  for (const level of [c1, c2, c3]) assert.deepEqual(Object.keys(level).filter((k) => k !== "cause"), ["type", "message", "code", "stack"]);
  assert.ok(!("cause" in c3), "the fourth cause is dropped");
  assert.doesNotMatch(JSON.stringify(result), /level4-marker|test-not-a-secret|u:p@host/);
});

test("errSerializer: a cause cycle terminates", () => {
  const a = new Error("a");
  const b = new Error("b", { cause: a });
  a.cause = b;
  const first = out(a)["cause"] as Record<string, unknown>;
  assert.equal(first["message"], "b");
  assert.ok(!("cause" in first), "the cycle back to a is cut");
  const self = new Error("self");
  self.cause = self;
  assert.ok(!("cause" in out(self)));
});

test("errSerializer: also keeps status, statusCode, errno, syscall, address and port", () => {
  const error = Object.assign(new Error("connect ECONNREFUSED"), {
    code: "ECONNREFUSED", errno: -61, syscall: "connect", address: "127.0.0.1", port: 5432, status: 502, statusCode: 502,
    config: { url: "config-marker" }, headers: { a: "headers-marker" }, request: "request-marker", response: "response-marker",
    detail: "detail-marker", params: "params-marker", query: "query-marker",
  });
  const result = out(error);
  assert.deepEqual(Object.keys(result), ["type", "message", "code", "status", "statusCode", "errno", "syscall", "address", "port", "stack"]);
  assert.equal(result["errno"], -61);
  assert.equal(result["syscall"], "connect");
  assert.equal(result["address"], "127.0.0.1");
  assert.equal(result["port"], 5432);
  assert.equal(result["status"], 502);
  assert.doesNotMatch(JSON.stringify(result), /marker/);
});

test("errSerializer: those extra fields keep their types, and strings are capped", () => {
  const error = Object.assign(new Error("x"), { errno: "not-a-number", port: "5432", status: "502", syscall: "s".repeat(1000) });
  const result = out(error);
  assert.ok(!("errno" in result) && !("port" in result) && !("status" in result));
  assert.equal((result["syscall"] as string).length, 200);
});

test("errSerializer: an AggregateError keeps its first three errors, allowlisted the same way", () => {
  const inner = (n: number) => new UpstreamError(`inner ${n} postgres://u:p@host/db`);
  const aggregate = new AggregateError([inner(1), inner(2), inner(3), inner(4)], "all failed");
  const result = out(aggregate);
  const errors = result["errors"] as Array<Record<string, unknown>>;
  assert.equal(errors.length, 3);
  assert.deepEqual(errors.map((e) => e["message"]), [MARK, MARK, MARK]);
  assert.deepEqual(Object.keys(errors[0]!), ["type", "message", "code", "stack"]);
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|u:p@host|inner 4/);
});

test("errSerializer: an errors array is read only on a real AggregateError", () => {
  const ordinary = Object.assign(new Error("ordinary"), { errors: [new Error("errors-marker")] });
  assert.ok(!("errors" in out(ordinary)));
  assert.doesNotMatch(JSON.stringify(out(ordinary)), /errors-marker/);
  const shaped = { type: "Shaped", message: "m", errors: [{ message: "errors-marker" }] };
  assert.ok(!("errors" in out(shaped)));
});

test("errSerializer: an AggregateError entry that throws when read is skipped, the others are kept", () => {
  const entries: unknown[] = [new Error("first"), new Error("second"), new Error("third")];
  Object.defineProperty(entries, 1, { get() { throw new Error("index getter boom"); } });
  const aggregate = new AggregateError([], "all failed");
  Object.defineProperty(aggregate, "errors", { value: entries });
  const errors = out(aggregate)["errors"] as Array<Record<string, unknown>>;
  assert.deepEqual(errors.map((e) => e["message"]), ["first", "third"]);
  const hostile = new AggregateError([], "hostile");
  Object.defineProperty(hostile, "errors", { get() { throw new Error("errors getter boom"); } });
  assert.ok(!("errors" in out(hostile)));
});

test("errSerializer: a wide, deep tree is bounded", () => {
  const leaf = () => new AggregateError([new Error("l1"), new Error("l2"), new Error("l3")], "leaf");
  const mid = () => new AggregateError([leaf(), leaf(), leaf()], "mid", { cause: leaf() });
  const top = new AggregateError([mid(), mid(), mid()], "top", { cause: mid() });
  const text = JSON.stringify(out(top));
  assert.ok(text.length < 60_000, `${text.length} characters`);
});

test("errSerializer: a cause that is not an Error is reduced to a redacted string message", () => {
  const error = new Error("top", { cause: "stringy postgres://u:p@host/db cause" });
  const cause = out(error)["cause"] as Record<string, unknown>;
  assert.equal(cause["message"], MARK);
  assert.deepEqual(Object.keys(cause).sort(), ["message", "type"]);
});

test("errSerializer: an error without cause has no cause key", () => {
  assert.ok(!("cause" in out(new Error("plain"))));
});

test("errSerializer: a thrown non-Error value is logged as a redacted message", () => {
  const result = out("failed postgres://u:p@host/db");
  assert.equal(result["message"], MARK);
  assert.equal(result["type"], "string");
  assert.equal(errSerializer(undefined), undefined);
  assert.equal(errSerializer(null), null);
});

test("errSerializer: a getter that throws does not break logging", () => {
  const error = new Error("fine");
  Object.defineProperty(error, "code", { get() { throw new Error("boom"); }, enumerable: true });
  assert.equal(out(error)["message"], "fine");
});

test("errSerializer: an error-shaped plain object is allowlisted the same way", () => {
  const shaped = { type: "ProviderError", message: "failed postgresql://user:pw@host:5432/db", code: 429, headers: { authorization: "Bearer test-not-a-secret" }, cause: { message: "inner", config: "config-marker" } };
  const result = out(shaped);
  assert.deepEqual(Object.keys(result), ["type", "message", "code", "cause"]);
  assert.equal(result["type"], "ProviderError");
  assert.equal(result["message"], MARK);
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|user:pw|config-marker/);
});

test("errSerializer: a function with a message property is allowlisted like any other error-shaped value", () => {
  const fn = Object.assign(function failing() {}, { message: "failed password=fakepw", config: "config-marker" });
  const result = out(fn);
  assert.equal(result["type"], "Function");
  assert.equal(result["message"], MARK);
  assert.doesNotMatch(JSON.stringify(result), /fakepw|config-marker/);
});

// ---------------------------------------------------------------------------------------------
// A message that is not a string, and the message read for the top-level msg
// ---------------------------------------------------------------------------------------------

test("errSerializer: a string message stays, a number or boolean goes through String(), anything else is replaced", () => {
  const withMessage = (message: unknown) => out(Object.assign(new Error("x"), { message }))["message"];
  assert.equal(withMessage("text"), "text");
  assert.equal(withMessage(404), "404");
  assert.equal(withMessage(false), "false");
  assert.equal(withMessage({ config: { headers: { authorization: "Bearer test-not-a-secret" } } }), "[non-string message]");
  assert.equal(withMessage(["a", "b"]), "[non-string message]");
  assert.equal(withMessage(null), "[non-string message]");
  assert.equal(withMessage(Symbol("s")), "[non-string message]");
  assert.equal(withMessage(() => "fn"), "[non-string message]");
  const result = out(Object.assign(new Error("x"), { message: { config: { headers: { authorization: "Bearer test-not-a-secret" } } } }));
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret/);
});

test("errSerializer: the serializer reads the message getter once for its own use", () => {
  let reads = 0;
  const error = new Error("x");
  // V8 builds error.stack lazily and reads the message getter again while it does, which is not ours
  // to control; a plain stack keeps this count to the serializer's own read. The getter is read once
  // per consumer (the serializer, the msg hook in lib/logger.ts, V8's stack), not once per log call.
  error.stack = "Error: x\n    at f (file:///app.ts:1:1)";
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "first read" : "second read password=fakepw"; } });
  const result = out(error);
  assert.equal(reads, 1);
  assert.equal(result["message"], "first read");
  assert.doesNotMatch(JSON.stringify(result), /fakepw/);
});

test("errSerializer: a stack that V8 builds from a shifting message getter is still redacted", () => {
  let reads = 0;
  const error = new Error("x");
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "first read" : "later read password=fakepw"; } });
  assert.doesNotMatch(JSON.stringify(out(error)), /fakepw/);
});

test("safeLogMessage: a string, number or boolean message is returned as a redacted string", () => {
  assert.equal(safeLogMessage(new Error("plain")), "plain");
  assert.equal(safeLogMessage(new Error("connect failed postgres://u:p@host/db")), MARK);
  assert.equal(safeLogMessage(Object.assign(new Error("x"), { message: 7 })), "7");
  assert.equal(safeLogMessage(new Error("")), "");
});

test("safeLogMessage: an object message is replaced, so config and headers cannot reach msg", () => {
  const error = Object.assign(new Error("x"), { message: { config: { headers: { authorization: "Bearer test-not-a-secret" } } } });
  assert.equal(safeLogMessage(error), "[non-string message]");
});

test("safeLogMessage: it reads the getter once, and a getter that throws gives an empty string", () => {
  let reads = 0;
  const error = new Error("x");
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "first read" : "second read password=fakepw"; } });
  assert.equal(safeLogMessage(error), "first read");
  assert.equal(reads, 1);
  const throwing = new Error("x");
  Object.defineProperty(throwing, "message", { get() { throw new Error("getter boom"); } });
  assert.equal(safeLogMessage(throwing), "");
});

test("safeLogMessage: it reads message from a function, and from a Proxy whose has trap says there is none", () => {
  const fn = Object.assign(function failing() {}, { message: "failed password=fakepw" });
  assert.equal(safeLogMessage(fn), MARK);
  const proxy = new Proxy({}, { has: () => false, get: (_target, key) => (key === "message" ? "failed password=fakepw" : undefined) });
  assert.equal("message" in proxy, false);
  assert.equal(safeLogMessage(proxy), MARK);
});

test("safeLogMessage: it returns undefined only when the read gives undefined", () => {
  assert.equal(safeLogMessage({}), undefined);
  assert.equal(safeLogMessage(Object.assign(new Error("x"), { message: undefined })), undefined);
  assert.equal(safeLogMessage(undefined), undefined);
  assert.equal(safeLogMessage("a string"), undefined);
  assert.equal(safeLogMessage(null), undefined);
  assert.equal(safeLogMessage(42), undefined);
});

test("pino: a logger with this serializer writes only the allowlist for err", () => {
  const lines: string[] = [];
  const log = pino({ serializers: { err: errSerializer } }, { write: (line: string) => { lines.push(line); } });
  log.error({ err: new UpstreamError("boom") }, "failed");
  const line = JSON.parse(lines[0]!) as { err: Record<string, unknown> };
  assert.deepEqual(Object.keys(line.err), ["type", "message", "code", "stack"]);
  assert.doesNotMatch(lines[0]!, /test-not-a-secret|u:p@host/);
});
