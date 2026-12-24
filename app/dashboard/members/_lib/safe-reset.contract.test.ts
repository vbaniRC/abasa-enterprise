/**
 * Run: npx tsx --test app/dashboard/members/_lib/safe-reset.contract.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

import {
  MEMBERS_SAFE_RESET_CONFIRMATION,
  readMembersSafeResetWritesEnabled,
} from "./safe-reset-gate";

function read(rel: string) {
  return readFileSync(resolve(rel), "utf8");
}

const actions = read("app/dashboard/members/_lib/safe-reset-actions.ts");
const ui = read("app/dashboard/members/_components/MembersSafeResetDangerZone.tsx");
const page = read("app/dashboard/members/page.tsx");
const migration = read(
  "supabase/migrations/20261224150000_members_safe_reset_v1.sql"
);
const importTypes = read("app/dashboard/members/import/_lib/types.ts");

describe("Members Safe Reset contract", () => {
  it("keeps the write gate closed unless the env value is exactly true", () => {
    assert.equal(readMembersSafeResetWritesEnabled({}), false);
    assert.equal(
      readMembersSafeResetWritesEnabled({
        MEMBERS_SAFE_RESET_WRITES_ENABLED: "TRUE",
      }),
      false
    );
    assert.equal(
      readMembersSafeResetWritesEnabled({
        MEMBERS_SAFE_RESET_WRITES_ENABLED: "true",
      }),
      true
    );
  });

  it("uses owner authorization and server club identity", () => {
    assert.match(actions, /requireSafeResetOwner/);
    assert.match(actions, /isClubOwnerProfile/);
    assert.match(actions, /ownerBeforeExecute/);
    assert.match(actions, /clientClubId/);
    assert.match(actions, /getMembersAuthClient/);
    assert.doesNotMatch(actions, /requireClubManager/);
    assert.doesNotMatch(actions, /getMembersAdminClient/);
    assert.match(actions, /preflight_members_safe_reset/);
    assert.match(actions, /execute_members_safe_reset/);
    assert.match(actions, /getMembersAuthClient/);
  });

  it("validates the exact confirmation and rejects a missing preflight", () => {
    assert.equal(MEMBERS_SAFE_RESET_CONFIRMATION, "RESET CLUB MEMBERS");
    assert.match(actions, /MEMBERS_SAFE_RESET_CONFIRMATION/);
    assert.match(actions, /stale_preflight/);
    assert.match(migration, /RESET CLUB MEMBERS/);
    assert.match(migration, /private\.members_safe_reset_authorize/);
    assert.match(migration, /p\.role = 'owner'/);
    assert.match(migration, /coalesce\(p\.is_owner, false\)/);
    assert.doesNotMatch(migration, /\(select private\.can_manage_club\(\)\)/);
    assert.match(migration, /members_safe_reset_constraints_ok/);
    assert.match(migration, /pg_try_advisory_xact_lock/);
    assert.match(migration, /lock table public\.members in share row exclusive mode/);
    assert.match(migration, /count\(\*\) filter \(where protected and active\)/);
    assert.match(ui, /resetInFlight/);
    assert.match(migration, /writes_enabled boolean not null default false/);
    assert.doesNotMatch(migration, /delete from public\.training_session_members/i);
    assert.doesNotMatch(migration, /delete from public\.parents/i);
    assert.doesNotMatch(migration, /delete from public\.payments/i);
  });

  it("renders the Danger Zone with accurate reset terminology", () => {
    assert.match(page, /MembersSafeResetDangerZone/);
    assert.match(page, /isClubOwnerProfile/);
    assert.match(page, /canResetClubMembers/);
    assert.match(ui, /Danger Zone/);
    assert.match(ui, /Reset Club Members/);
    assert.match(ui, /DANGER: CLUB MEMBERS RESET/);
    assert.match(ui, /Permanently Reset Club Members/);
    assert.match(ui, /MEMBERS_SAFE_RESET_CONFIRMATION/);
    assert.doesNotMatch(ui, /Delete All Members/);
    assert.doesNotMatch(ui, /window\.confirm/);
    assert.match(ui, /role="dialog"/);
  });

  it("does not open the existing members import write gate", () => {
    assert.match(
      importTypes,
      /export const IMPORT_PRODUCTION_WRITES_ENABLED = false/
    );
  });
});
