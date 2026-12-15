/**
 * Run: npx tsx --test app/dashboard/members/import/_lib/duplicates.test.ts
 *
 * Synthetic data only — no real PII.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  classifyDuplicate,
  classifyImportRows,
  normalizeDob,
  normalizeEmail,
  normalizeExternalCode,
  normalizePhone,
  unavailableUpdateAction,
  type ExistingMemberCandidate,
} from "./duplicates";
import {
  legacyTokensToReasonCodes,
  pickPrimaryReason,
} from "./match-evidence";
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

/** Synthetic valid OIB (checksum OK). */
const SYNTHETIC_VALID_OIB = "12345678903";
/** Leading-zero OIB preserved as text (checksum OK). */
const SYNTHETIC_LEADING_ZERO_OIB = "00000000001";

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

const existingIvan: ExistingMemberCandidate = {
  id: 202,
  first_name: "Ivan",
  last_name: "Kovač",
  email: "ivan.kovac@example.test",
  phone: "+38598123456",
  date_of_birth: "2010-07-01",
  oib: null,
  external_code: "M-2002",
};

const existingAnaSiblingEmail: ExistingMemberCandidate = {
  id: 303,
  first_name: "Marko",
  last_name: "Horvat",
  email: "parent.ana@example.test",
  phone: "0990001111",
  date_of_birth: "2014-01-20",
  oib: null,
  external_code: null,
};

const existingLeadingZeroOib: ExistingMemberCandidate = {
  id: 404,
  first_name: "Luka",
  last_name: "Babić",
  email: null,
  phone: null,
  date_of_birth: "2011-05-05",
  oib: SYNTHETIC_LEADING_ZERO_OIB,
  external_code: null,
};

pass("normalize helpers: dob, email, phone, external_code", () => {
  assert.equal(normalizeDob("15.03.2012"), "2012-03-15");
  assert.equal(normalizeDob("2012-03-15"), "2012-03-15");
  assert.equal(normalizeEmail("  Parent.Ana@Example.TEST "), "parent.ana@example.test");
  assert.equal(normalizePhone("+385 91 111 2222"), "911112222");
  assert.equal(normalizePhone("091 111 2222"), "911112222");
  assert.equal(normalizeExternalCode("  M-1001  "), "M-1001");
  assert.equal(normalizeExternalCode("   "), null);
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

pass("valid OIB match → EXACT_MATCH (review_existing, never auto-update)", () => {
  const result = classifyDuplicate(
    mapped({
      first_name: "Different",
      last_name: "Name",
      oib: SYNTHETIC_VALID_OIB,
      date_of_birth: "1999-01-01",
    }),
    [existingAna, existingIvan]
  );
  assert.equal(result.class, "EXACT_MATCH");
  assert.equal(result.plannedAction, "review_existing");
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].id, existingAna.id);
  assert.ok(result.matches[0].matchReasons.includes("oib"));
  assert.equal(result.matches[0].oib, SYNTHETIC_VALID_OIB);
});

pass("leading-zero OIB preserved and matched as string", () => {
  const result = classifyDuplicate(
    mapped({
      first_name: "X",
      last_name: "Y",
      oib: "000 000 000 01",
    }),
    [existingLeadingZeroOib]
  );
  assert.equal(result.class, "EXACT_MATCH");
  assert.equal(result.matches[0].id, existingLeadingZeroOib.id);
  assert.equal(result.matches[0].oib, SYNTHETIC_LEADING_ZERO_OIB);
});

pass("duplicate OIB within file → POSSIBLE_DUPLICATE", () => {
  const rows = [
    {
      ...mapped({
        first_name: "Ana",
        last_name: "One",
        oib: SYNTHETIC_VALID_OIB,
      }),
      rowNumber: 2,
    },
    {
      ...mapped({
        first_name: "Ana",
        last_name: "Two",
        oib: "123 456 789 03",
      }),
      rowNumber: 3,
    },
  ];
  const results = classifyImportRows(rows, []);
  assert.equal(results[0].class, "POSSIBLE_DUPLICATE");
  assert.equal(results[1].class, "POSSIBLE_DUPLICATE");
  assert.ok(
    results[0].matches.some((m) => m.matchReasons.includes("within_file_oib"))
  );
});

