/**
 * Members Import 1.6 — Agent 3 isolated TS integration / security checks.
 *
 * Scenarios 21–23 (pure app layers). SQL scenarios 1–20 live under
 * supabase/ci/members_import_1_6/ and scripts/ci-members-import-1-6-isolated.sh.
 *
 * Run:
 *   npx --yes tsx --test app/dashboard/members/import/_lib/__integration__/import-1-6-integration.test.ts
 *
 * Synthetic data only. Never production / Auth / Resend.
 */
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

import {
  buildImportPayloadFingerprint,
  createImportRunId,
  createImportRunIdentity,
  isSameImportRunAttempt,
} from "../idempotency";
import { persistImportMembersBatch } from "../persist-members";
import { recheckImportRows } from "../preflight-recheck";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  type ImportRow,
  type ParentImportPlan,
} from "../types";

const CLUB_ID = "11111111-1111-4111-8111-111111111111";

const deferredParent: ParentImportPlan = {
  raw: null,
  status: "deferred",
  note: "Parents not inserted while gated.",
  willCreateAuthUser: false,
};

function makeRow(
  partial: Partial<ImportRow> & { rowNumber: number }
): ImportRow {
  return {
    source: {},
    mapped: {
      external_code: `S-${partial.rowNumber}`,
      first_name: "Ana",
      last_name: "Horvat",
      parent_names_raw: "Parent Name",
      date_of_birth: "2012-01-01",
      gender: "ženski",
      oib: "00000000001",
      phone: "+38591111111",
      address: "Test Street 1",
      email: `ana.${partial.rowNumber}@example.test`,
      nameParse: {
        firstName: "Ana",
        lastName: "Horvat",
        ambiguous: false,
        raw: "Horvat Ana",
      },
    },
    issues: [],
    duplicateClass: "NEW",
    matches: [],
    plannedAction: "import_as_new",
    parentPlan: deferredParent,
    schemaUnsupported: [],
    selected: true,
    ...partial,
  };
}

function read(rel: string) {
  return readFileSync(resolve(rel), "utf8");
}

describe("Import 1.6 scenario 21 — write gate stays false", () => {
  it("IMPORT_PRODUCTION_WRITES_ENABLED remains false", () => {
    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
  });

  it("types.ts source still exports false (no flip)", () => {
    const types = read("app/dashboard/members/import/_lib/types.ts");
    assert.match(
      types,
      /export const IMPORT_PRODUCTION_WRITES_ENABLED = false/
    );
  });
});

