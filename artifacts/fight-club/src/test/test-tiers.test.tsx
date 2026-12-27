// @vitest-environment node
// Nothing may drop out of the test run unseen. Every frontend test file is in exactly one vitest project; the heavy rig tests
// (the acceptance sweeps and the dense checks) are run, in full, by jobs on GitHub whose shards add up to every pair; and the
// limit of two workers stays.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import config from "../../vitest.config";
import { selectPairs } from "../components/arena/rig/pair-select";
import { SPECIES } from "../components/arena/rig/rigs/registry";
import { CI_TIERS, MODES, PROJECTS, RIG, type Project, type ProjectName } from "./projects";

const root = path.resolve(import.meta.dirname, "..", "..");
const repo = path.resolve(root, "..", "..");
const files = (readdirSync(path.join(root, "src"), { recursive: true }) as string[])
  .map((f) => `src/${f.split(path.sep).join("/")}`)
  .filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f));
const matches = (file: string, globs: readonly string[]) => globs.some((glob) => path.matchesGlob(file, glob));
const projectsOf = (file: string) => (Object.keys(PROJECTS) as ProjectName[]).filter((name) => {
  const { include, exclude = [] }: Project = PROJECTS[name];
  return matches(file, include) && !matches(file, exclude);
});
const filesOf = (name: ProjectName) => files.filter((file) => projectsOf(file).includes(name));

