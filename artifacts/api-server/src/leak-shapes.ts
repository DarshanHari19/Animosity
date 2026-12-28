// Every secret shape any review has found, as text that ends up in an error message, shared by the
// serializer tests (err-serializer.test.ts) and the tests that go through the real app and the real
// logger (logging.test.ts). Every one contains "fake", so a leak is "fake" anywhere in a log line.
// All values are obviously fake. Not a test file: the test script only picks up *.test.ts.
const LINE_SEPARATOR = String.fromCharCode(0x2028);

export const LEAKY: readonly string[] = [
  // URL credentials, however they are split or quoted
  "https://:fakepw@host.example.test/x",
  "amqp://:fakepw@host.example.test",
  "https://user:fake'pw@host.example.test/x",
  "postgres://user:fake)pw@host.example.test/db",
  "postgres://user:fake pw@host.example.test/db",
  "postgres://user:fakepw@[::1]:5432/db?sslmode=require&password=fakepw-query",
  "postgresql://user:fakepw@[2001:db8::1]:5432/db?options=-c%20search_path%3Dfakepw",
  "redis://:fakepw@[::1]:6379/0",
  "postgres://user:fake\tpw@host.example.test/db",
  "https://user:fake\npw@host.example.test/x",
  "https://user:fake\r\npw@host.example.test/x",
  `https://user:fake${LINE_SEPARATOR}pw@host.example.test/x`,
  "postgres://user:fake\r\n\r\n\r\n\r\npw@host",
  "https://host.example.test/x\n\n\n\nhttps://user:fakepw@host",
  "https://host.example.test/x?key=fakekey",
  "https://host.example.test/x?sig=fakesig",
  "https://host.example.test/x?X-Amz-Signature=fakesig",
  // quoted and JSON forms
  '{"password":"fake pw"}',
  '{"password":"fake,pw"}',
  '{"password":"fake&pw"}',
  '{"x-api-key":"fake key"}',
  '{"authorization":"fakekey"}',
  '{"cookie":"sid=fakecookie"}',
  '{"set-cookie":"sid=fakecookie"}',
  '{"a":"https://host.example.test/x","b":"postgres://user:fakepw@host.example.test/db"}',
  "Cookie: sid=fakecookie",
  "Set-Cookie: sid=fakecookie",
  "Authorization: Basic ZmFrZXVzZXI6ZmFrZXB3",
  "Authorization:fakekey",
  // keys and tokens
  "sk-fakekey123",
  "sk-ant-fakekey123456",
  "Bearer fakekey123456",
  "bearer\tfakekey",
  "Basic ZmFrZXVzZXI6ZmFrZXB3",
  "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.fakesig",
  "eyJ-eyJ-eyJ-eyJ-fakesig",
  "eyJeyJeyJeyJeyJeyJeyJeyJfake",
  "ghp_fakefakefakefake",
  "gho_fakefakefakefake",
  "pass=fakepw",
  "pwd=fakepw",
  "token: fakepw",
  "api_key=fakekey",
  "private_key=fakekey",
  "-----BEGIN PRIVATE KEY-----\nMIIfakefakefake\n-----END PRIVATE KEY-----",
  // long runs without a keyword
  "fakefakefakefakefakefake",
  "AbCdEfGhIjKlMnOpQ-fake_0123456789",
  // unicode and zero-width forms
  "B\u0435arer fakekey123456",
  "pass\u200Bword fakepw",
  "tok\u200Ben fakepw",
  "\uFF50assword fakepw",
  "sk\u2011fakekey1234567",
  "postgres:\u2215\u2215user:fakepw@host",
  "a\u00a0Bearer fakekey",
  // short secrets, and names the earlier rules did not list
  "pwd: fakepw",
  "passphrase: fakepw",
  "auth: fakepw",
  "fakefakefake1234567", // 19 characters
  "fakepw",
  "x".repeat(290) + " pwd=fakepw", // the secret near the old cut
  "x ".repeat(145) + "pwd: fakepw",
  // next to a template, or inside one
  "connect ECONNREFUSED pwd=fakepw",
  "connect ECONNREFUSED fake=pw",
  'relation "fake-secret" does not exist',
  'password authentication failed for user "fake:pw"',
  "Cannot read properties of undefined (reading 'fake pw')",
  // templates that write fixed text and never the part they matched
  'unsupported content encoding "fakepw"',
  'Unexpected token \'f\', "fakepw" is not valid JSON',
  "Expected property name or '}' in JSON at position 1 fakepw",
  '401 {"type":"error","error":{"type":"authentication_error","message":"fakepw"}}',
  // a secret past a long, harmless start
  `${"x ".repeat(240)}https://user:fake\npw@host`,
  `${"x ".repeat(5000)}postgres://user:fakepw@host/db`,
  "x".repeat(480) + " https://user:fakepw@host/db",
  "x ".repeat(249) + "pass=fakepw",
];
