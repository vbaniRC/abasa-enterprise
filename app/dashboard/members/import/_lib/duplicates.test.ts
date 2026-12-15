/**
 * Run: npx --yes tsx app/dashboard/members/import/_lib/duplicates.test.ts
 *
 * Synthetic data only — no real PII.
 */
import assert from "node:assert/strict";

import {
  classifyDuplicate,
  classifyImportRows,
  normalizeDob,
  normalizeEmail,
  normalizePhone,
  unavailableUpdateAction,
  type ExistingMemberCandidate,
} from "./duplicates";
import type { MappedImportValues, ValidationIssue } from "./types";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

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

const existingAna: ExistingMemberCandidate = {
  id: 101,
  first_name: "Ana",
  last_name: "Horvat",
  email: "parent.ana@example.test",
  phone: "0911112222",
  date_of_birth: "2012-03-15",
};

const existingIvan: ExistingMemberCandidate = {
  id: 202,
  first_name: "Ivan",
  last_name: "Kovač",
  email: "ivan.kovac@example.test",
  phone: "+38598123456",
  date_of_birth: "2010-07-01",
};

const existingAnaSiblingEmail: ExistingMemberCandidate = {
  id: 303,
  first_name: "Marko",
  last_name: "Horvat",
  email: "parent.ana@example.test",
  phone: "0990001111",
  date_of_birth: "2014-01-20",
};

pass("normalize helpers: dob, email, phone", () => {
  assert.equal(normalizeDob("15.03.2012"), "2012-03-15");
  assert.equal(normalizeDob("2012-03-15"), "2012-03-15");
  assert.equal(normalizeEmail("  Parent.Ana@Example.TEST "), "parent.ana@example.test");
  assert.equal(normalizePhone("+385 91 111 2222"), "911112222");
  assert.equal(normalizePhone("091 111 2222"), "911112222");
});

pass("INVALID when validation errors present", () => {
  const issues: ValidationIssue[] = [
    {
      field: "first_name",
      severity: "error",
      code: "required",
      message: "missing first name",
    },
  ];
  const result = classifyDuplicate(
    { ...mapped({ first_name: null, last_name: "Horvat" }), issues },
    [existingAna]
  );
  assert.equal(result.class, "INVALID");
  assert.equal(result.plannedAction, "skip");
});

pass("warnings alone do not invalidate", () => {
  const issues: ValidationIssue[] = [
    {
      field: "phone",
      severity: "warning",
      code: "format",
      message: "odd phone",
    },
  ];
  const result = classifyDuplicate(
    {
      ...mapped({
        first_name: "Ana",
        last_name: "Horvat",
        date_of_birth: "2012-03-15",
      }),
      issues,
    },
    [existingAna]
  );
  assert.equal(result.class, "EXACT_MATCH");
});

pass("EXACT_MATCH on first+last+dob (email alone is not exact)", () => {
  const exact = classifyDuplicate(
    mapped({
      first_name: "Ana",
      last_name: "Horvat",
      date_of_birth: "15.03.2012",
      email: "different@example.test",
    }),
    [existingAna]
  );
  assert.equal(exact.class, "EXACT_MATCH");
  assert.equal(exact.plannedAction, "review_existing");
  assert.equal(exact.matches.length, 1);
  assert.ok(exact.matches[0].matchReasons.includes("date_of_birth"));

  // Shared parent email + different child name must not be EXACT_MATCH.
  const emailOnlySibling = classifyDuplicate(
    mapped({
      first_name: "Petra",
      last_name: "Novak",
      email: "parent.ana@example.test",
      date_of_birth: "2015-05-05",
    }),
    [existingAna, existingAnaSiblingEmail]
  );
  assert.equal(emailOnlySibling.class, "NEW");
  assert.equal(emailOnlySibling.matches.length, 0);
});

pass("POSSIBLE_DUPLICATE when name + email soft-match (no dob)", () => {
  const result = classifyDuplicate(
    mapped({
      first_name: "ana",
      last_name: "HORVAT",
      email: "PARENT.ANA@example.test",
    }),
    [existingAna]
  );
  assert.equal(result.class, "POSSIBLE_DUPLICATE");
  assert.equal(result.plannedAction, "review_existing");
  assert.deepEqual(result.matches[0].matchReasons.sort(), ["email", "name"].sort());
});

pass("POSSIBLE_DUPLICATE when name + phone soft-match", () => {
  const result = classifyDuplicate(
    mapped({
      first_name: "Ivan",
      last_name: "Kovač",
      phone: "098 123 456",
    }),
    [existingIvan]
  );
  assert.equal(result.class, "POSSIBLE_DUPLICATE");
  assert.ok(result.matches[0].matchReasons.includes("phone"));
});

pass("NEW when only name matches with no dob/email/phone signal", () => {
  const result = classifyDuplicate(
    mapped({
      first_name: "Ana",
      last_name: "Horvat",
      phone: "0919998877",
      email: "other@example.test",
      date_of_birth: "2000-01-01",
    }),
    [existingAna]
  );
  // Name matches but dob/email/phone all disagree → no soft signal retained.
  // score requires at least one soft match field equality.
  assert.equal(result.class, "NEW");
});

