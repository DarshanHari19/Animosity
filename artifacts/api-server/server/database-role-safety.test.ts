import assert from "node:assert/strict";
import { test } from "node:test";
import { databaseRole, databaseRoleWarning } from "./database-role";

// Fictional hosts and passwords only.
test("the last non-empty user query parameter decides the role, as in pg", () => {
  const url = (query: string) => `postgresql://from_url:pw@h.example.test/db?${query}`;
  assert.equal(databaseRole(url("user=animosity_app&user=neondb_owner")), "neondb_owner");
  assert.ok(databaseRoleWarning(url("user=animosity_app&user=neondb_owner")));
  assert.equal(databaseRole(url("user=neondb_owner&user=animosity_app")), "animosity_app");
  assert.equal(databaseRoleWarning(url("user=neondb_owner&user=animosity_app")), null);
  assert.equal(databaseRole(url("user=neondb_owner&user=")), "from_url");
});

test("a URL whose credentials did not parse gives no role and prints nothing from it", () => {
  // Unencoded "/" in the password: no user or password parses.
  assert.equal(databaseRole("postgresql://neondb_owner:1234/SECRETTAIL_owner@h.example.test/db"), null);
  assert.equal(databaseRoleWarning("postgresql://neondb_owner:1234/SECRETTAIL_owner@h.example.test/db"), null);
});

test("an owner role name outside the safe pattern is not printed", () => {
  const warning = databaseRoleWarning("postgresql://h.example.test/db?user=SECRET%20TAIL_owner");
  assert.ok(warning);
  assert.ok(!/SECR|TAIL/.test(warning), warning);
  assert.match(warning, /\(name hidden\)/);
});
