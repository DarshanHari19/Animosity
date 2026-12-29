import assert from "node:assert/strict";
import { test } from "node:test";
import { animals } from "./animals";
import { scoreMatchup } from "./engine";
import type { Animal, EngineContext } from "./schemas";

// Roster batch 1 (owner terrain decisions, 2026-12-28). The bull shark and giant otter are
// held back until their mass sources are confirmed (see SOURCES.md and the PR notes).
const animal = (name: string): Animal => {
  const found = animals.find(a => a.name === name);
  assert.ok(found, `${name} is in the roster`);
  return found;
};
const ctx = (environment: EngineContext["environment"], mode: EngineContext["mode"] = "forced_fight"): EngineContext =>
  ({ environment, mode, encounter: "face_off" });

const batch = ["Spotted hyena", "Pantanal jaguar", "Gray wolf", "American plains bison"] as const;

test("roster is the twelve originals followed by the batch-1 animals, with unique names", () => {
  assert.equal(animals.length, 16);
  assert.equal(new Set(animals.map(a => a.name)).size, 16);
  assert.deepEqual(animals.slice(12).map(a => a.name), [...batch]);
  assert.ok(animals.slice(12).every(a => a.profile === "adult_male"));
});

test("batch-1 terrain levels match the owner's decisions", () => {
  const expected: Record<string, [string, string, string]> = {
    "Spotted hyena": ["full", "hampered", "hampered"],
    "Pantanal jaguar": ["full", "full", "hampered"],
    "Gray wolf": ["full", "hampered", "hampered"],
    "American plains bison": ["full", "hampered", "hampered"],
  };
  for (const name of batch) {
    const { land, shallow_water, deep_water } = animal(name).environments;
    assert.deepEqual([land, shallow_water, deep_water], expected[name], name);
  }
});

test("batch-1 masses, bites, bite points and tiers match the research file", () => {
  const rows = batch.map(name => {
    const a = animal(name);
    return [name, a.mass_kg, a.field_sources.mass_kg!.tier, a.bite_force_n, a.bite_point,
      a.field_sources.bite_force_n!.tier, a.primary_weapon];
  });
  assert.deepEqual(rows, [
    ["Spotted hyena", 60.9, 3, 565.7, "canine", 2, "bite"],
    ["Pantanal jaguar", 99.5, 1, 887, "canine", 2, "bite"],
    ["Gray wolf", 54, 2, 493.5, "canine", 2, "bite"],
    ["American plains bison", 816, 1, null, null, null, "horns"],
  ]);
});

test("unknown length and speed stay null with null tiers, never guessed", () => {
  for (const name of batch) {
    const a = animal(name);
    assert.equal(a.length_m, null, name);
    assert.equal(a.top_speed_kmh, null, name);
    assert.equal(a.field_sources.length_m!.tier, null, name);
    assert.equal(a.field_sources.top_speed_kmh!.tier, null, name);
    for (const field of ["temperament", "fighting_style", "environments"] as const) {
      assert.equal(a.field_sources[field]!.tier, null, `${name} ${field}`);
    }
  }
});

test("provenance names the exact population and keeps banned sources out", () => {
  const src = (name: string, field: string) => animal(name).field_sources[field]!;
  assert.match(src("Pantanal jaguar", "mass_kg").citation, /Hoogesteijn & Mondolfi \(1996\).*39\(6\).*Table 2/);
  assert.match(src("Pantanal jaguar", "mass_kg").note!, /Pantanal.*n=24/);
  assert.match(src("Spotted hyena", "mass_kg").citation, /Hayssen & Noonan \(2021\).*seab002/);
  assert.match(src("Spotted hyena", "mass_kg").note!, /50 males.*southern Africa/);
  assert.match(src("Spotted hyena", "mass_kg").note!, /East African.*48\.7/);
  assert.match(src("Spotted hyena", "mass_kg").note!, /tier 3.*not traced/i);
  assert.doesNotMatch(src("Spotted hyena", "mass_kg").citation, /Bohm/);
  assert.match(src("Gray wolf", "mass_kg").citation, /MacNulty et al\. \(2009\).*j\.1365-2656\.2008\.01517\.x/);
  assert.match(src("Gray wolf", "mass_kg").note!, /Yellowstone/);
  assert.match(src("Gray wolf", "mass_kg").note!, /4\.75.*prime age.*not an adult mean/);
  assert.match(src("American plains bison", "mass_kg").citation, /Licht \(2016\).*Rangelands/);
  assert.match(src("American plains bison", "mass_kg").note!, /10\.5/);
  assert.match(src("American plains bison", "bite_force_n").note!, /horns are not scored/i);
  assert.match(src("Pantanal jaguar", "environments").citation, /Eriksson et al\. \(2022\).*ecy\.3543/);
  assert.match(src("Gray wolf", "environments").citation, /Stronen et al\. \(2014\).*1472-6785-14-11/);
  assert.match(src("American plains bison", "environments").citation, /Steenweg et al\. \(2016\).*journal\.pone\.0150065/);
  assert.match(src("American plains bison", "environments").note!, /Banff reintroduction.*carrying-capacity model/);
  assert.doesNotMatch(src("American plains bison", "environments").note!, /habitat selection/);
  for (const name of batch) {
    for (const [field, source] of Object.entries(animal(name).field_sources)) {
      assert.doesNotMatch(`${source.citation} ${source.note ?? ""}`, /reddit|youtube|facebook|wikipedia/i, `${name} ${field}`);
    }
  }
  for (const name of ["Spotted hyena", "Pantanal jaguar", "Gray wolf"]) {
    assert.match(src(name, "bite_force_n").citation, /Christiansen & Wroe \(2007\).*Table 1/);
    assert.match(src(name, "bite_force_n").note!, /literature averages weighted by sex ratio, not specimen masses/);
  }
});