describe("the vitest projects", () => {
  it("find the test files (and the check above would fail if the directory read came back empty)", () => {
    expect(files.length).toBeGreaterThan(40);
    expect(files).toContain(`${RIG}/acceptance-phone-sand.test.tsx`);
  });

  it("put every test file in exactly one project: none is left out, none runs twice", () => {
    const wrong = files.map((file) => [file, projectsOf(file)] as const).filter(([, projects]) => projects.length !== 1);
    expect(wrong.map(([file, projects]) => `${file}: ${projects.length ? projects.join(" and ") : "no project"}`)).toEqual([]);
  });

  it("have no project that matches nothing, which would mean its list went stale", () => {
    const empty = (Object.keys(PROJECTS) as ProjectName[]).filter((name) => filesOf(name).length === 0);
    expect(empty).toEqual([]);
  });

  it("keep the heavy tests out of the default run, and everything else in it", () => {
    const heavy = new Set([...filesOf("sweep"), ...filesOf("dense"), ...filesOf("dense-dom")]);
    const plain = new Set(MODES.default.flatMap(({ project }) => filesOf(project)));
    expect([...heavy].filter((file) => plain.has(file))).toEqual([]);
    expect(files.filter((file) => !heavy.has(file) && !plain.has(file))).toEqual([]);
    expect([...heavy].every((file) => file.startsWith(`${RIG}/`))).toBe(true);
    expect(filesOf("sweep")).toHaveLength(6);
  });

  it("have every heavy file take its share of the pairs: a file that reads them all would run in full on every shard", () => {
    const selecting = /\b(selectPairs|selectMirrors|bouts|snapAudit|describeAcceptance)\(/;
    const heavy = [...filesOf("sweep"), ...filesOf("dense"), ...filesOf("dense-dom")];
    const unselected = heavy.filter((file) => !selecting.test(readFileSync(path.join(root, file), "utf8")));
    expect(unselected).toEqual([]);
  });

  it("run, in each mode, only projects that exist, and the sweep in both the sweep and the dense mode", () => {
    for (const [mode, list] of Object.entries(MODES)) for (const { project } of list) expect(PROJECTS[project], `${mode}: ${project}`).toBeDefined();
    expect(MODES.sweep.map((p) => p.project)).toEqual(["sweep"]);
    expect(MODES.dense.map((p) => p.project)).toEqual(expect.arrayContaining(["sweep", "dense", "dense-dom"]));
    expect(MODES.default.map((p) => p.project)).not.toContain("sweep");
  });

  it("keep at most two workers, for the whole run and for every project", () => {
    expect(config.test?.maxWorkers).toBe(2);
    for (const project of (config.test?.projects ?? []) as { test?: { maxWorkers?: number } }[]) {
      expect(project.test?.maxWorkers ?? 2).toBeLessThanOrEqual(2);
    }
  });
});

describe("the heavy jobs on GitHub", () => {
  const workflow = readFileSync(path.join(repo, ".github/workflows/test.yml"), "utf8");
  const job = (name: string) => {
    const start = workflow.indexOf(`\n  ${name}:\n`);
    expect(start, `job ${name}`).toBeGreaterThan(-1);
    const rest = workflow.slice(start + 1);
    const next = rest.slice(1).search(/\n  [\w-]+:\n/);
    return next < 0 ? rest : rest.slice(0, next + 1);
  };
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { scripts: Record<string, string> };
  // The roster as it is, and one of twelve (the size the sweeps are sized for): the largest shard is measured on the selector's own
  // split, which is uneven when the animals do not divide evenly, and not on the average.
  const twelve = Array.from({ length: 12 }, (_, i) => `Animal ${i + 1}`);
  const ROSTERS: string[][] = [[...SPECIES], twelve];

  it("are scripts of the frontend package: the default run has no sweep, the sweep and the dense tier have their own", () => {
    expect(pkg.scripts.test).toBe("vitest run --config vitest.config.ts");
    expect(pkg.scripts["test:rig-sweep"]).toBe("RIG_SWEEP=1 vitest run --config vitest.config.ts");
    expect(pkg.scripts["test:rig-dense"]).toBe("RIG_DENSE=1 vitest run --config vitest.config.ts");
  });

  for (const [tier, { script, jobName, shards, maxPairsPerShard }] of Object.entries(CI_TIERS)) {
    describe(`${tier}`, () => {
      it(`run the whole tier, on every shard of a matrix that is 1 to ${shards} with nothing missing or repeated`, () => {
        const text = job(jobName);
        expect(text).toContain(`run: pnpm --filter @workspace/fight-club ${script}\n`);
        const listed = /shard:\s*\[([^\]]*)\]/.exec(text)?.[1]?.split(",").map((n) => Number(n.trim()));
        expect(listed).toEqual(Array.from({ length: shards }, (_, i) => i + 1));
        expect(text).toMatch(new RegExp(String.raw`RIG_SHARD:\s*\$\{\{\s*matrix\.shard\s*\}\}/${shards}\s*\n`));
        // Narrowing is for working locally; and no step may name a file or a project, which would run less than the tier.
        expect(text).not.toMatch(/RIG_PAIRS|--project|--shard|\.test\.tsx|-t\s+['"]/);
      });

      it(`keep the largest shard, as the selector really deals them, to ${maxPairsPerShard} pairs or fewer, for ${SPECIES.length} animals and for twelve`, () => {
        for (const roster of ROSTERS) {
          const all = roster.flatMap((a) => roster.map((b) => [a, b] as const));
          const sizes = Array.from({ length: shards }, (_, k) => selectPairs(all, { RIG_SHARD: `${k + 1}/${shards}` }, roster).length);
          expect(sizes.reduce((sum, n) => sum + n, 0), `${roster.length} animals: every pair on some shard`).toBe(all.length);
          expect(Math.max(...sizes), `${roster.length} animals, shard sizes ${sizes}`).toBeLessThanOrEqual(maxPairsPerShard);
        }
      });

      it("have a time limit, need no database and no secret, and read-only access with no credentials kept", () => {
        const text = job(jobName);
        expect(text).toMatch(/timeout-minutes:\s*\d+/);
        expect(text).not.toMatch(/secrets\.|DATABASE_URL|services:|postgres/);
        expect(text).toMatch(/persist-credentials:\s*false/);
        expect(text).toMatch(/pnpm install --frozen-lockfile/);
      });

      it("run on every pull request and every push to main, with no condition of their own (a skipped heavy job must not look like a pass)", () => {
        expect(job(jobName)).not.toMatch(/\n    if:/);
      });
    });
  }

  const body = (text: string) => text.split("\n").filter((line) => !/^\s*#/.test(line)).join("\n");
  const jobNames = () => [...workflow.slice(workflow.indexOf("\njobs:\n")).matchAll(/\n {2}([\w-]+):[ \t]*\n/g)].map((m) => m[1]!);

  it("run on every pull request (fork or not), on a push to main, and by hand, with no branch or path filter on a pull request", () => {
    const on = /\non:\n([\s\S]*?)\n\n/.exec(workflow)?.[1] ?? "";
    expect(body(on)).toBe("  pull_request:\n  push:\n    branches: [main]\n  workflow_dispatch:");
  });

  describe("the final job, test, which is the one check a merge to main requires", () => {
    const others = () => jobNames().filter((name) => name !== "test");
    const gate = () => job("test");
    const script = () => {
      const lines = gate().split("\n");
      const at = lines.findIndex((line) => /^ {8}run:\s*\|\s*$/.test(line));
      expect(at, "a multi-line run step").toBeGreaterThan(-1);
      const run: string[] = [];
      for (const line of lines.slice(at + 1)) { if (line.trim() && !line.startsWith(" ".repeat(10))) break; run.push(line.slice(10)); }
      return run.join("\n");
    };
    const exitOf = (results: string) => spawnSync("sh", ["-c", script()], { env: { PATH: process.env.PATH, RESULTS: results } }).status;

    it("is the only job named test, and the heavy jobs and the unit job are jobs of their own", () => {
      expect(jobNames().filter((name) => name === "test")).toHaveLength(1);
      expect(others().sort()).toEqual(["rig-dense", "rig-sweep", "unit"]);
      expect(workflow).not.toMatch(/\n {4}name:/);
    });

    it("needs every other job, and runs whatever became of them, so that a skipped or cancelled job cannot let it be skipped", () => {
      const needs = /\n {4}needs:\s*\[([^\]]*)\]/.exec(gate())?.[1]?.split(",").map((n) => n.trim()).sort();
      expect(needs).toEqual(others().sort());
      expect(gate()).toMatch(/\n {4}if:\s*always\(\)\s*\n/);
      expect(gate()).not.toMatch(/continue-on-error|services:|secrets\./);
      expect(gate()).toMatch(/timeout-minutes:\s*\d+/);
      expect(gate()).toMatch(/\n {6}RESULTS:\s*\$\{\{\s*join\(needs\.\*\.result,\s*' '\)\s*\}\}\s*\n/);
      for (const name of others()) expect(job(name), `${name} may not be continue-on-error`).not.toMatch(/continue-on-error/);
    });

    it("passes only when every job it needs succeeded: a failure, a skip, a cancellation or no result at all fails it", () => {
      expect(exitOf("success success success")).toBe(0);
      for (const bad of ["failure", "skipped", "cancelled"]) {
        expect(exitOf(`success ${bad} success`), bad).not.toBe(0);
        expect(exitOf(`${bad} success success`), bad).not.toBe(0);
        expect(exitOf(`success success ${bad}`), bad).not.toBe(0);
      }
      expect(exitOf("success failure cancelled")).not.toBe(0);
      expect(exitOf("")).not.toBe(0);
    });
  });

  it("keep read-only permissions, and pin every action to a commit, the same ones as the unit job", () => {
    expect(workflow).toMatch(/\npermissions:\n {2}contents: read\n/);
    const uses = [...workflow.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]!);
    expect(uses.length).toBeGreaterThan(0);
    for (const use of uses) expect(use, use).toMatch(/@[0-9a-f]{40}$/);
    const mainJob = job("unit");
    for (const { jobName } of Object.values(CI_TIERS)) {
      const heavy = [...job(jobName).matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]!);
      expect(heavy.length).toBeGreaterThan(0);
      for (const use of heavy) expect(mainJob, use).toContain(use);
    }
    expect(existsSync(path.join(repo, ".github/workflows/test.yml"))).toBe(true);
  });

  it("leave the unit job as the old test job was: the database, the backend and the default frontend run, and the type checks", () => {
    const main = job("unit");
    expect(main).toContain("run: pnpm --filter @workspace/fight-club test\n");
    expect(main).toContain("run: pnpm typecheck");
    // The database used to be a service container; it is now started by a step (the runner image's PostgreSQL, no image pull).
    // The intent is the same: the job has a database before the backend tests, and refuses a PostgreSQL that is not the app's major 16.
    const startAt = main.indexOf("- name: Start PostgreSQL\n");
    expect(startAt, "Start PostgreSQL step").toBeGreaterThan(-1);
    const startStep = main.slice(startAt, main.indexOf("\n      - ", startAt + 1));
    expect(startStep).toContain("systemctl start postgresql.service");
    expect(startStep).toContain("pg_isready");
    expect(startStep).toContain("server_version_num");
    expect(startStep).toContain("160000");
    expect(startStep).toContain("169999");
    expect(main).toMatch(/\n {6}DATABASE_URL: postgresql:\/\/animosity_ci:[^@\s]+@localhost:5432\/animosity_test\n/);
    const prepareAt = main.indexOf("- name: Prepare test database\n");
    expect(prepareAt, "Prepare test database step").toBeGreaterThan(startAt);
    expect(main.slice(prepareAt)).toContain("run: pnpm --filter @workspace/db run push\n");
    expect(main.indexOf("run: pnpm --filter @workspace/api-server test\n"), "backend tests come after the schema push").toBeGreaterThan(prepareAt);
  });
});