pass("external_code match → EXACT_MATCH (case-sensitive / trim-equal)", () => {
  const result = classifyDuplicate(
    mapped({
      first_name: "Someone",
      last_name: "Else",
      external_code: "  M-2002  ",
    }),
    [existingAna, existingIvan]
  );
  assert.equal(result.class, "EXACT_MATCH");
  assert.equal(result.plannedAction, "review_existing");
  assert.equal(result.matches[0].id, existingIvan.id);
  assert.ok(result.matches[0].matchReasons.includes("external_code"));

  const caseMismatch = classifyDuplicate(
    mapped({
      first_name: "Someone",
      last_name: "Else",
      external_code: "m-2002",
    }),
    [existingIvan]
  );
  assert.equal(caseMismatch.class, "NEW");
});

pass("OIB matches A but name+DOB strongly match B → NEEDS_REVIEW", () => {
  const memberB: ExistingMemberCandidate = {
    id: 505,
    first_name: "Petra",
    last_name: "Novak",
    email: null,
    phone: null,
    date_of_birth: "2015-05-05",
    oib: null,
    external_code: null,
  };

  const result = classifyDuplicate(
    mapped({
      first_name: "Petra",
      last_name: "Novak",
      date_of_birth: "2015-05-05",
      oib: SYNTHETIC_VALID_OIB,
    }),
    [existingAna, memberB]
  );
  assert.equal(result.class, "NEEDS_REVIEW");
  assert.ok(result.matches.some((m) => m.id === existingAna.id));
  assert.ok(result.matches.some((m) => m.id === memberB.id));
  assert.equal(result.plannedAction, "review_existing");
});

pass(
  "valid OIB matches nobody but name+DOB hits member with different OIB → NEEDS_REVIEW",
  () => {
    // Different valid OIB from existingAna's SYNTHETIC_VALID_OIB.
    const otherValidOib = "00000000001";
    const result = classifyDuplicate(
      mapped({
        first_name: "Ana",
        last_name: "Horvat",
        date_of_birth: "2012-03-15",
        oib: otherValidOib,
      }),
      [existingAna]
    );
    assert.equal(result.class, "NEEDS_REVIEW");
    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].id, existingAna.id);
    assert.ok(result.matches[0].matchReasons.includes("oib_conflict"));
    assert.equal(result.plannedAction, "review_existing");
  }
);

pass("name-only is never EXACT_MATCH / never definitive", () => {
  const result = classifyDuplicate(
    mapped({ first_name: "Ana", last_name: "Horvat" }),
    [existingAna]
  );
  assert.equal(result.class, "NEW");
  assert.equal(result.plannedAction, "import_as_new");
  assert.equal(result.matches.length, 0);
});

pass("missing OIB falls back to name+DOB EXACT_MATCH", () => {
  const memberNoOib: ExistingMemberCandidate = {
    ...existingAna,
    id: 606,
    oib: null,
    external_code: null,
  };
  const result = classifyDuplicate(
    mapped({
      first_name: "Ana",
      last_name: "Horvat",
      date_of_birth: "15.03.2012",
      email: "different@example.test",
      oib: null,
      external_code: null,
    }),
    [memberNoOib]
  );
  assert.equal(result.class, "EXACT_MATCH");
  assert.equal(result.plannedAction, "review_existing");
  assert.ok(result.matches[0].matchReasons.includes("date_of_birth"));
  assert.ok(!result.matches[0].matchReasons.includes("oib"));
});

pass("shared email alone never EXACT_MATCH", () => {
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

pass("warnings alone do not invalidate; name+dob EXACT_MATCH", () => {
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
        oib: null,
        external_code: null,
      }),
      issues,
    },
    [{ ...existingAna, oib: null, external_code: null }]
  );
  assert.equal(result.class, "EXACT_MATCH");
});