pass("name-only with empty contact fields is NEW", () => {
  const result = classifyDuplicate(
    mapped({ first_name: "Ana", last_name: "Horvat" }),
    [existingAna]
  );
  assert.equal(result.class, "NEW");
  assert.equal(result.plannedAction, "import_as_new");
});

pass("NEEDS_REVIEW when soft signals point at different members", () => {
  const conflictTarget: ExistingMemberCandidate = {
    id: 404,
    first_name: "Ana",
    last_name: "Horvat",
    email: "ana.unique@example.test",
    phone: "0911112222",
    date_of_birth: "1999-12-31",
  };

  // Name matches both; dob matches Ana(101), phone matches conflictTarget(404).
  const result = classifyDuplicate(
    mapped({
      first_name: "Ana",
      last_name: "Horvat",
      date_of_birth: "2012-03-15",
      phone: "091 111 2222",
      email: "ana.unique@example.test",
    }),
    [existingAna, conflictTarget]
  );
  assert.equal(result.class, "NEEDS_REVIEW");
  assert.ok(result.matches.length >= 2);
  assert.equal(result.plannedAction, "review_existing");
});

pass("NEEDS_REVIEW when multiple exact name+dob members exist", () => {
  const twin: ExistingMemberCandidate = {
    ...existingAna,
    id: 505,
    email: "other-parent@example.test",
    phone: "0910000000",
  };
  const result = classifyDuplicate(
    mapped({
      first_name: "Ana",
      last_name: "Horvat",
      date_of_birth: "2012-03-15",
    }),
    [existingAna, twin]
  );
  assert.equal(result.class, "NEEDS_REVIEW");
});

pass("classifyImportRows flags within-file name+dob duplicates", () => {
  const rows = [
    {
      ...mapped({
        first_name: "Ana",
        last_name: "Horvat",
        date_of_birth: "2012-03-15",
        email: "a@example.test",
      }),
      rowNumber: 2,
    },
    {
      ...mapped({
        first_name: "Ana",
        last_name: "Horvat",
        date_of_birth: "15.03.2012",
        email: "b@example.test",
      }),
      rowNumber: 3,
    },
    {
      ...mapped({
        first_name: "Ivan",
        last_name: "Kovač",
        date_of_birth: "2010-07-01",
      }),
      rowNumber: 4,
    },
  ];

  // Empty club roster → within-file only for Ana rows.
  const results = classifyImportRows(rows, []);
  assert.equal(results[0].class, "POSSIBLE_DUPLICATE");
  assert.equal(results[1].class, "POSSIBLE_DUPLICATE");
  assert.ok(
    results[0].matches.some((m) => m.matchReasons.includes("within_file_name_dob"))
  );
  assert.equal(results[2].class, "NEW");
});

pass("within-file does not override INVALID", () => {
  const errorIssue: ValidationIssue[] = [
    { severity: "error", code: "bad", message: "bad row", field: "row" },
  ];
  const rows = [
    {
      ...mapped({
        first_name: "Ana",
        last_name: "Horvat",
        date_of_birth: "2012-03-15",
      }),
      issues: errorIssue,
      rowNumber: 1,
    },
    {
      ...mapped({
        first_name: "Ana",
        last_name: "Horvat",
        date_of_birth: "2012-03-15",
      }),
      rowNumber: 2,
    },
  ];
  const results = classifyImportRows(rows, []);
  assert.equal(results[0].class, "INVALID");
  assert.equal(results[0].plannedAction, "skip");
  assert.equal(results[1].class, "POSSIBLE_DUPLICATE");
});

pass("EXACT_MATCH against DB becomes POSSIBLE_DUPLICATE when also in-file dup", () => {
  const rows = [
    {
      ...mapped({
        first_name: "Ana",
        last_name: "Horvat",
        date_of_birth: "2012-03-15",
      }),
      rowNumber: 1,
    },
    {
      ...mapped({
        first_name: "Ana",
        last_name: "Horvat",
        date_of_birth: "2012-03-15",
      }),
      rowNumber: 2,
    },
  ];
  const results = classifyImportRows(rows, [existingAna]);
  assert.equal(results[0].class, "POSSIBLE_DUPLICATE");
  assert.equal(results[1].class, "POSSIBLE_DUPLICATE");
  assert.ok(results[0].matches.some((m) => m.id === existingAna.id));
});

pass("update existing is explicitly unavailable for MVP", () => {
  assert.equal(unavailableUpdateAction(), "update_existing_unavailable");
});

pass("oib / external_code are ignored for matching (schema limitation)", () => {
  const withCodes = classifyDuplicate(
    mapped({
      first_name: "Zoran",
      last_name: "Babić",
      oib: "00000000000",
      external_code: "1001",
      email: null,
      phone: null,
      date_of_birth: null,
    }),
    [
      {
        id: 999,
        first_name: "Other",
        last_name: "Person",
        email: null,
        phone: null,
        date_of_birth: null,
        // If oib were matchable these would collide — they must not.
      },
    ]
  );
  assert.equal(withCodes.class, "NEW");
});

console.log("\nAll duplicate classification tests passed.");
