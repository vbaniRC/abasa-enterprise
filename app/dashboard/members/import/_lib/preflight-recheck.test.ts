/**
 * Synthetic tests for Members Import 1.4 preflight recheck.
 * Run: npx --yes tsx --test app/dashboard/members/import/_lib/preflight-recheck.test.ts
 *
 * Synthetic data only — no real PII.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ExistingMemberCandidate } from "./duplicates";
import {
  findDuplicateImportRowNumbers,
  prepareImportRowsForExecute,
  recheckImportRows,
  type PreflightRecheckRow,
} from "./preflight-recheck";
import type { ImportRow, MappedImportValues, ValidationIssue } from "./types";

function mapped(
  partial: Partial<MappedImportValues> &
    Pick<MappedImportValues, "first_name" | "last_name">
): MappedImportValues {
  return {
    external_code: null,
    parent_names_raw: null,
    date_of_birth: null,
    gender: null,
    oib: null,
    phone: null,
    address: null,
    email: null,
    nameParse: null,
    ...partial,
  };
}

function row(
  partial: Omit<PreflightRecheckRow, "mapped" | "issues" | "selected"> & {
    mapped: MappedImportValues;
    issues?: ValidationIssue[];
    selected?: boolean;
  }
): PreflightRecheckRow {
  return {
    rowNumber: partial.rowNumber,
    selected: partial.selected ?? true,
    mapped: partial.mapped,
    issues: partial.issues ?? [],
  };
}

/** Synthetic valid OIB (checksum OK). */
const SYNTHETIC_VALID_OIB = "12345678903";

const existingAna: ExistingMemberCandidate = {
  id: 101,
  first_name: "Ana",
  last_name: "Horvat",
  email: "parent.ana@example.test",
  phone: "0911112222",
  date_of_birth: "2012-03-15",
  oib: SYNTHETIC_VALID_OIB,
  external_code: "M-1001",
};

const existingMarkoSharedEmail: ExistingMemberCandidate = {
  id: 303,
  first_name: "Marko",
  last_name: "Horvat",
  email: "parent.ana@example.test",
  phone: "0990001111",
  date_of_birth: "2014-01-20",
  oib: null,
  external_code: null,
};

describe("recheckImportRows fail-closed roster", () => {
  it("refuses all rows when rosterComplete is false", () => {
    const rows = [
      row({
        rowNumber: 2,
        mapped: mapped({
          first_name: "Petra",
          last_name: "Novak",
          date_of_birth: "2013-06-01",
        }),
      }),
      row({
        rowNumber: 3,
        mapped: mapped({
          first_name: "Iva",
          last_name: "Novak",
          date_of_birth: "2015-02-02",
        }),
      }),
    ];

    const result = recheckImportRows(rows, [], { rosterComplete: false });

    assert.equal(result.ok, false);
    assert.equal(result.rosterComplete, false);
    assert.deepEqual(result.eligibleRowNumbers, []);
    assert.equal(result.blockedRows.length, 2);
    assert.match(result.blockedRows[0].reason, /fail-closed|incomplete/i);
  });
});

