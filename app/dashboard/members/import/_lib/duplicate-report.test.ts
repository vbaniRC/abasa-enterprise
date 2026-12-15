/**
 * Members Import 1.3 — duplicate report (Agent 3).
 * Run: npx tsx --test app/dashboard/members/import/_lib/duplicate-report.test.ts
 *
 * Synthetic data only — no real PII.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import ExcelJS from "exceljs";

import {
  buildDuplicateReviewReport,
  duplicateReportCategory,
  legacyMatchReasonsToCodes,
  resolveReportEvidence,
  sanitizeReportCell,
  summarizeDuplicateReport,
} from "./duplicate-report";
import type {
  DuplicateClass,
  DuplicateTransparency,
  ImportRow,
  MatchEvidence,
  MappedImportValues,
  ParentImportPlan,
} from "./types";

const deferredParent: ParentImportPlan = {
  raw: null,
  status: "deferred",
  note: "Parents not inserted in Import 1.0.",
  willCreateAuthUser: false,
};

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

function baseRow(
  overrides: Partial<ImportRow> &
    Pick<ImportRow, "rowNumber" | "duplicateClass" | "plannedAction">
): ImportRow {
  return {
    source: {},
    mapped: mapped({ first_name: "Test", last_name: "Member" }),
    issues: [],
    matches: [],
    parentPlan: deferredParent,
    schemaUnsupported: [],
    selected: false,
    ...overrides,
  };
}

function evidence(
  partial: Partial<MatchEvidence> &
    Pick<
      MatchEvidence,
      "primaryReason" | "sourceKind" | "strength" | "suggestedAction"
    >
): MatchEvidence {
  return {
    reasonCodes: [partial.primaryReason],
    matchingRowNumber: null,
    matchingMemberRef: null,
    summary: "synthetic",
    ...partial,
  };
}

describe("duplicateReportCategory — mutual exclusion", () => {
  const cases: Array<
    [DuplicateClass, ReturnType<typeof duplicateReportCategory>]
  > = [
    ["EXACT_MATCH", "confirmed_match"],
    ["POSSIBLE_DUPLICATE", "possible_match"],
    ["NEEDS_REVIEW", "conflicting_identity"],
    ["INVALID", "invalid"],
    ["NEW", "new_candidate"],
  ];

  for (const [duplicateClass, expected] of cases) {
    it(`maps ${duplicateClass} → ${expected}`, () => {
      const row = baseRow({
        rowNumber: 1,
        duplicateClass,
        plannedAction: "skip",
      });
      assert.equal(duplicateReportCategory(row), expected);
    });
  }

  it("summary counts each row once across categories", () => {
    const rows: ImportRow[] = [
      baseRow({
        rowNumber: 1,
        duplicateClass: "EXACT_MATCH",
        plannedAction: "review_existing",
      }),
      baseRow({
        rowNumber: 2,
        duplicateClass: "POSSIBLE_DUPLICATE",
        plannedAction: "review_existing",
      }),
      baseRow({
        rowNumber: 3,
        duplicateClass: "NEEDS_REVIEW",
        plannedAction: "review_existing",
      }),
      baseRow({
        rowNumber: 4,
        duplicateClass: "INVALID",
        plannedAction: "skip",
      }),
      baseRow({
        rowNumber: 5,
        duplicateClass: "NEW",
        plannedAction: "import_as_new",
        selected: true,
      }),
      baseRow({
        rowNumber: 6,
        duplicateClass: "NEW",
        plannedAction: "import_as_new",
        selected: true,
      }),
    ];

    const summary = summarizeDuplicateReport(rows);
    assert.equal(summary.totalSourceRows, 6);
    assert.equal(summary.confirmedMatches, 1);
    assert.equal(summary.possibleMatches, 1);
    assert.equal(summary.conflictingIdentities, 1);
    assert.equal(summary.invalidRows, 1);
    assert.equal(summary.newCandidates, 2);

    const accounted =
      summary.confirmedMatches +
      summary.possibleMatches +
      summary.conflictingIdentities +
      summary.invalidRows +
      summary.newCandidates;
    assert.equal(accounted, summary.totalSourceRows);
  });
});

describe("sanitizeReportCell — formula injection", () => {
  it("prefixes dangerous leading characters", () => {
    assert.equal(sanitizeReportCell("=1+1"), "'=1+1");
    assert.equal(sanitizeReportCell("+cmd"), "'+cmd");
    assert.equal(sanitizeReportCell("-1"), "'-1");
    assert.equal(sanitizeReportCell("@sum"), "'@sum");
    assert.equal(sanitizeReportCell("|pipe"), "'|pipe");
  });

  it("leaves safe strings unchanged", () => {
    assert.equal(sanitizeReportCell("Horvat Ana"), "Horvat Ana");
    assert.equal(sanitizeReportCell("Same OIB"), "Same OIB");
    assert.equal(sanitizeReportCell(""), "");
  });
});

describe("legacyMatchReasonsToCodes", () => {
  it("maps interface legacy tokens without inventing extras", () => {
    assert.deepEqual(legacyMatchReasonsToCodes(["oib"]), [
      "SAME_OIB",
      "EXISTING_DATABASE_MATCH",
    ]);
    assert.deepEqual(
      legacyMatchReasonsToCodes(["within_file_oib", "import_row:3"]),
      ["WITHIN_FILE_DUPLICATE", "SAME_OIB"]
    );
    assert.deepEqual(legacyMatchReasonsToCodes(["email", "phone"]), [
      "SOFT_EMAIL",
      "SOFT_PHONE",
    ]);
    assert.deepEqual(legacyMatchReasonsToCodes(["name", "date_of_birth"]), [
      "SAME_NAME_DOB",
    ]);
    assert.deepEqual(legacyMatchReasonsToCodes(["oib_conflict"]), [
      "CONFLICTING_IDENTITY",
    ]);
  });
});

describe("resolveReportEvidence", () => {
  it("uses duplicateTransparency when present", () => {
    const primary = evidence({
      primaryReason: "SAME_OIB",
      reasonCodes: ["SAME_OIB", "EXISTING_DATABASE_MATCH"],
      sourceKind: "existing_member",
      matchingMemberRef: "club member #101",
      strength: "strong_identifier",
      suggestedAction: "review_existing",
    });
    const transparency: DuplicateTransparency = {
      classification: "EXACT_MATCH",
      evidences: [primary],
      primary,
    };
    const row = baseRow({
      rowNumber: 2,
      duplicateClass: "EXACT_MATCH",
      plannedAction: "review_existing",
      duplicateTransparency: transparency,
      matches: [],
    });
    const resolved = resolveReportEvidence(row);
    assert.deepEqual(resolved.reasonCodes, [
      "SAME_OIB",
      "EXISTING_DATABASE_MATCH",
    ]);
    assert.equal(resolved.sourceKind, "existing_member");
    assert.equal(resolved.matchingMemberRef, "club member #101");
    assert.equal(resolved.suggestedAction, "review_existing");
    assert.equal(resolved.secondaryWithinFileOverlap, false);
  });

  it("falls back from matchReasons when transparency missing", () => {
    const row = baseRow({
      rowNumber: 4,
      duplicateClass: "POSSIBLE_DUPLICATE",
      plannedAction: "review_existing",
      matches: [
        {
          id: 202,
          first_name: "Ivan",
          last_name: "Test",
          email: null,
          phone: null,
          date_of_birth: null,
          matchReasons: ["email"],
        },
      ],
    });
    const resolved = resolveReportEvidence(row);
    assert.deepEqual(resolved.reasonCodes, ["SOFT_EMAIL"]);
    assert.equal(resolved.sourceKind, "existing_member");
    assert.equal(resolved.matchingMemberRef, "club member #202");
  });

  it("flags secondary within-file overlap without inventing codes", () => {
    const primary = evidence({
      primaryReason: "SAME_EXTERNAL_CODE",
      reasonCodes: ["SAME_EXTERNAL_CODE", "EXISTING_DATABASE_MATCH"],
      sourceKind: "existing_member",
      matchingMemberRef: "club member #55",
      strength: "strong_identifier",
      suggestedAction: "review_existing",
    });
    const within = evidence({
      primaryReason: "WITHIN_FILE_DUPLICATE",
      reasonCodes: ["WITHIN_FILE_DUPLICATE", "SAME_EXTERNAL_CODE"],
      sourceKind: "within_file",
      matchingRowNumber: 7,
      strength: "possible_match",
      suggestedAction: "manual_verification_required",
    });
    const row = baseRow({
      rowNumber: 8,
      duplicateClass: "EXACT_MATCH",
      plannedAction: "review_existing",
      duplicateTransparency: {
        classification: "EXACT_MATCH",
        evidences: [primary, within],
        primary,
      },
    });
    const resolved = resolveReportEvidence(row);
    assert.equal(resolved.secondaryWithinFileOverlap, true);
    assert.equal(resolved.sourceKind, "existing_member");
    assert.deepEqual(resolved.reasonCodes, [
      "SAME_EXTERNAL_CODE",
      "EXISTING_DATABASE_MATCH",
    ]);
  });
});

describe("buildDuplicateReviewReport", () => {
  it("builds an empty workbook with Summary + All rows headers", async () => {
    const bytes = await buildDuplicateReviewReport([]);
    assert.ok(bytes instanceof Uint8Array);
    assert.ok(bytes.byteLength > 0);

    const wb = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- exceljs Buffer typing
    await wb.xlsx.load(Buffer.from(bytes) as any);

    assert.equal(wb.worksheets.length, 2);
    assert.equal(wb.worksheets[0]!.name, "Summary");
    assert.equal(wb.worksheets[1]!.name, "All rows");

    const summary = wb.getWorksheet("Summary")!;
    assert.equal(summary.getRow(1).getCell(1).value, "Category");
    assert.equal(summary.getRow(2).getCell(2).value, 0);

    const detail = wb.getWorksheet("All rows")!;
    assert.equal(detail.getRow(1).getCell(1).value, "Source row number");
    assert.equal(detail.rowCount, 1);
  });

  it("exports synthetic duplicate rows with reason codes and sanitizes injection", async () => {
    const primary = evidence({
      primaryReason: "SAME_OIB",
      reasonCodes: ["SAME_OIB", "EXISTING_DATABASE_MATCH"],
      sourceKind: "existing_member",
      matchingMemberRef: "club member #101",
      strength: "strong_identifier",
      suggestedAction: "review_existing",
      summary: "Matched existing member by OIB",
    });

    const rows: ImportRow[] = [
      baseRow({
        rowNumber: 2,
        duplicateClass: "EXACT_MATCH",
        plannedAction: "review_existing",
        selected: false,
        mapped: mapped({
          first_name: "Ana",
          last_name: "=Horvat",
        }),
        duplicateTransparency: {
          classification: "EXACT_MATCH",
          evidences: [primary],
          primary,
        },
        matches: [
          {
            id: 101,
            first_name: "Ana",
            last_name: "Horvat",
            email: "should-not-appear@example.test",
            phone: "0910000000",
            date_of_birth: "2012-03-15",
            oib: "12345678903",
            matchReasons: ["oib"],
            evidence: primary,
          },
        ],
      }),
      baseRow({
        rowNumber: 3,
        duplicateClass: "POSSIBLE_DUPLICATE",
        plannedAction: "review_existing",
        selected: true,
        mapped: mapped({ first_name: "Ivan", last_name: "Kovač" }),
        matches: [
          {
            id: -1_000_003,
            first_name: "Ivan",
            last_name: "Kovač",
            email: null,
            phone: null,
            date_of_birth: "2010-07-01",
            matchReasons: ["within_file_name_dob", "import_row:5"],
          },
        ],
      }),
      baseRow({
        rowNumber: 9,
        duplicateClass: "NEW",
        plannedAction: "import_as_new",
        selected: true,
        mapped: mapped({ first_name: "New", last_name: "Candidate" }),
      }),
    ];

    const bytes = await buildDuplicateReviewReport(rows);
    const wb = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- exceljs Buffer typing
    await wb.xlsx.load(Buffer.from(bytes) as any);

    const summary = wb.getWorksheet("Summary")!;
    const summaryText = Array.from({ length: summary.rowCount }, (_, i) => {
      const r = summary.getRow(i + 1);
      return `${r.getCell(1).value}|${r.getCell(2).value}`;
    }).join("\n");
    assert.match(summaryText, /Confirmed match\|1/);
    assert.match(summaryText, /Possible match\|1/);
    assert.match(summaryText, /New candidate\|1/);
    assert.match(summaryText, /Total source rows\|3/);

    const detail = wb.getWorksheet("All rows")!;
    const row2 = detail.getRow(2);
    assert.equal(row2.getCell(1).value, 2);
    assert.equal(String(row2.getCell(2).value), "'=Horvat Ana");
    assert.equal(String(row2.getCell(3).value), "Confirmed match");
    assert.match(String(row2.getCell(4).value), /Same OIB/);
    assert.match(String(row2.getCell(4).value), /Existing club member match/);
    assert.equal(String(row2.getCell(5).value), "Existing club member");
    assert.equal(String(row2.getCell(6).value), "club member #101");
    assert.equal(String(row2.getCell(7).value), "Review existing");
    assert.equal(String(row2.getCell(8).value), "skipped");

    const detailDump = Array.from({ length: detail.rowCount }, (_, i) => {
      const r = detail.getRow(i + 1);
      return [1, 2, 3, 4, 5, 6, 7, 8, 9]
        .map((c) => String(r.getCell(c).value ?? ""))
        .join("|");
    }).join("\n");
    assert.doesNotMatch(detailDump, /should-not-appear@example\.test/);
    assert.doesNotMatch(detailDump, /0910000000/);
    assert.doesNotMatch(detailDump, /12345678903/);

    const row3 = detail.getRow(3);
    assert.equal(row3.getCell(1).value, 3);
    assert.equal(String(row3.getCell(3).value), "Possible match");
    assert.match(String(row3.getCell(4).value), /Within-file duplicate/);
    assert.equal(String(row3.getCell(5).value), "Within file");
    assert.equal(String(row3.getCell(6).value), "Row 5");
    assert.equal(String(row3.getCell(8).value), "selected");
  });
});
