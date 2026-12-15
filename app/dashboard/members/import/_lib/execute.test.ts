/**
 * Synthetic tests for Members Import 1.4 execute (dry-run only).
 * Run: npx tsx --test app/dashboard/members/import/_lib/execute.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  executeMemberImport,
  plannedActionAllowsFuturePersist,
  resolveSafeMode,
} from "./execute";
import { MEMBERS_IDENTITY_COLUMNS_ENABLED } from "../../_lib/schema-extension";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  SCHEMA_UNSUPPORTED_FIELDS,
  type ImportRow,
  type ParentImportPlan,
} from "./types";

const deferredParent: ParentImportPlan = {
  raw: null,
  status: "deferred",
  note: "Parents not inserted in Import 1.4.",
  willCreateAuthUser: false,
};

function baseMapped(
  overrides: Partial<ImportRow["mapped"]> = {}
): ImportRow["mapped"] {
  return {
    external_code: "S-100",
    first_name: "Test",
    last_name: "Member",
    parent_names_raw: null,
    date_of_birth: "2012-01-01",
    gender: null,
    oib: null,
    phone: null,
    address: null,
    email: "member@example.test",
    nameParse: {
      firstName: "Test",
      lastName: "Member",
      ambiguous: false,
      raw: "Member Test",
    },
    ...overrides,
  };
}

function makeRow(partial: Partial<ImportRow> & { rowNumber: number }): ImportRow {
  return {
    source: {},
    mapped: baseMapped(),
    issues: [],
    duplicateClass: "NEW",
    matches: [],
    plannedAction: "import_as_new",
    parentPlan: deferredParent,
    schemaUnsupported: ["external_code", "oib", "gender", "address"],
    selected: true,
    ...partial,
  };
}

describe("executeMemberImport (gated)", () => {
  it("IMPORT_PRODUCTION_WRITES_ENABLED remains false", () => {
    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
  });

  it("MEMBERS_IDENTITY_COLUMNS_ENABLED is true", () => {
    assert.equal(MEMBERS_IDENTITY_COLUMNS_ENABLED, true);
  });

  it("SCHEMA_UNSUPPORTED_FIELDS is empty while identity columns are enabled", () => {
    assert.deepEqual([...SCHEMA_UNSUPPORTED_FIELDS], []);
  });

  it("resolveSafeMode coerces live → dry_run while gate is false", () => {
    assert.equal(resolveSafeMode("live"), "dry_run");
    assert.equal(resolveSafeMode("dry_run"), "dry_run");
    assert.equal(resolveSafeMode("disabled_production"), "disabled_production");
  });

  it("dry_run never sets persisted=true and mentions persist plan", () => {
    const result = executeMemberImport({
      clubId: "00000000-0000-4000-8000-000000000001",
      mode: "dry_run",
      rows: [
        makeRow({
          rowNumber: 1,
          plannedAction: "import_as_new",
          selected: true,
        }),
      ],
    });

    assert.equal(result.persisted, false);
    assert.equal(result.mode, "dry_run");
    assert.equal(result.imported, 1);
    assert.equal(result.skipped, 0);
    assert.equal(result.failed, 0);
    assert.equal(result.needsReview, 0);
    assert.equal(result.rowResults[0]?.status, "dry_run");
    assert.match(result.message, /idempotency/i);
    assert.match(result.message, /Parent rows are not inserted/i);
    assert.match(result.message, /Persist plan/i);
    assert.match(result.message, /would-be member payloads/i);
  });

  it("live mode request is coerced and still refuses persistence", () => {
    const result = executeMemberImport({
      clubId: "00000000-0000-4000-8000-000000000002",
      mode: "live",
      rows: [makeRow({ rowNumber: 1 })],
    });
    assert.equal(result.mode, "dry_run");
    assert.equal(result.persisted, false);
  });

  it("disabled_production mode still refuses persistence", () => {
    const result = executeMemberImport({
      clubId: "client-supplied-club-must-be-ignored-for-writes",
      mode: "disabled_production",
      rows: [makeRow({ rowNumber: 2 })],
    });

    assert.equal(result.persisted, false);
    assert.equal(result.mode, "disabled_production");
    assert.equal(result.imported, 1);
  });

  it("counts: import / skip / failed / needs_review / update unavailable", () => {
    const rows: ImportRow[] = [
      makeRow({
        rowNumber: 1,
        plannedAction: "import_as_new",
        selected: true,
        duplicateClass: "NEW",
      }),
      makeRow({
        rowNumber: 2,
        plannedAction: "skip",
        selected: true,
        duplicateClass: "EXACT_MATCH",
      }),
      makeRow({
        rowNumber: 3,
        plannedAction: "import_as_new",
        selected: true,
        duplicateClass: "INVALID",
        issues: [
          {
            field: "email",
            severity: "error",
            code: "invalid_email",
            message: "Invalid email",
          },
        ],
      }),
      makeRow({
        rowNumber: 4,
        plannedAction: "review_existing",
        selected: true,
        duplicateClass: "POSSIBLE_DUPLICATE",
      }),
      makeRow({
        rowNumber: 5,
        plannedAction: "update_existing_unavailable",
        selected: true,
        duplicateClass: "EXACT_MATCH",
      }),
      makeRow({
        rowNumber: 6,
        plannedAction: "import_as_new",
        selected: false,
        duplicateClass: "NEW",
      }),
    ];

    const result = executeMemberImport({
      clubId: "00000000-0000-4000-8000-000000000099",
      mode: "dry_run",
      rows,
    });

    assert.equal(result.persisted, false);
    assert.equal(result.imported, 1);
    assert.equal(result.skipped, 3); // skip + update_unavailable + unselected
    assert.equal(result.failed, 1);
    assert.equal(result.needsReview, 1);
    assert.equal(result.rowResults.length, 6);

    assert.equal(result.rowResults[0]?.status, "dry_run");
    assert.equal(result.rowResults[1]?.status, "skipped");
    assert.equal(result.rowResults[2]?.status, "failed");
    assert.equal(result.rowResults[3]?.status, "needs_review");
    assert.equal(result.rowResults[4]?.status, "skipped");
    assert.match(result.rowResults[4]?.detail ?? "", /Update-existing/i);
    assert.equal(result.rowResults[5]?.status, "skipped");
  });

  it("empty selection yields zero counts and persisted false", () => {
    const result = executeMemberImport({
      clubId: "00000000-0000-4000-8000-000000000000",
      mode: "dry_run",
      rows: [],
    });

    assert.equal(result.persisted, false);
    assert.equal(result.imported, 0);
    assert.equal(result.skipped, 0);
    assert.equal(result.failed, 0);
    assert.equal(result.needsReview, 0);
    assert.deepEqual(result.rowResults, []);
  });

  it("plannedActionAllowsFuturePersist only for import_as_new", () => {
    assert.equal(plannedActionAllowsFuturePersist("import_as_new"), true);
    assert.equal(plannedActionAllowsFuturePersist("skip"), false);
    assert.equal(plannedActionAllowsFuturePersist("review_existing"), false);
    assert.equal(
      plannedActionAllowsFuturePersist("update_existing_unavailable"),
      false
    );
  });

  it("message documents idempotency and no production writes", () => {
    const result = executeMemberImport({
      clubId: "club",
      mode: "dry_run",
      rows: [],
    });
    assert.equal(result.persisted, false);
    assert.match(result.message, /Identity columns enabled/i);
    assert.match(result.message, /oib\/external_code/i);
    assert.match(result.message, /IMPORT_PRODUCTION_WRITES_ENABLED=false/);
  });
});
