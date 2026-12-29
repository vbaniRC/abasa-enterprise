import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ExcelJS from "exceljs";

import {
  buildCoachesExportWorkbook,
  buildCoachesPrintHtml,
  coachesExportFilename,
  coachesPrintSearchLabel,
} from "./coaches-export";
import {
  COACHES_PRINT_COLUMN_IDS,
  parseCoachesExportColumns,
  parseCoachesPrintColumns,
} from "./coaches-print-columns";

const fullRow = {
  name: "Šime Đurić",
  email: "sime.djuric@example-club.hr",
  phone: "+385 91 111 222",
  programs: "Judo",
  groups: "U12",
  status: "Active",
};

test("export filename uses the ABASA date pattern", () => {
  assert.equal(coachesExportFilename("2026-12-27"), "ABASA_Coaches_2026-12-27.xlsx");
});

test("workbook keeps Croatian characters and selected columns", async () => {
  const bytes = await buildCoachesExportWorkbook([fullRow], ["groups", "name"]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as never);
  const sheet = workbook.getWorksheet("Coaches");
  assert.ok(sheet);
  assert.equal(sheet.getRow(1).getCell(1).value, "Groups");
  assert.equal(sheet.getRow(1).getCell(2).value, "Full Name");
  assert.equal(sheet.getRow(2).getCell(2).value, "Šime Đurić");
  assert.equal(sheet.columnCount, 2);
});

test("default workbook excludes payroll and identity fields", async () => {
  const bytes = await buildCoachesExportWorkbook([fullRow]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as never);
  const sheet = workbook.getWorksheet("Coaches");
  assert.ok(sheet);
  const headers = COACHES_PRINT_COLUMN_IDS.map(
    (_, index) => sheet.getRow(1).getCell(index + 1).value
  );
  assert.deepEqual(headers, [
    "Full Name",
    "Email",
    "Phone",
    "Programs",
    "Groups",
    "Status",
  ]);
  const source = readFileSync("app/dashboard/coaches/_lib/coaches-export.ts", "utf8");
  assert.doesNotMatch(source, /\boib\b|\biban\b|cijena_po_satu/);
});

test("print html includes club, filters, and Croatian names", () => {
  const html = buildCoachesPrintHtml({
    clubName: "ABASA Klub",
    search: "Šime · Active",
    exportedOn: "2026-12-27",
    rows: [fullRow],
  });
  assert.match(html, /COACHES DIRECTORY/);
  assert.match(html, /ABASA Klub/);
  assert.match(html, /Šime Đurić/);
  assert.match(html, /Šime · Active/);
  assert.match(html, /counter\(page\)/);
  assert.doesNotMatch(html, /OIB|IBAN|Hourly/);
  assert.equal(coachesPrintSearchLabel(""), "All coaches");
});

test("unknown export columns are ignored", () => {
  assert.deepEqual(parseCoachesPrintColumns("name,oib,email"), ["name", "email"]);
  assert.deepEqual(parseCoachesExportColumns(["iban", "status"]), ["status"]);
});

test("export fails closed when the coach schema probe is not ready", () => {
  const actions = readFileSync(
    "app/dashboard/coaches/_lib/coach-management-actions.ts",
    "utf8"
  );
  const printPage = readFileSync("app/dashboard/coaches/print/page.tsx", "utf8");
  const exportAt = actions.indexOf("export async function listCoachesForExport");
  const exportBody = actions.slice(
    exportAt,
    actions.indexOf("export async function exportCoachesWorkbook")
  );
  assert.match(
    exportBody,
    /if \(!schema\.columnsReady\) \{\s*throw new Error\("Unable to export coaches\."\);/
  );
  assert.match(printPage, /Coaches could not be exported|staff\.couldNotLoad/);
});
