/**
 * Run: npx --yes tsx --test app/dashboard/members/import/_lib/selection.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { planParentImport } from "./parents";
import {
  clearIneligibleImportSelection,
  defaultImportRowSelected,
  isMemberImportRowEligible,
} from "./selection";
import type {
  DuplicateClass,
  ImportRow,
  PlannedAction,
  ValidationIssue,
} from "./types";

function makeRow(partial: {
  duplicateClass?: DuplicateClass;
  plannedAction?: PlannedAction;
  issues?: ValidationIssue[];
  parentStatus?: "none" | "deferred" | "review";
  selected?: boolean;
  rowNumber?: number;
}): ImportRow {
  const parentStatus = partial.parentStatus ?? "none";
  const parentPlan =
    parentStatus === "none"
      ? planParentImport(null)
      : parentStatus === "deferred"
        ? planParentImport("Horvat Marko")
        : planParentImport("Horvat Marko i Horvat Ana");

  return {
    rowNumber: partial.rowNumber ?? 2,
    source: {},
    mapped: {
      external_code: null,
      first_name: "Marko",
      last_name: "Horvat",
      parent_names_raw: parentPlan.raw,
      date_of_birth: "2010-01-01",
      gender: null,
      oib: null,
      phone: null,
      address: null,
      email: "marko@example.com",
      nameParse: null,
    },
    issues: partial.issues ?? [],
    duplicateClass: partial.duplicateClass ?? "NEW",
    matches: [],
    plannedAction: partial.plannedAction ?? "import_as_new",
    parentPlan,
    schemaUnsupported: [],
    selected: partial.selected ?? false,
  };
}

describe("Import 1.7 member-only selection", () => {
  it("New + parent none → selected", () => {
    const row = makeRow({ parentStatus: "none" });
    assert.equal(row.parentPlan.status, "none");
    assert.equal(isMemberImportRowEligible(row), true);
    assert.equal(defaultImportRowSelected(row), true);
    assert.equal(row.parentPlan.willCreateAuthUser, false);
  });

  it("New + parent deferred → selected", () => {
    const row = makeRow({ parentStatus: "deferred" });
    assert.equal(row.parentPlan.status, "deferred");
    assert.equal(isMemberImportRowEligible(row), true);
    assert.equal(defaultImportRowSelected(row), true);
    assert.equal(row.parentPlan.willCreateAuthUser, false);
  });

  it("New + parent review → selected (member only)", () => {
    const row = makeRow({ parentStatus: "review" });
    assert.equal(row.parentPlan.status, "review");
    assert.equal(isMemberImportRowEligible(row), true);
    assert.equal(defaultImportRowSelected(row), true);
    assert.equal(row.parentPlan.willCreateAuthUser, false);
    assert.match(row.parentPlan.note, /do not auto-split/i);
    assert.match(row.parentPlan.note, /never creates parent Auth users/i);
  });

  it("New + validation error → excluded", () => {
    const row = makeRow({
      issues: [
        {
          field: "first_name",
          severity: "error",
          code: "required_first_name",
          message: "First name is required",
        },
      ],
    });
    assert.equal(isMemberImportRowEligible(row), false);
    assert.equal(defaultImportRowSelected(row), false);
  });

  it("Possible match → excluded", () => {
    const row = makeRow({
      duplicateClass: "POSSIBLE_DUPLICATE",
      plannedAction: "review_existing",
    });
    assert.equal(isMemberImportRowEligible(row), false);
  });

  it("Confirmed match → excluded", () => {
    const row = makeRow({
      duplicateClass: "EXACT_MATCH",
      plannedAction: "review_existing",
    });
    assert.equal(isMemberImportRowEligible(row), false);
  });

  it("Invalid → excluded", () => {
    const row = makeRow({
      duplicateClass: "INVALID",
      plannedAction: "skip",
      issues: [
        {
          field: "email",
          severity: "error",
          code: "invalid_email",
          message: "bad",
        },
      ],
    });
    assert.equal(isMemberImportRowEligible(row), false);
  });

  it("Non-import_as_new action → excluded", () => {
    const row = makeRow({
      duplicateClass: "NEW",
      plannedAction: "update_existing_unavailable",
    });
    assert.equal(isMemberImportRowEligible(row), false);
  });

  it("clearIneligibleImportSelection rejects manipulated duplicate selection", () => {
    const rows = [
      makeRow({
        rowNumber: 2,
        parentStatus: "review",
        selected: true,
      }),
      makeRow({
        rowNumber: 3,
        duplicateClass: "POSSIBLE_DUPLICATE",
        plannedAction: "review_existing",
        selected: true, // manipulated client
      }),
      makeRow({
        rowNumber: 4,
        duplicateClass: "EXACT_MATCH",
        plannedAction: "import_as_new", // forged action
        selected: true,
      }),
      makeRow({
        rowNumber: 5,
        duplicateClass: "INVALID",
        plannedAction: "skip",
        selected: true,
      }),
    ];
    const cleaned = clearIneligibleImportSelection(rows);
    assert.equal(cleaned[0]!.selected, true);
    assert.equal(cleaned[0]!.parentPlan.status, "review");
    assert.equal(cleaned[1]!.selected, false);
    assert.equal(cleaned[2]!.selected, false);
    assert.equal(cleaned[3]!.selected, false);
  });

  it("parent review never implies Auth / invitations", () => {
    for (const status of ["none", "deferred", "review"] as const) {
      const row = makeRow({ parentStatus: status });
      assert.equal(row.parentPlan.willCreateAuthUser, false);
      assert.match(row.parentPlan.note, /never creates parent Auth users/i);
      assert.match(row.parentPlan.note, /never sends invitations/i);
    }
  });
});