pass("POSSIBLE_DUPLICATE when name + email soft-match (no dob)", () => {
  const result = classifyDuplicate(
    mapped({
      first_name: "ana",
      last_name: "HORVAT",
      email: "PARENT.ANA@example.test",
      oib: null,
      external_code: null,
    }),
    [{ ...existingAna, oib: null, external_code: null }]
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
      oib: null,
      external_code: null,
    }),
    [{ ...existingIvan, oib: null, external_code: null }]
  );
  assert.equal(result.class, "POSSIBLE_DUPLICATE");
  assert.ok(result.matches[0].matchReasons.includes("phone"));
});

pass("NEEDS_REVIEW when soft signals point at different members", () => {
  const conflictTarget: ExistingMemberCandidate = {
    id: 707,
    first_name: "Ana",
    last_name: "Horvat",
    email: "ana.unique@example.test",
    phone: "0911112222",
    date_of_birth: "1999-12-31",
    oib: null,
    external_code: null,
  };

  const result = classifyDuplicate(
    mapped({
      first_name: "Ana",
      last_name: "Horvat",
      date_of_birth: "2012-03-15",
      phone: "091 111 2222",
      email: "ana.unique@example.test",
      oib: null,
      external_code: null,
    }),
    [{ ...existingAna, oib: null, external_code: null }, conflictTarget]
  );
  assert.equal(result.class, "NEEDS_REVIEW");
  assert.ok(result.matches.length >= 2);
  assert.equal(result.plannedAction, "review_existing");
});

pass("NEEDS_REVIEW when multiple exact name+dob members exist", () => {
  const twin: ExistingMemberCandidate = {
    ...existingAna,
    id: 808,
    oib: null,
    external_code: null,
    email: "other-parent@example.test",
    phone: "0910000000",
  };
  const result = classifyDuplicate(
    mapped({
      first_name: "Ana",
      last_name: "Horvat",
      date_of_birth: "2012-03-15",
      oib: null,
      external_code: null,
    }),
    [{ ...existingAna, oib: null, external_code: null }, twin]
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

  const results = classifyImportRows(rows, []);
  assert.equal(results[0].class, "POSSIBLE_DUPLICATE");
  assert.equal(results[1].class, "POSSIBLE_DUPLICATE");
  assert.ok(
    results[0].matches.some((m) => m.matchReasons.includes("within_file_name_dob"))
  );
  assert.equal(results[2].class, "NEW");
});

pass("within-file external_code duplicates", () => {
  const rows = [
    {
      ...mapped({
        first_name: "A",
        last_name: "One",
        external_code: "CODE-9",
      }),
      rowNumber: 2,
    },
    {
      ...mapped({
        first_name: "B",
        last_name: "Two",
        external_code: " CODE-9 ",
      }),
      rowNumber: 3,
    },
  ];
  const results = classifyImportRows(rows, []);
  assert.equal(results[0].class, "POSSIBLE_DUPLICATE");
  assert.ok(
    results[0].matches.some((m) =>
      m.matchReasons.includes("within_file_external_code")
    )
  );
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
        oib: null,
        external_code: null,
      }),
      rowNumber: 1,
    },
    {
      ...mapped({
        first_name: "Ana",
        last_name: "Horvat",
        date_of_birth: "2012-03-15",
        oib: null,
        external_code: null,
      }),
      rowNumber: 2,
    },
  ];
  const results = classifyImportRows(rows, [
    { ...existingAna, oib: null, external_code: null },
  ]);
  assert.equal(results[0].class, "POSSIBLE_DUPLICATE");
  assert.equal(results[1].class, "POSSIBLE_DUPLICATE");
  assert.ok(results[0].matches.some((m) => m.id === existingAna.id));
});

pass("update existing is explicitly unavailable for MVP", () => {
  assert.equal(unavailableUpdateAction(), "update_existing_unavailable");
});

pass("IMPORT_PRODUCTION_WRITES_ENABLED remains false", async () => {
  const { IMPORT_PRODUCTION_WRITES_ENABLED } = await import("./types");
  assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
});

