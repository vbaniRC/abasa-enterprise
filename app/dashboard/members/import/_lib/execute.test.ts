/**
 * Synthetic tests for Members Import 1.0 execute (dry-run only).
 * Run: npx --yes tsx app/dashboard/members/import/_lib/execute.test.ts
 */
import assert from "node:assert/strict";

import {
  executeMemberImport,
  plannedActionAllowsFuturePersist,
} from "./execute";
import { MEMBERS_IDENTITY_COLUMNS_ENABLED } from "../../_lib/schema-extension";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  SCHEMA_UNSUPPORTED_FIELDS,
  type ImportRow,
  type ParentImportPlan,
} from "./types";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const deferredParent: ParentImportPlan = {
  raw: null,
  status: "deferred",
  note: "Parents not inserted in Import 1.0.",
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

pass("IMPORT_PRODUCTION_WRITES_ENABLED remains false", () => {
  assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
});

pass("MEMBERS_IDENTITY_COLUMNS_ENABLED remains false", () => {
  assert.equal(MEMBERS_IDENTITY_COLUMNS_ENABLED, false);
});

pass("SCHEMA_UNSUPPORTED_FIELDS lists four identity fields while flag is false", () => {
  assert.deepEqual(
    [...SCHEMA_UNSUPPORTED_FIELDS].sort(),
    ["address", "external_code", "gender", "oib"].sort()
  );
});

pass("dry_run never sets persisted=true", () => {
  const result = executeMemberImport({
    clubId: "00000000-0000-4000-8000-000000000001",
    mode: "dry_run",
    rows: [
      makeRow({ rowNumber: 1, plannedAction: "import_as_new", selected: true }),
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
});

pass("disabled_production mode still refuses persistence", () => {
  const result = executeMemberImport({
    clubId: "client-supplied-club-must-be-ignored-for-writes",
    mode: "disabled_production",
    rows: [makeRow({ rowNumber: 2 })],
  });

  assert.equal(result.persisted, false);
  assert.equal(result.mode, "disabled_production");
  assert.equal(result.imported, 1);
});

pass("counts: import / skip / failed / needs_review / update unavailable", () => {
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

pass("empty selection yields zero counts and persisted false", () => {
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

pass("plannedActionAllowsFuturePersist only for import_as_new", () => {
  assert.equal(plannedActionAllowsFuturePersist("import_as_new"), true);
  assert.equal(plannedActionAllowsFuturePersist("skip"), false);
  assert.equal(plannedActionAllowsFuturePersist("review_existing"), false);
  assert.equal(
    plannedActionAllowsFuturePersist("update_existing_unavailable"),
    false
  );
});

pass("message documents idempotency and no production writes", () => {
  const result = executeMemberImport({
    clubId: "club",
    mode: "dry_run",
    rows: [],
  });
  assert.equal(result.persisted, false);
  assert.match(result.message, /oib and external_code/i);
  assert.match(result.message, /IMPORT_PRODUCTION_WRITES_ENABLED=false/);
});

console.log("\nAll execute tests passed.");
