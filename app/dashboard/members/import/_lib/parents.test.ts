/**
 * Run: npx --yes tsx app/dashboard/members/import/_lib/parents.test.ts
 */
import assert from "node:assert/strict";

import {
  PARENT_PLAN_AUTO_STATUSES,
  PARENT_PLAN_RESERVED_STATUSES,
  planParentImport,
} from "./parents";
import type { ParentLinkPlanStatus } from "./types";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const RESERVED: readonly ParentLinkPlanStatus[] = [
  "link_existing",
  "create_candidate",
];

pass("empty / whitespace → status none, raw null, never auth", () => {
  for (const input of [null, undefined, "", "   ", "\t\n"] as const) {
    const plan = planParentImport(input as string | null | undefined);
    assert.equal(plan.status, "none");
    assert.equal(plan.raw, null);
    assert.equal(plan.willCreateAuthUser, false);
    assert.match(plan.note, /never creates parent Auth users/i);
    assert.match(plan.note, /must not imply member deduplication/i);
    assert.match(plan.note, /link_existing/);
    assert.match(plan.note, /create_candidate/);
    assert.ok(!RESERVED.includes(plan.status));
  }
});

pass("single unambiguous Prezime Ime → deferred, preserve raw", () => {
  const plan = planParentImport("Horvat Marko");
  assert.equal(plan.status, "deferred");
  assert.equal(plan.raw, "Horvat Marko");
  assert.equal(plan.willCreateAuthUser, false);
  assert.match(plan.note, /deferred|manual|follow-up/i);
  assert.match(plan.note, /no auto-insert/i);
  assert.doesNotMatch(plan.note, /auto-split/i);
  assert.match(plan.note, /does not auto-select/i);
  assert.ok(!RESERVED.includes(plan.status));
});

pass("normalizes internal whitespace but keeps raw content", () => {
  const plan = planParentImport("  Novak   Ivana  ");
  assert.equal(plan.status, "deferred");
  assert.equal(plan.raw, "Novak Ivana");
  assert.equal(plan.willCreateAuthUser, false);
});

pass("multiple names with Croatian i separator → review, no auto-split", () => {
  const plan = planParentImport("Kovač Petra i Kovač Ivan");
  assert.equal(plan.status, "review");
  assert.equal(plan.raw, "Kovač Petra i Kovač Ivan");
  assert.equal(plan.willCreateAuthUser, false);
  assert.match(plan.note, /do not auto-split/i);
  assert.match(plan.note, /manual review/i);
  // Raw preserved intact — planner must not invent two parent candidates.
  assert.doesNotMatch(plan.note, /\blink_existing\b.*selected/i);
  assert.ok(!RESERVED.includes(plan.status));
});

pass("comma / semicolon / and separators → review (multi-name edge cases)", () => {
  for (const raw of [
    "Horvat Marko, Horvat Ana",
    "Horvat Marko; Horvat Ana",
    "Horvat Marko and Horvat Ana",
    "Horvat Marko / Horvat Ana",
    "Horvat Marko & Horvat Ana",
    "Horvat Marko,Horvat Ana",
    "Parent A i Parent B i Parent C",
  ]) {
    const plan = planParentImport(raw);
    assert.equal(plan.status, "review", raw);
    assert.equal(plan.raw, raw);
    assert.equal(plan.willCreateAuthUser, false);
    assert.match(plan.note, /do not auto-split/i);
    assert.ok(
      !RESERVED.includes(plan.status),
      `must not auto-select reserved status for: ${raw}`
    );
  }
});

pass("single token or 3+ tokens without separator → review (ambiguous)", () => {
  const one = planParentImport("Horvat");
  assert.equal(one.status, "review");
  assert.equal(one.raw, "Horvat");
  assert.equal(one.willCreateAuthUser, false);
  assert.match(one.note, /Ambiguous/i);
  assert.match(one.note, /do not auto-split/i);

  const three = planParentImport("Horvat Marko Ivan");
  assert.equal(three.status, "review");
  assert.equal(three.raw, "Horvat Marko Ivan");
  assert.equal(three.willCreateAuthUser, false);
  assert.ok(!RESERVED.includes(three.status));

  // Hyphenated double surname still two tokens → deferred (not ambiguous).
  const hyphen = planParentImport("Horvat-Kovač Ana");
  assert.equal(hyphen.status, "deferred");
  assert.equal(hyphen.willCreateAuthUser, false);
});