// ---------------------------------------------------------------------------
// Import 1.3 — explainable match evidence (synthetic scenarios)
// ---------------------------------------------------------------------------

describe("Import 1.3 match evidence", () => {
  it("maps legacy tokens to MatchReasonCode[]", () => {
    assert.deepEqual(legacyTokensToReasonCodes(["oib"]).sort(), [
      "EXISTING_DATABASE_MATCH",
      "SAME_OIB",
    ].sort());
    assert.deepEqual(legacyTokensToReasonCodes(["external_code"]).sort(), [
      "EXISTING_DATABASE_MATCH",
      "SAME_EXTERNAL_CODE",
    ].sort());
    assert.deepEqual(
      legacyTokensToReasonCodes(["name", "date_of_birth"]).sort(),
      ["SAME_NAME_DOB"]
    );
    assert.deepEqual(
      legacyTokensToReasonCodes([
        "name",
        "date_of_birth",
        "oib_conflict",
      ]).sort(),
      ["CONFLICTING_IDENTITY", "SAME_NAME_DOB"].sort()
    );
    assert.deepEqual(
      legacyTokensToReasonCodes(["within_file_oib", "import_row:3"]).sort(),
      ["SAME_OIB", "WITHIN_FILE_DUPLICATE"].sort()
    );
    assert.deepEqual(
      legacyTokensToReasonCodes(["within_file_external_code"]).sort(),
      ["SAME_EXTERNAL_CODE", "WITHIN_FILE_DUPLICATE"].sort()
    );
    assert.deepEqual(
      legacyTokensToReasonCodes(["within_file_name_dob"]).sort(),
      ["SAME_NAME_DOB", "WITHIN_FILE_DUPLICATE"].sort()
    );
    assert.deepEqual(legacyTokensToReasonCodes(["email"]), ["SOFT_EMAIL"]);
    assert.deepEqual(legacyTokensToReasonCodes(["phone"]), ["SOFT_PHONE"]);
    assert.equal(pickPrimaryReason(["SOFT_EMAIL", "SAME_OIB"]), "SAME_OIB");
  });

  it("1 Identical OIB (DB) → EXACT_MATCH + SAME_OIB strong evidence", () => {
    const result = classifyDuplicate(
      mapped({
        first_name: "Different",
        last_name: "Name",
        oib: SYNTHETIC_VALID_OIB,
      }),
      [existingAna]
    );
    assert.equal(result.class, "EXACT_MATCH");
    assert.ok(result.matches[0].evidence);
    assert.ok(result.matches[0].evidence!.reasonCodes.includes("SAME_OIB"));
    assert.ok(
      result.matches[0].evidence!.reasonCodes.includes("EXISTING_DATABASE_MATCH")
    );
    assert.equal(result.matches[0].evidence!.strength, "strong_identifier");
    assert.equal(result.matches[0].evidence!.sourceKind, "existing_member");
    assert.equal(
      result.matches[0].evidence!.matchingMemberRef,
      `club member #${existingAna.id}`
    );
    assert.equal(result.matches[0].evidence!.matchingRowNumber, null);
    assert.equal(result.matches[0].evidence!.suggestedAction, "review_existing");
    assert.match(result.matches[0].evidence!.summary, /OIB matches/i);
    assert.ok(!result.matches[0].evidence!.summary.includes(SYNTHETIC_VALID_OIB));
    assert.equal(result.transparency.classification, "EXACT_MATCH");
    assert.equal(result.transparency.primary?.primaryReason, "SAME_OIB");
  });

  it("2 Identical external code (DB) → EXACT_MATCH + SAME_EXTERNAL_CODE", () => {
    const result = classifyDuplicate(
      mapped({
        first_name: "X",
        last_name: "Y",
        external_code: "M-2002",
      }),
      [existingIvan]
    );
    assert.equal(result.class, "EXACT_MATCH");
    const ev = result.matches[0].evidence!;
    assert.ok(ev.reasonCodes.includes("SAME_EXTERNAL_CODE"));
    assert.ok(ev.reasonCodes.includes("EXISTING_DATABASE_MATCH"));
    assert.equal(ev.strength, "strong_identifier");
    assert.equal(ev.primaryReason, "SAME_EXTERNAL_CODE");
    assert.equal(result.transparency.primary?.strength, "strong_identifier");
  });

  it("3 Same name+DOB → EXACT_MATCH + SAME_NAME_DOB", () => {
    const memberNoId: ExistingMemberCandidate = {
      ...existingAna,
      id: 909,
      oib: null,
      external_code: null,
    };
    const result = classifyDuplicate(
      mapped({
        first_name: "Ana",
        last_name: "Horvat",
        date_of_birth: "2012-03-15",
        oib: null,
        external_code: null,
      }),
      [memberNoId]
    );
    assert.equal(result.class, "EXACT_MATCH");
    const ev = result.matches[0].evidence!;
    assert.deepEqual(ev.reasonCodes, ["SAME_NAME_DOB"]);
    assert.equal(ev.strength, "strong_identifier");
    assert.equal(ev.primaryReason, "SAME_NAME_DOB");
    assert.equal(ev.sourceKind, "existing_member");
  });

  it("4 Conflicting OIB (name+DOB vs different OIB) → CONFLICTING_IDENTITY", () => {
    const otherValidOib = "00000000001";
    const result = classifyDuplicate(
      mapped({
        first_name: "Ana",
        last_name: "Horvat",
        date_of_birth: "2012-03-15",
        oib: otherValidOib,
      }),
      [existingAna]
    );
    assert.equal(result.class, "NEEDS_REVIEW");
    const ev = result.matches[0].evidence!;
    assert.ok(ev.reasonCodes.includes("CONFLICTING_IDENTITY"));
    assert.ok(ev.reasonCodes.includes("SAME_NAME_DOB"));
    assert.equal(ev.strength, "conflicting_information");
    assert.equal(ev.suggestedAction, "manual_verification_required");
    assert.equal(
      result.transparency.primary?.strength,
      "conflicting_information"
    );
    assert.ok(!ev.summary.includes(otherValidOib));
    assert.ok(!ev.summary.includes(SYNTHETIC_VALID_OIB));
  });

  it("5 Within-workbook duplicate → WITHIN_FILE_DUPLICATE possible_match", () => {
    const rows = [
      {
        ...mapped({
          first_name: "Ana",
          last_name: "One",
          oib: SYNTHETIC_VALID_OIB,
        }),
        rowNumber: 2,
      },
      {
        ...mapped({
          first_name: "Ana",
          last_name: "Two",
          oib: SYNTHETIC_VALID_OIB,
        }),
        rowNumber: 3,
      },
    ];
    const results = classifyImportRows(rows, []);
    assert.equal(results[0].class, "POSSIBLE_DUPLICATE");
    const peer = results[0].matches.find((m) =>
      m.matchReasons.includes("within_file_oib")
    );
    assert.ok(peer?.evidence);
    assert.ok(peer!.evidence!.reasonCodes.includes("WITHIN_FILE_DUPLICATE"));
    assert.ok(peer!.evidence!.reasonCodes.includes("SAME_OIB"));
    assert.equal(peer!.evidence!.sourceKind, "within_file");
    assert.equal(peer!.evidence!.matchingRowNumber, 3);
    assert.equal(peer!.evidence!.matchingMemberRef, null);
    assert.equal(peer!.evidence!.strength, "possible_match");
    assert.equal(results[0].transparency.evidences.length, 1);
  });

  it("6 Match against existing club member carries club member ref", () => {
    const result = classifyDuplicate(
      mapped({
        first_name: "Ivan",
        last_name: "Kovač",
        date_of_birth: "2010-07-01",
        oib: null,
        external_code: null,
      }),
      [{ ...existingIvan, oib: null }]
    );
    assert.equal(result.class, "EXACT_MATCH");
    assert.equal(
      result.transparency.primary?.matchingMemberRef,
      `club member #${existingIvan.id}`
    );
    assert.equal(result.transparency.primary?.sourceKind, "existing_member");
  });

  it("7 Shared parent email never strong / never EXACT_MATCH", () => {
    // Name+email soft signal → POSSIBLE only; email alone without name → NEW.
    const soft = classifyDuplicate(
      mapped({
        first_name: "ana",
        last_name: "HORVAT",
        email: "PARENT.ANA@example.test",
        oib: null,
        external_code: null,
      }),
      [{ ...existingAna, oib: null, external_code: null }]
    );
    assert.equal(soft.class, "POSSIBLE_DUPLICATE");
    const ev = soft.matches[0].evidence!;
    assert.ok(ev.reasonCodes.includes("SOFT_EMAIL"));
    assert.ok(!ev.reasonCodes.includes("SAME_OIB"));
    assert.equal(ev.strength, "possible_match");
    assert.notEqual(ev.strength, "strong_identifier");
    assert.match(ev.summary, /not confirmed identity/i);

    const emailOnlyDifferentName = classifyDuplicate(
      mapped({
        first_name: "Petra",
        last_name: "Novak",
        email: "parent.ana@example.test",
        date_of_birth: "2015-05-05",
      }),
      [existingAna, existingAnaSiblingEmail]
    );
    assert.equal(emailOnlyDifferentName.class, "NEW");
    assert.equal(emailOnlyDifferentName.transparency.primary, null);
    assert.equal(emailOnlyDifferentName.transparency.evidences.length, 0);
  });

  it("8 No matching records → NEW, empty evidence", () => {
    const result = classifyDuplicate(
      mapped({
        first_name: "Zora",
        last_name: "Unique",
        date_of_birth: "2001-01-01",
        email: "zora.unique@example.test",
      }),
      [existingAna, existingIvan]
    );
    assert.equal(result.class, "NEW");
    assert.equal(result.plannedAction, "import_as_new");
    assert.equal(result.matches.length, 0);
    assert.equal(result.transparency.classification, "NEW");
    assert.deepEqual(result.transparency.evidences, []);
    assert.equal(result.transparency.primary, null);
  });

  it("9 Invalid identifiers → INVALID with skip + transparency", () => {
    const issues: ValidationIssue[] = [
      {
        field: "oib",
        severity: "error",
        code: "oib_invalid",
        message: "invalid oib format",
      },
    ];
    const result = classifyDuplicate(
      {
        ...mapped({
          first_name: "Ana",
          last_name: "Horvat",
          date_of_birth: "2012-03-15",
          oib: "not-an-oib",
        }),
        issues,
      },
      [{ ...existingAna, oib: null, external_code: null }]
    );
    assert.equal(result.class, "INVALID");
    assert.equal(result.plannedAction, "skip");
    assert.equal(result.transparency.classification, "INVALID");
    // Soft/exact name+dob may still be scored for operator context.
    if (result.matches.length > 0) {
      assert.ok(result.matches[0].evidence);
      assert.equal(result.matches[0].evidence!.suggestedAction, "skip");
    }
  });

  it("10 OIB vs name+DOB on different members → conflicting strength", () => {
    const memberB: ExistingMemberCandidate = {
      id: 505,
      first_name: "Petra",
      last_name: "Novak",
      email: null,
      phone: null,
      date_of_birth: "2015-05-05",
      oib: null,
      external_code: null,
    };
    const result = classifyDuplicate(
      mapped({
        first_name: "Petra",
        last_name: "Novak",
        date_of_birth: "2015-05-05",
        oib: SYNTHETIC_VALID_OIB,
      }),
      [existingAna, memberB]
    );
    assert.equal(result.class, "NEEDS_REVIEW");
    assert.equal(result.transparency.evidences.length, 2);
    assert.equal(
      result.transparency.primary?.strength,
      "conflicting_information"
    );
    assert.equal(
      result.transparency.primary?.suggestedAction,
      "manual_verification_required"
    );
    for (const match of result.matches) {
      assert.ok(match.evidence);
      assert.equal(match.evidence!.strength, "conflicting_information");
    }
  });
});

console.log("\nAll duplicate classification tests passed.");