test("canine bites of the three predators compare with lion in both orders; the bison bite is never compared", () => {
  const lion = animal("Lion");
  for (const name of ["Spotted hyena", "Pantanal jaguar", "Gray wolf"]) {
    for (const [a, b] of [[animal(name), lion], [lion, animal(name)]] as const) {
      const bite = scoreMatchup(a, b, ctx("land")).factors.find(f => f.name === "Bite force")!;
      assert.ok(!bite.reason.startsWith("Not compared"), `${name}: ${bite.reason}`);
    }
  }
  const bison = animal("American plains bison");
  assert.equal(bison.bite_force_n, null);
  for (const other of ["Lion", "Pantanal jaguar", "Rhinoceros"]) {
    for (const [a, b] of [[bison, animal(other)], [animal(other), bison]] as const) {
      const result = scoreMatchup(a, b, ctx("land"));
      const bite = result.factors.find(f => f.name === "Bite force")!;
      assert.equal(bite.value, 0, other);
      assert.match(bite.reason, /^Not compared/, other);
      assert.notEqual(result.advantage_score, null);
    }
  }
});

test("bison still scores on mass alone: an 816 kg bison out-sizes a 188 kg lion", () => {
  const result = scoreMatchup(animal("American plains bison"), animal("Lion"), ctx("land"));
  assert.deepEqual(result.outcome, { kind: "favored", animal: "American plains bison" });
  assert.equal(result.deciding_factor, "fighting_ability");
  const size = result.factors.find(f => f.name === "Size")!;
  assert.ok(Math.abs(size.value - 0.8 * (Math.log2(816) - Math.log2(188))) < 1e-12);
});

test("jaguar vs lion in shallows applies the hampered factor to the lion only", () => {
  const jaguar = animal("Pantanal jaguar"), lion = animal("Lion");
  const asA = scoreMatchup(jaguar, lion, ctx("shallow_water"));
  const asB = scoreMatchup(lion, jaguar, ctx("shallow_water"));
  const env = (r: typeof asA) => r.factors.find(f => f.name === "Environment")!;
  assert.equal(env(asA).value, 0.8);
  assert.match(env(asA).reason, /Lion/);
  assert.doesNotMatch(env(asA).reason, /jaguar.*hampered|hampered.*jaguar/i);
  assert.equal(env(asB).value, -0.8);
  // Size 0.8*log2(99.5/188) + bite 0.5*log2(887/1315) + environment 0.8 = about -0.21: even.
  const expected = 0.8 * Math.log2(99.5 / 188) + 0.5 * Math.log2(887 / 1315) + 0.8;
  assert.ok(Math.abs(asA.advantage_score! - expected) < 1e-12);
  assert.ok(Math.abs(asB.advantage_score! + expected) < 1e-12);
  assert.deepEqual(asA.outcome, { kind: "even" });
  assert.deepEqual(asB.outcome, { kind: "even" });
  // Without the lion's handicap the jaguar's smaller size and bite would leave it behind.
  assert.ok(expected - 0.8 < 0);
});

test("hyena and wolf are hampered in both water environments, jaguar only in deep water", () => {
  const lion = animal("Lion"); // hampered shallow, cannot deep
  const grizzly = animal("Grizzly bear"); // full shallow, hampered deep
  // The engine lists an Environment factor whenever either animal is hampered; two hampered
  // animals give a listed factor of exactly zero. It is absent only when neither is hampered.
  const env = (a: Animal, b: Animal, e: EngineContext["environment"]) =>
    scoreMatchup(a, b, ctx(e)).factors.find(f => f.name === "Environment");
  for (const name of ["Spotted hyena", "Gray wolf"]) {
    assert.equal(env(animal(name), grizzly, "shallow_water")?.value, -0.8, `${name} vs grizzly, shallows`);
    const bothShallow = env(animal(name), lion, "shallow_water");
    assert.equal(bothShallow?.value, 0, `${name} vs lion, shallows (both hampered): listed, zero`);
    assert.match(bothShallow!.reason, new RegExp(`${name}.*hampered.*Lion.*hampered`), name);
    assert.equal(env(animal(name), grizzly, "deep_water")?.value, 0, `${name} vs grizzly, deep (both hampered): listed, zero`);
  }
  assert.equal(env(animal("Pantanal jaguar"), grizzly, "shallow_water"), undefined, "both full: no Environment factor");
  assert.equal(env(animal("Pantanal jaguar"), grizzly, "deep_water")?.value, 0, "both hampered: listed, zero");
});

