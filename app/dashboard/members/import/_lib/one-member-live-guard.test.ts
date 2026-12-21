/**
 * Application decision for the temporary one-member live guard.
 * No database and no production environment.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { resolveMemberImportLiveGate } from "./general-member-import";
import { interpretLiveImportResponse } from "./live-import-ui";
import {
  APPROVED_ONE_MEMBER,
  decideOneMemberLiveRpc,
  isApprovedOneMemberPayload,
  ONE_MEMBER_CONSUMED_MESSAGE,
  ONE_MEMBER_EXPIRED_MESSAGE,
  ONE_MEMBER_INACTIVE_MESSAGE,
  ONE_MEMBER_LIVE_CLUB_ID,
  ONE_MEMBER_REJECTED_MESSAGE,
  parseOneMemberGuardStatus,
  type OneMemberGuardView,
} from "./one-member-live-guard";
import type { ImportMemberPersistPayload } from "./types";

const RUN = "11111111-1111-4111-8111-111111111111";
const OTHER_RUN = "22222222-2222-4222-8222-222222222222";

function payload(
  patch: Partial<ImportMemberPersistPayload> = {}
): ImportMemberPersistPayload {
  return {
    club_id: ONE_MEMBER_LIVE_CLUB_ID,
    first_name: APPROVED_ONE_MEMBER.first_name,
    last_name: APPROVED_ONE_MEMBER.last_name,
    external_code: APPROVED_ONE_MEMBER.external_code,
    date_of_birth: APPROVED_ONE_MEMBER.date_of_birth,
    email: null,
    family_contact_email: null,
    phone: null,
    oib: null,
    gender: null,
    address: null,
    active: true,
    email_disposition: "none",
    ...patch,
  };
}

function items(patch: Partial<ImportMemberPersistPayload> = {}) {
  return [{ payload: payload(patch) }];
}

function decide(
  status: OneMemberGuardView,
  rowItems = items(),
  clubId = ONE_MEMBER_LIVE_CLUB_ID,
  runId = RUN
) {
  return decideOneMemberLiveRpc({ status, items: rowItems, clubId, runId });
}

test("exact approved payload is the only active match", () => {
  assert.equal(isApprovedOneMemberPayload(items(), ONE_MEMBER_LIVE_CLUB_ID), true);
  assert.equal(decide({ state: "active", consumedRunId: null }).allow, true);
});

test("a different name, code, or date of birth is rejected", () => {
  for (const patch of [
    { first_name: "Ana" },
    { last_name: "Horvat" },
    { external_code: "AURA-LIVE-002" },
    { date_of_birth: "2014-06-02" },
  ]) {
    const decision = decide({ state: "active", consumedRunId: null }, items(patch));
    assert.equal(decision.allow, false);
    if (!decision.allow) {
      assert.equal(decision.code, "authorization_inactive");
      assert.equal(decision.message, ONE_MEMBER_REJECTED_MESSAGE);
    }
  }
});

test("any non-empty optional identity field is rejected", () => {
  for (const patch of [
    { email: "maja@example.test", email_disposition: "member_email" as const },
    { family_contact_email: "family@example.test" },
    { phone: "091000000" },
    { oib: "12345678901" },
    { gender: "F" },
    { address: "Ulica 1" },
  ]) {
    assert.equal(
      decide({ state: "active", consumedRunId: null }, items(patch)).allow,
      false
    );
  }
  assert.equal(
    decide({ state: "active", consumedRunId: null }, items({ email: "   " })).allow,
    true
  );
});

test("zero rows and multiple rows are rejected", () => {
  assert.equal(
    decide({ state: "active", consumedRunId: null }, []).allow,
    false
  );
  assert.equal(
    decide({ state: "active", consumedRunId: null }, [
      ...items(),
      ...items({ external_code: "AURA-LIVE-002" }),
    ]).allow,
    false
  );
});

test("a forged club id is rejected", () => {
  const other = "11111111-1111-1111-1111-111111111111";
  assert.equal(
    decide({ state: "active", consumedRunId: null }, items({ club_id: other }), other)
      .allow,
    false
  );
  assert.equal(
    decide(
      { state: "active", consumedRunId: null },
      items({ club_id: other }),
      ONE_MEMBER_LIVE_CLUB_ID
    ).allow,
    false
  );
});

test("missing, expired, and wrong-club status fail closed", () => {
  const missing = decide({ state: "unavailable", consumedRunId: null });
  assert.equal(missing.allow, false);
  if (!missing.allow) assert.equal(missing.message, ONE_MEMBER_INACTIVE_MESSAGE);

  const wrong = decide({ state: "wrong_club", consumedRunId: null });
  assert.equal(wrong.allow, false);

  const expired = decide({ state: "expired", consumedRunId: null });
  assert.equal(expired.allow, false);
  if (!expired.allow) {
    assert.equal(expired.code, "authorization_expired");
    assert.equal(expired.message, ONE_MEMBER_EXPIRED_MESSAGE);
  }
});

test("an inactive guard does not apply the Maja restriction", () => {
  const decision = decide(
    { state: "inactive", consumedRunId: null },
    items({ first_name: "Lara", external_code: "OTHER-001", date_of_birth: null })
  );
  assert.equal(decision.allow, true);
});

test("consumption allows only the replay of that run", () => {
  const status: OneMemberGuardView = { state: "consumed", consumedRunId: RUN };
  assert.equal(decide(status).allow, true);
  const second = decide(status, items(), ONE_MEMBER_LIVE_CLUB_ID, OTHER_RUN);
  assert.equal(second.allow, false);
  if (!second.allow) assert.equal(second.message, ONE_MEMBER_CONSUMED_MESSAGE);
  assert.equal(
    decide(status, items({ first_name: "Ana" })).allow,
    false
  );
});

test("expired replay is allowed only for the consumed run", () => {
  assert.equal(
    decide({ state: "expired", consumedRunId: RUN }).allow,
    true
  );
  assert.equal(
    decide({ state: "expired", consumedRunId: RUN }, items(), ONE_MEMBER_LIVE_CLUB_ID, OTHER_RUN)
      .allow,
    false
  );
});

test("status parser fails closed on an unexpected payload", () => {
  assert.deepEqual(parseOneMemberGuardStatus(null, false), {
    state: "unavailable",
    consumedRunId: null,
  });
  assert.deepEqual(parseOneMemberGuardStatus({ state: "active" }, true), {
    state: "unavailable",
    consumedRunId: null,
  });
  assert.deepEqual(parseOneMemberGuardStatus({ state: "nope" }, false), {
    state: "unavailable",
    consumedRunId: null,
  });
  assert.deepEqual(
    parseOneMemberGuardStatus(
      { state: "consumed", consumed_run_id: RUN },
      false
    ),
    { state: "consumed", consumedRunId: RUN }
  );
});

test("general live disabled refuses before the import RPC", () => {
  assert.equal(
    resolveMemberImportLiveGate({
      general: { enabled: false, emergencyStop: false },
      trustedHostPassed: true,
      environmentMatched: true,
      legacyActive: false,
      generalWindowActive: true,
    }),
    "refused"
  );
  const actions = readFileSync(
    "app/dashboard/members/import/_lib/import-actions.ts",
    "utf8"
  );
  const liveFn = actions.slice(actions.indexOf("export async function runMemberImportLive"));
  assert.doesNotMatch(liveFn, /member_import_one_member_guard_status/);
  assert.doesNotMatch(liveFn, /resolveMemberImportLiveGate/);
  const reviewed = liveFn.indexOf("reviewedPlanMatches");
  const rpc = liveFn.indexOf("executeMemberImportLiveRpc");
  assert.ok(reviewed !== -1 && rpc > reviewed);
  assert.equal(
    interpretLiveImportResponse({
      ok: false,
      code: "one_member_rejected",
      persisted: false,
    }).kind,
    "closed_gate"
  );
});

test("the migration is manual, closed, and outside supabase/migrations", () => {
  const sql = readFileSync(
    "docs/migrations/members-import-1-8-one-member-live-guard.sql",
    "utf8"
  );
  assert.match(sql, /^begin;/m);
  assert.match(sql, /^commit;$/m);
  assert.match(sql, /interval '20 minutes'/);
  assert.match(sql, /for update/);
  assert.equal(/writes_enabled\s*=\s*true/i.test(sql), false);
  assert.equal(/emergency_stop\s*=\s*false/i.test(sql), false);
  assert.match(sql, /installed disabled/);
  assert.equal(
    readFileSync(
      "app/dashboard/members/import/_lib/import-actions.ts",
      "utf8"
    ).includes("ABASA_GENERAL_MEMBER_IMPORT=1"),
    false
  );
});
