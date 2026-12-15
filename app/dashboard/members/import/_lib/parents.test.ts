/**
 * Run: npx --yes tsx app/dashboard/members/import/_lib/parents.test.ts
 */
import assert from "node:assert/strict";

import { planParentImport } from "./parents";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("empty / whitespace → status none, raw null, never auth", () => {
  for (const input of [null, undefined, "", "   ", "\t\n"] as const) {
    const plan = planParentImport(input as string | null | undefined);
    assert.equal(plan.status, "none");
    assert.equal(plan.raw, null);
    assert.equal(plan.willCreateAuthUser, false);
    assert.match(plan.note, /never creates parent Auth users/i);
    assert.match(plan.note, /must not imply member deduplication/i);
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
});

pass("comma / semicolon / and separators → review", () => {
  for (const raw of [
    "Horvat Marko, Horvat Ana",
    "Horvat Marko; Horvat Ana",
    "Horvat Marko and Horvat Ana",
    "Horvat Marko / Horvat Ana",
    "Horvat Marko & Horvat Ana",
  ]) {
    const plan = planParentImport(raw);
    assert.equal(plan.status, "review", raw);
    assert.equal(plan.raw, raw);
    assert.equal(plan.willCreateAuthUser, false);
    assert.match(plan.note, /do not auto-split/i);
  }
});

pass("single token or 3+ tokens without separator → review (ambiguous)", () => {
  const one = planParentImport("Horvat");
  assert.equal(one.status, "review");
  assert.equal(one.raw, "Horvat");
  assert.equal(one.willCreateAuthUser, false);
  assert.match(one.note, /Ambiguous/i);

  const three = planParentImport("Horvat Marko Ivan");
  assert.equal(three.status, "review");
  assert.equal(three.raw, "Horvat Marko Ivan");
  assert.equal(three.willCreateAuthUser, false);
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
});

pass("blank contact hints are ignored", () => {
  const plan = planParentImport("Horvat Marko", "  ", null);
  assert.equal(plan.status, "deferred");
  assert.doesNotMatch(plan.note, /Contact hints/);
});

console.log("\nAll parents import plan tests passed.");
