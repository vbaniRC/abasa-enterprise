/**
 * Members Import 1.4 — execution report (Agent 4).
 * Run: npx tsx --test app/dashboard/members/import/_lib/execution-report.test.ts
 *
 * Synthetic data only — no real PII.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import ExcelJS from "exceljs";

import {
  buildExecutionReport,
  executionReportStatusLabel,
  summarizeExecutionReport,
} from "./execution-report";
import { sanitizeReportCell } from "./duplicate-report";
import type {
  ImportExecutionResult,
  ImportRow,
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
  overrides: Partial<ImportRow> & Pick<ImportRow, "rowNumber">
): ImportRow {
  return {
    source: {},
    mapped: mapped({ first_name: "Test", last_name: "Member" }),
    issues: [],
    matches: [],
    duplicateClass: "NEW",
    plannedAction: "import_as_new",
    parentPlan: deferredParent,
    schemaUnsupported: [],
    selected: true,
    ...overrides,
  };
}

function dryRunResult(
  overrides: Partial<ImportExecutionResult> = {}
): ImportExecutionResult {
  return {
    mode: "dry_run",
    imported: 1,
    skipped: 1,
    failed: 0,
    needsReview: 1,
    persisted: false,
    message: "Production member import writes are disabled.",
    rowResults: [
      { rowNumber: 1, status: "dry_run", detail: "Would import as new" },
      { rowNumber: 2, status: "skipped", detail: "Not selected" },
      { rowNumber: 3, status: "needs_review", detail: "Ambiguous" },
    ],
    ...overrides,
  };
}

describe("executionReportStatusLabel", () => {
  it("never labels non-persisted outcomes as IMPORTED", () => {
    assert.equal(
      executionReportStatusLabel("imported", false),
      "DRY-RUN / Simulated"
    );
    assert.equal(
      executionReportStatusLabel("dry_run", false),
      "DRY-RUN / Simulated"
    );
    assert.equal(executionReportStatusLabel("imported", true), "IMPORTED");
  });

  it("maps skipped / failed / needs_review", () => {
    assert.equal(executionReportStatusLabel("skipped", false), "SKIPPED");
    assert.equal(executionReportStatusLabel("failed", false), "FAILED");
    assert.equal(
      executionReportStatusLabel("needs_review", false),
      "NEEDS_REVIEW"
    );
  });
});

describe("summarizeExecutionReport", () => {
  it("counts dry-run rows and preserves aggregates", () => {
    const summary = summarizeExecutionReport(dryRunResult());
    assert.equal(summary.persisted, false);
    assert.equal(summary.mode, "dry_run");
    assert.equal(summary.imported, 1);
    assert.equal(summary.skipped, 1);
    assert.equal(summary.needsReview, 1);
    assert.equal(summary.dryRunRows, 1);
    assert.equal(summary.totalRowResults, 3);
  });

  it("treats non-persisted imported status as simulated", () => {
    const summary = summarizeExecutionReport(
      dryRunResult({
        rowResults: [{ rowNumber: 1, status: "imported" }],
        persisted: false,
      })
    );
    assert.equal(summary.dryRunRows, 1);
  });
});

describe("buildExecutionReport — privacy + formula sanitize", () => {
  it("includes display name, row, status only — no OIB/email/phone", async () => {
    const rows: ImportRow[] = [
      baseRow({
        rowNumber: 1,
        mapped: mapped({
          first_name: "Ana",
          last_name: "Horvat",
          oib: "12345678901",
          email: "ana@example.com",
          phone: "+38591111111",
        }),
      }),
      baseRow({
        rowNumber: 2,
        mapped: mapped({
          first_name: "Ivo",
          last_name: "Kovač",
        }),
        selected: false,
        plannedAction: "skip",
      }),
      baseRow({
        rowNumber: 3,
        mapped: mapped({
          first_name: "Mia",
          last_name: "Babić",
        }),
        duplicateClass: "NEEDS_REVIEW",
        plannedAction: "review_existing",
      }),
    ];

    const bytes = await buildExecutionReport(dryRunResult(), rows);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(bytes) as never);

    const summarySheet = workbook.getWorksheet("Summary");
    assert.ok(summarySheet);
    const summaryText = JSON.stringify(
      summarySheet.getSheetValues?.() ?? [...summarySheet.getRows(1, 20)!]
    );
    assert.match(summaryText, /Simulated|dry-run|DRY-RUN/i);
    assert.doesNotMatch(summaryText, /12345678901/);
    assert.doesNotMatch(summaryText, /ana@example\.com/);
    assert.doesNotMatch(summaryText, /\+38591111111/);

    const detail = workbook.getWorksheet("Row results");
    assert.ok(detail);
    const header = detail.getRow(1).values as Array<string | number | undefined>;
    assert.ok(header.includes("Source row number"));
    assert.ok(header.includes("Member display name"));
    assert.ok(header.includes("Status"));
    assert.equal(header.includes("OIB"), false);
    assert.equal(header.includes("Email"), false);
    assert.equal(header.includes("Phone"), false);

    const row1 = detail.getRow(2);
    assert.equal(row1.getCell(1).value, 1);
    assert.equal(row1.getCell(2).value, "Horvat Ana");
    assert.equal(row1.getCell(3).value, "DRY-RUN / Simulated");

    const row2 = detail.getRow(3);
    assert.equal(row2.getCell(3).value, "SKIPPED");

    const row3 = detail.getRow(4);
    assert.equal(row3.getCell(3).value, "NEEDS_REVIEW");
  });

  it("sanitizes formula-prone display names", async () => {
    assert.equal(sanitizeReportCell("=1+1"), "'=1+1");

    const rows: ImportRow[] = [
      baseRow({
        rowNumber: 1,
        mapped: mapped({ first_name: "Hack", last_name: "=CMD()" }),
      }),
    ];
    const result = dryRunResult({
      imported: 1,
      skipped: 0,
      needsReview: 0,
      rowResults: [{ rowNumber: 1, status: "dry_run" }],
    });

    const bytes = await buildExecutionReport(result, rows);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(bytes) as never);
    const detail = workbook.getWorksheet("Row results");
    assert.ok(detail);
    const nameCell = detail.getRow(2).getCell(2).value;
    assert.equal(nameCell, "'=CMD() Hack");
  });

  it("does not export raw database diagnostics", async () => {
    const secret = "hidden.person@example.test";
    const result = dryRunResult({
      message:
        `duplicate key value violates unique constraint "members_email_key" Key (email)=(${secret})`,
      rowResults: [
        {
          rowNumber: 1,
          status: "failed",
          detail: `invalid input syntax for type date: "2012-13-40" ${secret}`,
        },
      ],
    });
    const bytes = await buildExecutionReport(result, [
      baseRow({ rowNumber: 1 }),
    ]);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(bytes) as never);
    const summary = workbook.getWorksheet("Summary");
    assert.ok(summary);
    const dump = JSON.stringify(summary.getSheetValues());
    assert.doesNotMatch(dump, /members_email_key/);
    assert.doesNotMatch(dump, /hidden\.person@example\.test/);
    assert.doesNotMatch(dump, /duplicate key/);
    assert.match(dump, /could not be completed/i);
  });
});