pass("willCreateAuthUser is always false even with contact hints", () => {
  const plan = planParentImport(
    "Horvat Marko",
    "parent.ana@example.test",
    "091 111 2222"
  );
  assert.equal(plan.willCreateAuthUser, false);
  assert.match(plan.note, /never creates parent Auth users/i);
  assert.match(plan.note, /never sends invitations/i);
  assert.match(plan.note, /email=parent\.ana@example\.test/);
  assert.match(plan.note, /phone=091 111 2222/);
  // Synthetic fixture only — never Auth.
  assert.equal(plan.willCreateAuthUser, false as const);
});

pass("shared email note documents no member dedup implication", () => {
  // Same email used on multiple synthetic member rows must not drive member dedup.
  const a = planParentImport("Horvat Marko", "parent.ana@example.test");
  const b = planParentImport("Horvat Marko", "parent.ana@example.test");
  assert.equal(a.raw, b.raw);
  assert.equal(a.status, b.status);
  assert.match(a.note, /must not imply member deduplication/i);
  assert.match(b.note, /must not imply member deduplication/i);
  // Plans are independent per row — identical contact does not merge members.
  assert.deepEqual(
    { status: a.status, willCreateAuthUser: a.willCreateAuthUser },
    { status: b.status, willCreateAuthUser: b.willCreateAuthUser }
  );
  // Shared email must not promote to link_existing / create_candidate.
  assert.equal(a.status, "deferred");
  assert.equal(b.status, "deferred");
});

pass("blank contact hints are ignored", () => {
  const plan = planParentImport("Horvat Marko", "  ", null);
  assert.equal(plan.status, "deferred");
  assert.doesNotMatch(plan.note, /Contact hints/);
});

pass("familyContactHint is advisory only (no parent write / Auth)", () => {
  const plan = planParentImport(
    "Horvat Marko",
    "parent.ana@example.test",
    null,
    { familyContactHint: "parent.ana@example.test" }
  );
  assert.equal(plan.willCreateAuthUser, false);
  assert.equal(plan.status, "deferred");
  assert.match(plan.note, /family_contact_email=parent\.ana@example\.test/);
  assert.match(plan.note, /no parent write/i);
  assert.ok(!RESERVED.includes(plan.status));
});

pass("never auto-selects reserved link_existing / create_candidate", () => {
  const samples = [
    null,
    "Horvat Marko",
    "Horvat",
    "Horvat Marko Ivan",
    "Kovač Petra i Kovač Ivan",
    "Horvat Marko, Horvat Ana",
  ] as const;

  for (const sample of samples) {
    const plan = planParentImport(sample);
    assert.ok(
      (PARENT_PLAN_AUTO_STATUSES as readonly string[]).includes(plan.status),
      `unexpected status ${plan.status}`
    );
    assert.ok(!(PARENT_PLAN_RESERVED_STATUSES as readonly string[]).includes(plan.status));
    assert.match(plan.note, /link_existing/);
    assert.match(plan.note, /create_candidate/);
    assert.match(plan.note, /documentation-only|does not auto-select/i);
    assert.equal(plan.willCreateAuthUser, false);
  }
});

pass("exports document reserved vs auto status sets", () => {
  assert.deepEqual([...PARENT_PLAN_AUTO_STATUSES].sort(), [
    "deferred",
    "none",
    "review",
  ]);
  assert.deepEqual([...PARENT_PLAN_RESERVED_STATUSES].sort(), [
    "create_candidate",
    "link_existing",
  ]);
});

console.log("\nAll parents import plan tests passed.");
