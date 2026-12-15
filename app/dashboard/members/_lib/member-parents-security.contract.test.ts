/**
 * Contract checks for Agent 2 parent-access safe slice.
 * Run: npx --yes tsx app/dashboard/members/_lib/member-parents-security.contract.test.ts
 *
 * Blockers (create / global search / parent directory tenancy) are documented in:
 * docs/security/members-parents-security-phase1-parent-blockers.md
 */

import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

function read(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const actions = read("app/dashboard/members/_lib/member-parents-actions.ts");
const memberParentsPage = read("app/dashboard/members/[id]/parents/page.tsx");
const memberParentsPanel = read(
  "app/dashboard/members/_components/MemberParentsPanel.tsx"
);
const parentsListPage = read("app/dashboard/parents/page.tsx");
const parentEditPage = read("app/dashboard/parents/[id]/page.tsx");
const parentChildrenPage = read("app/dashboard/parents/[id]/children/page.tsx");
const blockersDoc =
  "docs/security/members-parents-security-phase1-parent-blockers.md";

pass("blocker doc exists", () => {
  assert.equal(existsSync(resolve(blockersDoc)), true);
  const doc = read(blockersDoc);
  assert.match(doc, /parents\.club_id/);
  assert.match(doc, /Global parent search/);
  assert.match(doc, /Create parent/);
});

pass("member-parents actions require club manager + club-scoped member check", () => {
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /getMembersAdminClient/);
  assert.match(actions, /\.eq\("club_id", clubId\)/);
  assert.match(actions, /export async function listMemberParents/);
  assert.match(actions, /export async function unlinkMemberParent/);
  assert.match(actions, /export async function linkMemberParent/);
});

pass("linkMemberParent refuses parents not already join-linked to the club", () => {
  assert.match(actions, /not linked to any member in this club/);
  assert.doesNotMatch(actions, /\.from\("parents"\)\s*\.insert/);
  assert.doesNotMatch(actions, /ilike/);
});

pass("member parents page no longer uses browser supabaseClient", () => {
  assert.doesNotMatch(memberParentsPage, /supabaseClient/);
  assert.doesNotMatch(memberParentsPanel, /supabaseClient/);
  assert.match(memberParentsPage, /listMemberParents/);
  assert.match(memberParentsPanel, /unlinkMemberParent/);
  assert.match(memberParentsPanel, /temporarily unavailable/i);
});

pass("member parents page distinguishes missing member from load failures", () => {
  assert.match(memberParentsPage, /isMissingMemberResult/);
  assert.match(memberParentsPage, /Member not found/);
  assert.match(memberParentsPage, /ModuleAlert/);
  assert.match(memberParentsPage, /tone="danger"/);
  assert.match(actions, /status: "error"/);
  assert.match(actions, /status: "missing"/);
  assert.match(actions, /Unable to load member/);
  assert.match(actions, /Unable to load linked parents/);
});

pass("parents directory/edit/children pages do not query parents client-side", () => {
  for (const source of [parentsListPage, parentEditPage, parentChildrenPage]) {
    assert.doesNotMatch(source, /supabaseClient/);
    assert.doesNotMatch(source, /\.from\(["']parents["']\)/);
    assert.doesNotMatch(source, /\.from\(["']members_parents["']\)/);
    assert.match(source, /unavailable/i);
  }
});

console.log("\nAll member-parents security contract checks passed.");
