/**
 * Run: npx --yes tsx app/dashboard/parents/_lib/parent-guardians-security.contract.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(path: string) {
  return readFileSync(resolve(path), "utf8");
}

const importActions = read("app/dashboard/parents/_lib/parent-import-actions.ts");
const importPlan = read("app/dashboard/parents/_lib/parent-import-plan.ts");
const memberImport = read("app/dashboard/members/import/_lib/import-actions.ts");
const migration = read("supabase/migrations/20261223110000_parents_guardians_v1.sql");
const management = read("app/dashboard/parents/_lib/parent-management-actions.ts");

assert.match(importActions, /requireClubManager/);
assert.match(importActions, /\.eq\("club_id", clubId\)/);
assert.match(importActions, /apply_parent_import_batch/);
assert.match(importActions, /readParentManagementWritesEnabled/);
assert.match(importActions, /canonicalParentImportKey/);
assert.match(importActions, /\.range\(/);
assert.doesNotMatch(importActions, /auth\.admin\.createUser/);
assert.match(importPlan, /existingCandidates/);
assert.match(importPlan, /link_batch/);
assert.doesNotMatch(memberImport, /apply_parent_import_batch/);
assert.match(migration, /PREPARED ONLY/);
assert.match(migration, /max_active_parents integer not null default 2/);
assert.match(migration, /where members\.id = new\.member_id\s+for update/);
assert.match(migration, /link_batch/);
assert.match(migration, /enable row level security/);
assert.doesNotMatch(migration, /USING \(true\)/);
assert.match(management, /createParentContact/);
assert.match(management, /rejectDuplicateCreate/);
assert.match(management, /matchParentCreateDuplicates/);
assert.match(management, /\.eq\("club_id", clubId\)/);
assert.doesNotMatch(management, /identity_id/);

console.log("Parents and guardians security contract checks passed.");
