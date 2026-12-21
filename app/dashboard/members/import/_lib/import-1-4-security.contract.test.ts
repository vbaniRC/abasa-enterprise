/**
 * Members Import 1.4 — security contract suite (Agent 5).
 * Run: npx tsx --test app/dashboard/members/import/_lib/import-1-4-security.contract.test.ts
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

function read(rel: string) {
  return readFileSync(resolve(rel), "utf8");
}

const root = "app/dashboard/members/import";

describe("Import 1.4 security contracts", () => {
  it("keeps IMPORT_PRODUCTION_WRITES_ENABLED false", () => {
    const types = read(`${root}/_lib/types.ts`);
    assert.match(types, /export const IMPORT_PRODUCTION_WRITES_ENABLED = false/);
  });

  it("persist-members never calls createMember or Auth admin", () => {
    const persist = read(`${root}/_lib/persist-members.ts`);
    assert.doesNotMatch(persist, /from ["']@\/app\/dashboard\/members\/actions["']/);
    assert.doesNotMatch(persist, /createMember\s*\(/);
    assert.doesNotMatch(persist, /auth\.admin\./);
    assert.doesNotMatch(persist, /inviteUserByEmail|sendInvite/);
    assert.match(persist, /IMPORT_PRODUCTION_WRITES_ENABLED/);
    assert.match(persist, /NEVER strip/);
  });

  it("import-actions require manager authz and server club_id", () => {
    const actions = read(`${root}/_lib/import-actions.ts`);
    assert.match(actions, /getDashboardAccess/);
    assert.match(actions, /canManageClub/);
    assert.match(actions, /const clubId = access\.clubId/);
    assert.match(actions, /prepareImportRowsForExecute/);
    assert.match(actions, /createImportRunId/);
    assert.doesNotMatch(actions, /formData\.get\(\s*["']club_id["']\s*\)/);
  });

  it("execute fail-closes if persisted flips true while gated", () => {
    const execute = read(`${root}/_lib/execute.ts`);
    assert.match(execute, /persistImportMembersBatch/);
    assert.match(execute, /persisted = false/);
    assert.match(
      execute,
      /Refusing executeMemberImport result with persisted=true/
    );
  });

  it("parent planning never creates Auth users", () => {
    const parents = read(`${root}/_lib/parents.ts`);
    assert.match(parents, /willCreateAuthUser:\s*false/);
    assert.doesNotMatch(parents, /willCreateAuthUser:\s*true/);
  });

  it("draft RPC / parent club_id SQL stay outside supabase/migrations", () => {
    const bulk = read(
      "docs/migrations/members-import-1-4-bulk-rpc-draft.sql"
    );
    const bulk16 = read(
      "docs/migrations/members-import-1-6-bulk-rpc-draft.sql"
    );
    const parent = read(
      "docs/migrations/members-import-1-4-parent-club-id-draft.sql"
    );
    assert.match(bulk, /DO NOT APPLY/i);
    assert.match(bulk16, /DO NOT APPLY/i);
    assert.match(parent, /DO NOT APPLY|draft|not applied/i);
  });

  it("wizard confirm uses server dry-run and refuses persisted results", () => {
    const wizard = read(`${root}/_components/ImportWizard.tsx`);
    assert.match(wizard, /runMemberImportDryRun/);
    assert.match(wizard, /persisted/);
    assert.doesNotMatch(wizard, /executeMemberImportDryRun/);
    const call = wizard.indexOf("await runMemberImportTestLive(");
    const gate = wizard.indexOf("if (!liveControlEnabled)");
    assert.ok(call > gate && gate !== -1);
    assert.match(wizard, /testLiveWritesEnabled = false/);
    assert.match(wizard, /managerImportEnabled = false/);
    assert.doesNotMatch(wizard, /testLiveWritesEnabled=\{true\}/);
    assert.match(wizard, /await runMemberImportLive\(/);
    assert.doesNotMatch(wizard, /ABASA_PRODUCTION_LIVE_IMPORT_EXPIRES_AT/);
    const live = read(`${root}/_lib/import-actions.ts`);
    assert.match(live, /function liveCollisionRefusal/);
    assert.match(live, /\/exact match\/i\.test\(block\.reason\)/);
    assert.match(live, /MANUAL_DECISION_REFUSAL/);
    const liveFn = live.slice(live.indexOf("export async function runMemberImportLive"));
    const deployment = liveFn.indexOf("productionImportDeploymentAllowed");
    const confirmation = liveFn.indexOf("MANAGER_LIVE_CONFIRMATION");
    const reviewed = liveFn.indexOf("reviewedPlanMatches");
    const rpc = liveFn.indexOf("rpcClient.rpc");
    assert.ok(
      deployment !== -1 &&
        confirmation > deployment &&
        reviewed > confirmation &&
        rpc > reviewed
    );
    assert.doesNotMatch(liveFn, /isApprovedProductionLivePayload/);
    assert.doesNotMatch(liveFn, /resolveMemberImportLiveGate/);
  });
});
