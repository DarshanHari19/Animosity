/**
 * The vitest projects, in one place: vitest.config.ts builds them from this and src/test/test-tiers.test.tsx checks it. Every
 * test file must be in exactly one project, so that a new file can't be left out or run twice.
 *
 * - app: the app's own tests (jsdom).
 * - rig-dom, rig: the rig's tests. Most never touch a DOM and run in node (no jsdom to set up for each file); the few that
 *   render are listed in RIG_NEEDS_DOM. A new rig test that needs a DOM and isn't listed fails loudly (`document is not defined`);
 *   one that doesn't just runs in node.
 * - bouts: the rig tests that solve hundreds of beats, run alone after the rest.
 * - sweep: the six acceptance sweeps (pnpm test:rig-sweep; every pair, floor and size, a look every 33 ms).
 * - dense, dense-dom: the exhaustive geometry checks (pnpm test:rig-dense, which also reads the sweeps every 11 ms).
 *
 * The sweep and the dense tier are heavy and are run, in full, by the jobs in .github/workflows/test.yml (CI_TIERS below).
 * `pnpm test` runs neither.
 */
export const RIG = "src/components/arena/rig";

const RIG_NEEDS_DOM = ["lab", "lazy-stage", "lazy-stage.fallback", "lifecycle", "rig-stage", "stage-loading", "water"].map((name) => `${RIG}/${name}.test.tsx`);
const BOUTS = [`${RIG}/{bout,timeline}.test.tsx`];
const SWEEP = [`${RIG}/acceptance-*.test.tsx`];
const DENSE = [`${RIG}/{contact-dense-*,framing-*,footing}.test.tsx`];
const DENSE_NEEDS_DOM = [`${RIG}/contact.test.tsx`];

export type Environment = "jsdom" | "node";
export type Project = { include: string[]; exclude?: string[]; environment: Environment };

export const PROJECTS = {
  app: { include: ["src/**/*.test.tsx"], exclude: [`${RIG}/**`], environment: "jsdom" },
  "rig-dom": { include: RIG_NEEDS_DOM, environment: "jsdom" },
  rig: { include: [`${RIG}/**/*.test.tsx`], exclude: [...RIG_NEEDS_DOM, ...BOUTS, ...SWEEP, ...DENSE, ...DENSE_NEEDS_DOM], environment: "node" },
  bouts: { include: BOUTS, environment: "node" },
  sweep: { include: SWEEP, environment: "node" },
  dense: { include: DENSE, environment: "node" },
  "dense-dom": { include: DENSE_NEEDS_DOM, environment: "jsdom" },
} as const satisfies Record<string, Project>;
export type ProjectName = keyof typeof PROJECTS;

/** What each way of running vitest runs, and in which order: the groups go one after another, so that the heavy ones don't starve a test with an ordinary time limit. */
export const MODES = {
  default: [{ project: "app", order: 0 }, { project: "rig-dom", order: 0 }, { project: "rig", order: 0 }, { project: "bouts", order: 1 }],
  sweep: [{ project: "sweep", order: 0 }],
  dense: [{ project: "sweep", order: 0 }, { project: "dense", order: 1 }, { project: "dense-dom", order: 1 }],
} as const satisfies Record<string, { project: ProjectName; order: number }[]>;

/**
 * The jobs on GitHub for the heavy tiers: each runs the whole tier, on shard k of `shards` of the pairs (RIG_SHARD=k/shards),
 * and the workflow's matrix has to be 1 to `shards`. `maxPairsPerShard` is how big the largest shard may get, as the selector really
 * deals the pairs, for the roster now and for twelve animals: src/test/test-tiers.test.tsx fails until there are more shards when
 * a roster would outgrow it, which is better than a job running into its time limit.
 */
export const CI_TIERS = {
  sweep: { script: "test:rig-sweep", jobName: "rig-sweep", shards: 6, maxPairsPerShard: 24 },
  dense: { script: "test:rig-dense", jobName: "rig-dense", shards: 12, maxPairsPerShard: 12 },
} as const;
