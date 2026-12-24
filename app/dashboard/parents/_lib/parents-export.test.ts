import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ExcelJS from "exceljs";

import {
  buildParentsExportWorkbook,
  buildParentsPrintHtml,
  escapeParentsExportHtml,
  parentExportName,
  parentsDirectoryFilterLabel,
  parentsExportDate,
  parentsExportFilename,
  parentsPrintSearchLabel,
  sanitizeParentsExportCell,
} from "./parents-export";
import { PARENTS_PRINT_COLUMN_IDS } from "./parents-print-columns";

const fullRow = {
  name: parentExportName("Ana", "Kovač"),
  email: "ana.kovac@example.com",
  phone: "+385 91 111 222",
  children: "Mia Horvat; Luka Horvat",
  relationship: "Mia Horvat (Mother); Luka Horvat (Father)",
  created: "2024-03-09T10:00:00.000Z",
};

test("export filename uses the ABASA date pattern", () => {
  assert.equal(parentsExportFilename("2026-12-23"), "ABASA_Parents_2026-12-23.xlsx");
  assert.equal(parentsExportDate(new Date("2026-12-23T21:08:00.000Z")), "2026-12-23");
});

test("workbook keeps Croatian characters and one row per parent", async () => {
  const bytes = await buildParentsExportWorkbook([
    fullRow,
    {
      name: "Šime Đurić",
      email: "",
      phone: "",
      children: "",
      relationship: "",
      created: "",
    },
  ]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as never);
  const sheet = workbook.getWorksheet("Parents");
  assert.ok(sheet);
  assert.deepEqual(
    ["Full Name", "Email", "Phone", "Linked Members", "Relationship"].map(
      (_, index) => sheet.getRow(1).getCell(index + 1).value
    ),
    ["Full Name", "Email", "Phone", "Linked Members", "Relationship"]
  );
  assert.equal(sheet.getRow(2).getCell(1).value, "Ana Kovač");
  assert.equal(sheet.getRow(2).getCell(3).value, "+385 91 111 222");
  assert.equal(sheet.getRow(2).getCell(4).value, "Mia Horvat; Luka Horvat");
  assert.equal(sheet.rowCount, 3);
});

test("workbook exports selected columns in the chosen order", async () => {
  const bytes = await buildParentsExportWorkbook([fullRow], ["children", "name"]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as never);
  const sheet = workbook.getWorksheet("Parents");
  assert.ok(sheet);
  assert.equal(sheet.getRow(1).getCell(1).value, "Linked Members");
  assert.equal(sheet.getRow(1).getCell(2).value, "Full Name");
  assert.equal(sheet.columnCount, 2);

  const all = await buildParentsExportWorkbook([fullRow], [...PARENTS_PRINT_COLUMN_IDS]);
  const allBook = new ExcelJS.Workbook();
  await allBook.xlsx.load(Buffer.from(all) as never);
  const allSheet = allBook.getWorksheet("Parents");
  assert.ok(allSheet);
  assert.equal(allSheet.getRow(2).getCell(5).value, "Mia Horvat (Mother); Luka Horvat (Father)");
  assert.equal(allSheet.getRow(2).getCell(6).value, "2024-03-09");
});

test("workbook stores phone as text and blocks formula injection", async () => {
  const bytes = await buildParentsExportWorkbook(
    [
      {
        ...fullRow,
        name: "=1+1",
        phone: "+38591111222",
        children: "+Mia",
      },
    ],
    ["name", "phone", "children"]
  );
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as never);
  const sheet = workbook.getWorksheet("Parents");
  assert.ok(sheet);
  assert.equal(sheet.getRow(2).getCell(1).value, "'=1+1");
  assert.equal(sheet.getRow(2).getCell(2).numFmt, "@");
  assert.equal(sheet.getRow(2).getCell(2).value, "+38591111222");
  assert.equal(sheet.getRow(2).getCell(3).value, "'+Mia");
  assert.equal(sanitizeParentsExportCell("=1+1"), "'=1+1");
});

test("print document includes ABASA branding, English labels, and escaped text", () => {
  const html = buildParentsPrintHtml({
    clubName: "GK <Aura>",
    search: "Horvat",
    exportedOn: "2026-12-23",
    rows: [fullRow],
    columns: ["name", "children"],
  });
  assert.match(html, /GK &lt;Aura&gt;/);
  assert.match(html, /PARENTS &amp; GUARDIANS DIRECTORY/);
  assert.match(html, /ABASA/);
  assert.match(html, /<dt>Club<\/dt><dd>GK &lt;Aura&gt;<\/dd>/);
  assert.match(html, /<dt>Search<\/dt><dd>Horvat<\/dd>/);
  assert.match(html, /<dt>Report Date<\/dt><dd>2026-12-23<\/dd>/);
  assert.match(html, /<dt>Total Parents<\/dt><dd>1<\/dd>/);
  assert.match(html, /<th>Full Name<\/th><th>Linked Members<\/th>/);
  assert.match(html, /Mia Horvat; Luka Horvat/);
  assert.doesNotMatch(html, /OIB/);
  assert.equal(escapeParentsExportHtml("A&B"), "A&amp;B");
  assert.equal(parentsPrintSearchLabel(""), "All parents");
  assert.equal(
    parentsDirectoryFilterLabel("Horvat", "Mia"),
    "Horvat · Linked member: Mia"
  );
  assert.equal(parentsDirectoryFilterLabel("", ""), "");
});

test("print and export actions stay on the signed-in club and ignore pagination", () => {
  const actions = readFileSync(
    "app/dashboard/parents/_lib/parent-management-actions.ts",
    "utf8"
  );
  const exportFn = actions.slice(actions.indexOf("export async function listParentsForExport"));
  const workbookFn = actions.slice(actions.indexOf("export async function exportParentsWorkbook"));
  assert.match(exportFn, /managerClub/);
  assert.match(exportFn, /\.eq\("club_id", clubId\)/);
  assert.match(exportFn, /EXPORT_PAGE_SIZE/);
  assert.match(exportFn, /parentMatchesDirectorySearch/);
  assert.match(exportFn, /parentIdsLinkedToMemberFilter/);
  assert.doesNotMatch(exportFn, /DIRECTORY_PAGE_SIZE/);
  const linked = actions.slice(
    actions.indexOf("async function linkedChildrenForExport"),
    actions.indexOf("export async function listParentsForExport")
  );
  assert.match(linked, /chunkIds/);
  assert.match(linked, /\.range\(/);
  assert.match(workbookFn, /parseParentsExportColumns/);
  const printPage = readFileSync("app/dashboard/parents/print/page.tsx", "utf8");
  assert.match(printPage, /requireClubManager/);
  assert.match(printPage, /listParentsForExport/);
  assert.match(printPage, /searchParams\?\.member/);
  assert.match(printPage, /PrintParentsButton/);
  assert.doesNotMatch(printPage, /autoPrint/);
  assert.doesNotMatch(printPage, /print=1/);
  assert.doesNotMatch(printPage, /window\.print/);
});