describe("recheckImportRows eligibility", () => {
  it("keeps selected NEW rows eligible", () => {
    const rows = [
      row({
        rowNumber: 5,
        mapped: mapped({
          first_name: "Petra",
          last_name: "Novak",
          date_of_birth: "2013-06-01",
          email: "petra.novak@example.test",
        }),
      }),
    ];

    const result = recheckImportRows(rows, [existingAna], {
      rosterComplete: true,
    });

    assert.equal(result.ok, true);
    assert.equal(result.rosterComplete, true);
    assert.deepEqual(result.eligibleRowNumbers, [5]);
    assert.deepEqual(result.blockedRows, []);
  });

  it("blocks EXACT_MATCH (OIB) from eligible — never auto-merge", () => {
    const rows = [
      row({
        rowNumber: 7,
        mapped: mapped({
          first_name: "Ana",
          last_name: "Horvat",
          oib: SYNTHETIC_VALID_OIB,
          date_of_birth: "2012-03-15",
        }),
      }),
    ];

    const result = recheckImportRows(rows, [existingAna], {
      rosterComplete: true,
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.eligibleRowNumbers, []);
    assert.equal(result.blockedRows.length, 1);
    assert.equal(result.blockedRows[0].rowNumber, 7);
    assert.match(result.blockedRows[0].reason, /exact match|no auto-merge/i);
  });

  it("blocks EXACT_MATCH (external_code) from eligible", () => {
    const rows = [
      row({
        rowNumber: 8,
        mapped: mapped({
          first_name: "Someone",
          last_name: "Else",
          external_code: "M-1001",
        }),
      }),
    ];

    const result = recheckImportRows(rows, [existingAna], {
      rosterComplete: true,
    });

    assert.deepEqual(result.eligibleRowNumbers, []);
    assert.match(result.blockedRows[0].reason, /exact match/i);
  });

  it("soft email alone never makes eligible exact — stays blocked as possible dup", () => {
    // Name+email soft match against Marko (shared parent email) → POSSIBLE_DUPLICATE
    // or NEEDS_REVIEW — never EXACT_MATCH, never eligible.
    const rows = [
      row({
        rowNumber: 9,
        mapped: mapped({
          first_name: "Marko",
          last_name: "Horvat",
          email: "parent.ana@example.test",
          // Different DOB so this is soft email+name, not name+DOB exact.
          date_of_birth: "2016-09-09",
        }),
      }),
    ];

    const result = recheckImportRows(
      rows,
      [existingAna, existingMarkoSharedEmail],
      { rosterComplete: true }
    );

    assert.deepEqual(result.eligibleRowNumbers, []);
    assert.equal(result.blockedRows.length, 1);
    assert.doesNotMatch(result.blockedRows[0].reason, /exact match/i);
    assert.match(
      result.blockedRows[0].reason,
      /possible duplicate|needs review/i
    );
  });

  it("blocks INVALID selected rows", () => {
    const issues: ValidationIssue[] = [
      {
        field: "first_name",
        severity: "error",
        code: "required",
        message: "missing first name",
      },
    ];
    const rows = [
      row({
        rowNumber: 10,
        mapped: mapped({ first_name: null, last_name: "Test" }),
        issues,
      }),
    ];

    const result = recheckImportRows(rows, [], { rosterComplete: true });

    assert.deepEqual(result.eligibleRowNumbers, []);
    assert.match(result.blockedRows[0].reason, /validation/i);
  });

  it("excludes unselected rows from eligible (not listed as blocked)", () => {
    const rows = [
      row({
        rowNumber: 11,
        selected: false,
        mapped: mapped({
          first_name: "Petra",
          last_name: "Novak",
          date_of_birth: "2013-06-01",
        }),
      }),
      row({
        rowNumber: 12,
        selected: true,
        mapped: mapped({
          first_name: "Iva",
          last_name: "Novak",
          date_of_birth: "2015-02-02",
        }),
      }),
    ];

    const result = recheckImportRows(rows, [], { rosterComplete: true });

    assert.deepEqual(result.eligibleRowNumbers, [12]);
    assert.deepEqual(result.blockedRows, []);
  });

  it("blocks within-file OIB collision rows (not NEW / not eligible)", () => {
    const rows = [
      row({
        rowNumber: 20,
        mapped: mapped({
          first_name: "A",
          last_name: "One",
          oib: SYNTHETIC_VALID_OIB,
          date_of_birth: "2010-01-01",
        }),
      }),
      row({
        rowNumber: 21,
        mapped: mapped({
          first_name: "B",
          last_name: "Two",
          oib: SYNTHETIC_VALID_OIB,
          date_of_birth: "2011-01-01",
        }),
      }),
    ];

    // Empty roster → within-file OIB → POSSIBLE_DUPLICATE (not NEW).
    const result = recheckImportRows(rows, [], { rosterComplete: true });

    assert.deepEqual(result.eligibleRowNumbers, []);
    assert.equal(result.blockedRows.length, 2);
  });

  it("recheck against fresher roster can demote a previously-new candidate", () => {
    const rows = [
      row({
        rowNumber: 30,
        mapped: mapped({
          first_name: "Ana",
          last_name: "Horvat",
          oib: SYNTHETIC_VALID_OIB,
          date_of_birth: "2012-03-15",
        }),
      }),
    ];

    const emptyRoster = recheckImportRows(rows, [], { rosterComplete: true });
    // Valid OIB that matches nobody → NEW (eligible) when roster empty.
    assert.deepEqual(emptyRoster.eligibleRowNumbers, [30]);

    const withRoster = recheckImportRows(rows, [existingAna], {
      rosterComplete: true,
    });
    assert.deepEqual(withRoster.eligibleRowNumbers, []);
    assert.match(withRoster.blockedRows[0].reason, /exact match/i);
  });
});

describe("prepareImportRowsForExecute applies recheck to execute rows", () => {
  function importRow(
    partial: Partial<ImportRow> &
      Pick<ImportRow, "rowNumber" | "mapped" | "selected" | "plannedAction">
  ): ImportRow {
    return {
      source: {},
      issues: [],
      duplicateClass: "NEW",
      matches: [],
      parentPlan: {
        raw: null,
        status: "none",
        note: "synthetic",
        willCreateAuthUser: false,
      },
      schemaUnsupported: [],
      ...partial,
    };
  }

  it("demotes stale client import_as_new when roster finds EXACT_MATCH", () => {
    const staleClientRow = importRow({
      rowNumber: 30,
      selected: true,
      plannedAction: "import_as_new",
      duplicateClass: "NEW",
      mapped: mapped({
        first_name: "Ana",
        last_name: "Horvat",
        oib: SYNTHETIC_VALID_OIB,
        date_of_birth: "2012-03-15",
      }),
    });

    const { preflight, rows: prepared } = prepareImportRowsForExecute(
      [staleClientRow],
      [existingAna],
      { rosterComplete: true }
    );

    assert.deepEqual(preflight.eligibleRowNumbers, []);
    assert.equal(prepared[0]!.duplicateClass, "EXACT_MATCH");
    assert.equal(prepared[0]!.plannedAction, "review_existing");
    assert.notEqual(prepared[0]!.plannedAction, "import_as_new");
  });

  it("keeps true NEW candidates as import_as_new after recheck", () => {
    const rowNew = importRow({
      rowNumber: 40,
      selected: true,
      plannedAction: "import_as_new",
      duplicateClass: "NEW",
      mapped: mapped({
        first_name: "Zora",
        last_name: "Unique",
        date_of_birth: "2015-08-08",
        email: "zora.unique@example.test",
      }),
    });

    const { preflight, rows: prepared } = prepareImportRowsForExecute(
      [rowNew],
      [existingAna],
      { rosterComplete: true }
    );

    assert.deepEqual(preflight.eligibleRowNumbers, [40]);
    assert.equal(prepared[0]!.duplicateClass, "NEW");
    assert.equal(prepared[0]!.plannedAction, "import_as_new");
  });

  it("does not promote a blocked row when another row reuses its rowNumber", () => {
    // Regression: eligibility keyed by rowNumber Set would mark BOTH rows
    // import_as_new when only index 0 is NEW and index 1 is EXACT_MATCH
    // but they share the same client-supplied rowNumber.
    const sharedRowNumber = 99;
    const newAtIndex0 = importRow({
      rowNumber: sharedRowNumber,
      selected: true,
      plannedAction: "import_as_new",
      duplicateClass: "NEW",
      mapped: mapped({
        first_name: "Zora",
        last_name: "Unique",
        date_of_birth: "2015-08-08",
        email: "zora.unique@example.test",
      }),
    });
    const exactMatchAtIndex1 = importRow({
      rowNumber: sharedRowNumber,
      selected: true,
      plannedAction: "import_as_new",
      duplicateClass: "NEW",
      mapped: mapped({
        first_name: "Ana",
        last_name: "Horvat",
        oib: SYNTHETIC_VALID_OIB,
        date_of_birth: "2012-03-15",
      }),
    });

    const { preflight, rows: prepared } = prepareImportRowsForExecute(
      [newAtIndex0, exactMatchAtIndex1],
      [existingAna],
      { rosterComplete: true }
    );

    assert.deepEqual(preflight.eligibleRowNumbers, [sharedRowNumber]);
    assert.equal(prepared[0]!.plannedAction, "import_as_new");
    assert.equal(prepared[0]!.duplicateClass, "NEW");
    assert.equal(prepared[1]!.duplicateClass, "EXACT_MATCH");
    assert.equal(prepared[1]!.plannedAction, "review_existing");
    assert.notEqual(prepared[1]!.plannedAction, "import_as_new");
  });
});

describe("findDuplicateImportRowNumbers", () => {
  it("returns empty when row numbers are unique", () => {
    assert.deepEqual(
      findDuplicateImportRowNumbers([
        { rowNumber: 2 },
        { rowNumber: 3 },
        { rowNumber: 4 },
      ]),
      []
    );
  });

  it("returns sorted duplicate row numbers", () => {
    assert.deepEqual(
      findDuplicateImportRowNumbers([
        { rowNumber: 10 },
        { rowNumber: 5 },
        { rowNumber: 10 },
        { rowNumber: 5 },
        { rowNumber: 7 },
      ]),
      [5, 10]
    );
  });
});