describe("Import 1.6 scenario 22 — persist gate refuses live inserts", () => {
  it("persistImportMembersBatch never persists while gated", () => {
    const result = persistImportMembersBatch({
      clubId: CLUB_ID,
      rows: [makeRow({ rowNumber: 2 }), makeRow({ rowNumber: 3 })],
    });

    assert.equal(result.persisted, false);
    assert.equal(result.mode, "dry_run");
    assert.ok(result.outcomes.every((o) => o.persisted === false));
    assert.ok(result.outcomes.every((o) => o.status === "dry_run"));
    assert.match(result.message, /IMPORT_PRODUCTION_WRITES_ENABLED=false/);
  });

  it("persist + execute modules never call createMember / auth.admin / invite", () => {
    const persist = read(
      "app/dashboard/members/import/_lib/persist-members.ts"
    );
    const execute = read("app/dashboard/members/import/_lib/execute.ts");
    const actions = read(
      "app/dashboard/members/import/_lib/import-actions.ts"
    );
    const parents = read("app/dashboard/members/import/_lib/parents.ts");

    for (const src of [persist, execute, actions, parents]) {
      assert.doesNotMatch(src, /createMember\s*\(/);
      assert.doesNotMatch(src, /auth\.admin\./);
      assert.doesNotMatch(src, /inviteUserByEmail/);
    }

    assert.match(parents, /willCreateAuthUser:\s*false/);
  });

  it("idempotency helpers mint run identity without DB I/O", () => {
    const runId = createImportRunId();
    const fp = buildImportPayloadFingerprint({
      clubId: CLUB_ID,
      eligibleRowNumbers: [1, 2, 3],
      rowIdentityKeys: [
        { rowNumber: 1, oib: "00000000001", external_code: "S-1" },
        { rowNumber: 2, oib: null, external_code: "S-2" },
      ],
    });
    const identity = createImportRunIdentity({
      clubId: CLUB_ID,
      runId,
      fingerprintInput: {
        clubId: CLUB_ID,
        eligibleRowNumbers: [1, 2, 3],
        rowIdentityKeys: [
          { rowNumber: 1, oib: "00000000001", external_code: "S-1" },
          { rowNumber: 2, oib: null, external_code: "S-2" },
        ],
      },
    });

    assert.equal(identity.payloadFingerprint, fp);
    assert.equal(
      isSameImportRunAttempt(identity, {
        ...identity,
        payloadFingerprint: fp,
      }),
      true
    );
    assert.equal(
      isSameImportRunAttempt(identity, {
        ...identity,
        payloadFingerprint: "deadbeef",
      }),
      false
    );
  });
});

describe("Import 1.6 scenario 23 — preflight fail-closed", () => {
  it("incomplete roster blocks all selected rows", () => {
    const result = recheckImportRows(
      [
        {
          rowNumber: 2,
          selected: true,
          mapped: makeRow({ rowNumber: 2 }).mapped,
          issues: [],
        },
        {
          rowNumber: 3,
          selected: true,
          mapped: makeRow({ rowNumber: 3 }).mapped,
          issues: [],
        },
      ],
      [],
      { rosterComplete: false }
    );

    assert.equal(result.ok, false);
    assert.equal(result.rosterComplete, false);
    assert.equal(result.eligibleRowNumbers.length, 0);
    assert.equal(result.blockedRows.length, 2);
    assert.match(result.blockedRows[0]!.reason, /Roster incomplete/i);
  });
});

describe("Import 1.6 CI harness presence (Agent 3 ownership)", () => {
  it("keeps SQL fixtures under supabase/ci/members_import_1_6 (not migrations)", () => {
    assert.equal(
      existsSync("supabase/ci/members_import_1_6/00_synthetic_schema.sql"),
      true
    );
    assert.equal(
      existsSync("supabase/ci/members_import_1_6/01_import_rpc_harness.sql"),
      true
    );
    assert.equal(
      existsSync("supabase/ci/members_import_1_6/02_scenarios.sql"),
      true
    );
    assert.equal(
      existsSync("scripts/ci-members-import-1-6-isolated.sh"),
      true
    );

    const harness = read(
      "supabase/ci/members_import_1_6/01_import_rpc_harness.sql"
    );
    assert.match(harness, /production DRAFT|production draft/i);
    assert.match(harness, /NOT for supabase\/migrations/i);
    assert.match(
      harness,
      /members-import-1-6-bulk-rpc-draft\.sql/
    );

    const draft = read(
      "docs/migrations/members-import-1-6-bulk-rpc-draft.sql"
    );
    assert.match(draft, /private\.member_import_settings/);
    assert.match(draft, /writes_disabled/);
    assert.match(draft, /fingerprint_mismatch/);
    assert.match(draft, /v_max_rows constant integer := 500/);
    assert.match(draft, /stale_pending/);
    assert.equal(
      existsSync("docs/migrations/members-import-1-4-bulk-rpc-draft.sql"),
      true
    );
  });

  it("synthetic schema encodes members_email_key + family_contact_email", () => {
    const schema = read(
      "supabase/ci/members_import_1_6/00_synthetic_schema.sql"
    );
    assert.match(schema, /members_email_key/);
    assert.match(schema, /family_contact_email/);
    assert.match(schema, /private\.can_manage_club/);
    assert.match(schema, /NEVER point at production/i);
  });
});
