import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ExcelJS from "exceljs";

import {
  buildMembersExportWorkbook,
  buildMembersPrintHtml,
  escapeMembersExportHtml,
  memberExportName,
  membersExportDate,
  membersExportFilename,
  membersPrintGroupLabel,
  membersPrintProgramLabel,
  sanitizeMembersExportCell,
} from "./members-export";

test("export filename uses the ABASA date pattern", () => {
  assert.equal(membersExportFilename("2026-12-22"), "ABASA_Members_2026-12-22.xlsx");
  assert.equal(membersExportDate(new Date("2026-12-22T21:08:00.000Z")), "2026-12-22");
});

test("workbook keeps Croatian characters and the four directory columns", async () => {
  const bytes = await buildMembersExportWorkbook([
    {
      name: memberExportName("Ana", "Kovač"),
      email: "ana.kovac@example.com",
      phone: "+385 91 111 222",
      status: "Active",
    },
    {
      name: "Šime Đurić",
      email: "",
      phone: "",
      status: "Inactive",
    },
  ]);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as never);
  const sheet = workbook.getWorksheet("Members");
  assert.ok(sheet);
  assert.deepEqual(
    ["Name", "Email", "Phone", "Status"].map((_, index) => sheet.getRow(1).getCell(index + 1).value),
    ["Name", "Email", "Phone", "Status"]
  );
  assert.equal(sheet.getRow(2).getCell(1).value, "Ana Kovač");
  assert.equal(sheet.getRow(2).getCell(3).value, "+385 91 111 222");
  assert.equal(sheet.getRow(3).getCell(1).value, "Šime Đurić");
  assert.equal(sheet.rowCount, 3);
});

test("print document includes club, date, columns, and escapes member text", () => {
  const html = buildMembersPrintHtml({
    clubName: "GK <Aura>",
    programName: "Natjecatelji",
    groupName: "U14",
    exportedOn: "2026-12-22",
    rows: [
      {
        name: "Ana Kovač",
        email: "ana@example.com",
        phone: "091",
        status: "Active",
      },
    ],
  });
  assert.match(html, /GK &lt;Aura&gt;/);
  assert.match(html, /<dt>Program<\/dt><dd>Natjecatelji<\/dd>/);
  assert.match(html, /<dt>Grupa<\/dt><dd>U14<\/dd>/);
  assert.match(html, /<dt>Datum izrade<\/dt><dd>2026-12-22<\/dd>/);
  assert.match(html, /<dt>Ukupno članova<\/dt><dd>1<\/dd>/);
  assert.match(html, /<th>Ime i prezime<\/th><th>E-mail<\/th><th>Telefon<\/th><th>Status članstva<\/th>/);
  assert.match(html, /Ana Kovač/);
  assert.match(html, /Aktivan/);
  assert.match(html, /size: A4 portrait/);
  assert.equal(escapeMembersExportHtml(`A&B`), "A&amp;B");
  assert.equal(sanitizeMembersExportCell("=1+1"), "'=1+1");
});

test("print header uses Svi programi and Sve grupe when filters are empty", () => {
  assert.equal(membersPrintProgramLabel(""), "Svi programi");
  assert.equal(membersPrintProgramLabel("  Škola gimnastike  "), "Škola gimnastike");
  assert.equal(membersPrintGroupLabel(null), "Sve grupe");
  assert.equal(membersPrintGroupLabel("Početnici"), "Početnici");

  const html = buildMembersPrintHtml({
    clubName: "GK Šibenik",
    exportedOn: "2026-12-22",
    rows: [],
  });
  assert.match(html, /<dt>Program<\/dt><dd>Svi programi<\/dd>/);
  assert.match(html, /<dt>Grupa<\/dt><dd>Sve grupe<\/dd>/);
  assert.match(html, /<dt>Ukupno članova<\/dt><dd>0<\/dd>/);
});

test("export actions stay on the signed-in club and ignore the current page", () => {
  const actions = readFileSync("app/dashboard/members/_lib/actions.ts", "utf8");
  const exportFn = actions.slice(actions.indexOf("export async function listMembersForExport"));
  const filterNames = actions.slice(actions.indexOf("function membersPrintFilterNames"));
  assert.match(exportFn, /resolveMembersListScope/);
  assert.match(exportFn, /\.eq\("club_id", scope\.clubId\)/);
  assert.match(exportFn, /EXPORT_PAGE_SIZE/);
  assert.match(exportFn, /\.order\("id", \{ ascending: false \}\)/);
  assert.match(exportFn, /membersPrintFilterNames/);
  assert.match(filterNames, /selectedProgramId/);
  assert.match(filterNames, /selectedGroupId/);
  assert.doesNotMatch(exportFn, /parsed\.page/);
  const page = readFileSync("app/dashboard/members/page.tsx", "utf8");
  assert.match(page, /MembersDirectoryActions/);
  assert.match(page, /search=\{result\.search\}/);
  const printPage = readFileSync("app/dashboard/members/print/page.tsx", "utf8");
  assert.match(printPage, /requireClubManager/);
  assert.match(printPage, /listMembersForExport/);
  assert.match(printPage, /payload\.programName/);
  assert.match(printPage, /payload\.groupName/);
  assert.match(printPage, /payload\.rows\.length/);
  assert.match(printPage, /Ukupno članova/);
  assert.match(printPage, /POPIS ČLANOVA/);
});