test("realistic mode: the Gorilla (avoids, bluffs) engages the three aggressive predators but backs off from the defensive bison", () => {
  const gorilla = animal("Gorilla");
  const real = (a: Animal, b: Animal, e: EngineContext["environment"]) => scoreMatchup(a, b, ctx(e, "realistic"));
  // Pinned engine output for every new animal x land and shallow water x both orders.
  const expected: Record<string, Record<string, { kind: string; animal?: string; animals?: string[] }>> = {
    "Spotted hyena": { land: { kind: "favored", animal: "Gorilla" }, shallow_water: { kind: "favored", animal: "Gorilla" } },
    "Pantanal jaguar": { land: { kind: "favored", animal: "Gorilla" }, shallow_water: { kind: "even" } },
    "Gray wolf": { land: { kind: "favored", animal: "Gorilla" }, shallow_water: { kind: "favored", animal: "Gorilla" } },
    "American plains bison": {
      land: { kind: "no_engagement", animals: ["Gorilla"] },
      shallow_water: { kind: "no_engagement", animals: ["Gorilla"] },
    },
  };
  for (const name of batch) for (const e of ["land", "shallow_water"] as const) {
    for (const [a, b] of [[gorilla, animal(name)], [animal(name), gorilla]] as const) {
      const result = real(a, b, e);
      assert.deepEqual(result.outcome, expected[name]![e], `${a.name} vs ${b.name}, ${e}`);
      if (name === "American plains bison") {
        assert.equal(result.deciding_factor, "behavior");
        assert.equal(result.advantage_score, null);
      } else {
        assert.notEqual(result.outcome.kind, "no_engagement", `${a.name} vs ${b.name}, ${e}`);
        assert.notEqual(result.deciding_factor, "behavior");
      }
    }
  }
  // The labels are what decide this: the bison and the three predators carry unsourced (tier null) temperaments.
  assert.deepEqual(batch.map(n => animal(n).temperament), ["aggressive", "aggressive", "aggressive", "defensive"]);
  // Forced fights skip the behavior check entirely, so the bison fights the Gorilla there.
  const bison = animal("American plains bison");
  for (const [a, b] of [[gorilla, bison], [bison, gorilla]] as const) {
    const forced = scoreMatchup(a, b, ctx("land", "forced_fight"));
    assert.deepEqual(forced.outcome, { kind: "favored", animal: "American plains bison" }, `${a.name} vs ${b.name}`);
    assert.equal(forced.deciding_factor, "fighting_ability");
    assert.notEqual(forced.advantage_score, null);
    assert.ok(Math.abs(Math.abs(forced.advantage_score!) - 0.8 * Math.log2(816 / 168)) < 1e-12, "mass alone: no bite, no environment factor");
  }
});

test("swap-order symmetry holds for every batch-1 pairing, terrain and mode", () => {
  for (const a of animals.slice(12)) for (const b of animals) {
    for (const environment of ["land", "shallow_water", "deep_water"] as const) {
      for (const mode of ["realistic", "forced_fight"] as const) {
        const ab = scoreMatchup(a, b, ctx(environment, mode));
        const ba = scoreMatchup(b, a, ctx(environment, mode));
        const where = `${a.name}/${b.name}, ${environment}, ${mode}`;
        // Same outcome, winner (or the same animals backing off), deciding factor and evidence label.
        assert.equal(ab.outcome.kind, ba.outcome.kind, where);
        if (ab.outcome.kind === "favored") assert.equal(ab.outcome.animal, (ba.outcome as typeof ab.outcome).animal, where);
        if (ab.outcome.kind === "no_engagement") {
          assert.deepEqual([...ab.outcome.animals].sort(), [...(ba.outcome as typeof ab.outcome).animals].sort(), where);
        }
        assert.equal(ab.deciding_factor, ba.deciding_factor, where);
        assert.equal(ab.evidence_quality, ba.evidence_quality, where);
        // Score nullability matches, and the score and every factor value change sign on reversal.
        assert.equal(ab.advantage_score === null, ba.advantage_score === null, where);
        if (ab.advantage_score !== null) {
          assert.ok(Math.abs(ab.advantage_score + ba.advantage_score!) < 1e-12, where);
        }
        assert.deepEqual(ab.factors.map(f => f.name), ba.factors.map(f => f.name), where);
        ab.factors.forEach((f, i) => assert.ok(Math.abs(f.value + ba.factors[i]!.value) < 1e-12, `${where}: ${f.name}`));
      }
    }
  }
});

test("existing original-roster outcomes are untouched by the new rows", () => {
  const lion = animal("Lion"), croc = animal("Saltwater crocodile"), hippo = animal("Hippopotamus");
  const shallow = scoreMatchup(croc, lion, ctx("shallow_water"));
  assert.deepEqual(shallow.outcome, { kind: "favored", animal: "Saltwater crocodile" });
  assert.ok(Math.abs(shallow.advantage_score! - 1.7) < 0.1);
  assert.ok(Math.abs(scoreMatchup(hippo, lion, ctx("shallow_water")).advantage_score! - 3.1) < 0.1);
});
