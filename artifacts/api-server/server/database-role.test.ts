import assert from "node:assert/strict";
import { test } from "node:test";
import { databaseRole, databaseRoleWarning } from "./database-role";

// Fictional hosts and passwords only.
const neon = (user: string) => `postgresql://${user}:dummy-secret@ep-abc-pooler.r.example.test/neondb?sslmode=require`;

test("an owner role in DATABASE_URL produces one warning naming the role, not the URL", () => {
  for (const role of ["neondb_owner", "animosity_owner", "NEONDB_OWNER"]) {
    const warning = databaseRoleWarning(neon(role));
    assert.ok(warning?.includes(`"${role}"`));
    assert.ok(!/dummy-secret|example\.test|postgresql:/.test(warning ?? ""));
    assert.ok(!warning?.includes("\n"));
  }
});

test("the app role, Docker and CI users, and unset or unparseable URLs produce no warning", () => {
  for (const url of [
    neon("animosity_app"),
    "postgresql://animosity:animosity-local-dev@localhost:5432/animosity",
    "postgresql://animosity_ci:ci-only-not-a-secret@localhost:5432/animosity_test",
    "postgresql://localhost/animosity",
    "host=localhost user=neondb_owner",
    "",
    undefined,
  ]) {
    assert.equal(databaseRoleWarning(url), null, String(url));
  }
});

test("a user query parameter is the role pg uses, so it decides the warning", () => {
  assert.equal(databaseRole("postgresql://animosity_app:pw@h.example.test/db?user=neondb_owner"), "neondb_owner");
  assert.ok(databaseRoleWarning("postgresql://animosity_app:pw@h.example.test/db?user=neondb_owner"));
  assert.equal(databaseRoleWarning("postgresql://neondb_owner:pw@h.example.test/db?user=animosity_app"), null);
});

test("a percent-encoded username is decoded", () => {
  assert.equal(databaseRole("postgresql://neondb%5Fowner:pw@h.example.test/db"), "neondb_owner");
});
