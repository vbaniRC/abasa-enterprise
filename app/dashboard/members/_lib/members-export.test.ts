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
import { MEMBERS_PRINT_COLUMN_IDS } from "./members-print-columns";

const fullRow = {
  name: memberExportName("Ana", "Kovač"),
  email: "ana.kovac@example.com",
  phone: "+385 91 111 222",
  status: "Active" as const,
  joined: "2024-03-09T10:00:00.000Z",
  code: "0014",
  birthdate: "2012-06-01",
  gender: "Ženski",
  address: "Ulica kneza Domagoja 12, Šibenik",
};

test("export filename uses the ABASA date pattern", () => {
  assert.equal(membersExportFilename("2026-12-22"), "ABASA_Members_2026-12-22.xlsx");
  assert.equal(membersExportDate(new Date("2026-12-22T21:08:00.000Z")), "2026-12-22");
});

test("workbook keeps Croatian characters and the four default columns", async () => {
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
    ["Full Name", "Email", "Phone", "Membership Status"].map(
      (_, index) => sheet.getRow(1).getCell(index + 1).value
    ),
    ["Full Name", "Email", "Phone", "Membership Status"]
  );
  assert.equal(sheet.getRow(2).getCell(1).value, "Ana Kovač");
  assert.equal(sheet.getRow(2).getCell(3).value, "+385 91 111 222");
  assert.equal(sheet.getRow(2).getCell(4).value, "Active");
  assert.equal(sheet.getRow(3).getCell(1).value, "Šime Đurić");
  assert.equal(sheet.getRow(3).getCell(4).value, "Inactive");
  assert.equal(sheet.columnCount, 4);
  assert.equal(sheet.rowCount, 3);
});

test("workbook can export one column, all nine columns, and a custom order", async () => {
  const one = await buildMembersExportWorkbook([fullRow], ["code"]);
  const oneBook = new ExcelJS.Workbook();
  await oneBook.xlsx.load(Buffer.from(one) as never);
  const oneSheet = oneBook.getWorksheet("Members");
  assert.ok(oneSheet);
  assert.equal(oneSheet.getRow(1).getCell(1).value, "Member Code");
  assert.equal(oneSheet.getRow(2).getCell(1).value, "0014");
  assert.equal(oneSheet.columnCount, 1);

  const all = await buildMembersExportWorkbook([fullRow], [...MEMBERS_PRINT_COLUMN_IDS]);
  const allBook = new ExcelJS.Workbook();
  await allBook.xlsx.load(Buffer.from(all) as never);
  const allSheet = allBook.getWorksheet("Members");
  assert.ok(allSheet);
  assert.deepEqual(
    MEMBERS_PRINT_COLUMN_IDS.map((_, index) => allSheet.getRow(1).getCell(index + 1).value),
    [
      "Full Name",
      "Email",
      "Phone",
      "Membership Status",
      "Join Date",
      "Member Code",
      "Date of Birth",
      "Gender",
      "Address",
    ]
  );
  assert.equal(allSheet.getRow(2).getCell(5).value, "2024-03-09");
  assert.equal(allSheet.getRow(2).getCell(7).value, "2012-06-01");
  assert.equal(allSheet.getRow(2).getCell(8).value, "Female");
  assert.equal(allSheet.columnCount, 9);

  const custom = await buildMembersExportWorkbook(
    [fullRow],
    ["status", "name", "phone"]
  );
  const customBook = new ExcelJS.Workbook();
  await customBook.xlsx.load(Buffer.from(custom) as never);
  const customSheet = customBook.getWorksheet("Members");
  assert.ok(customSheet);
  assert.deepEqual(
    [1, 2, 3].map((index) => customSheet.getRow(1).getCell(index).value),
    ["Membership Status", "Full Name", "Phone"]
  );
});

test("workbook stores phone and member code as text and blocks formula injection", async () => {
  const bytes = await buildMembersExportWorkbook(
    [
      {
        ...fullRow,
        name: "=1+1",
        phone: "+38591111222",
        code: "0014",
      },
    ],
    ["name", "phone", "code"]
  );
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as never);
  const sheet = workbook.getWorksheet("Members");
  assert.ok(sheet);
  assert.equal(sheet.getRow(2).getCell(1).value, "'=1+1");
  assert.equal(sheet.getRow(2).getCell(2).numFmt, "@");
  assert.equal(sheet.getRow(2).getCell(3).numFmt, "@");
  assert.equal(sheet.getRow(2).getCell(2).value, "+38591111222");
  assert.equal(sheet.getRow(2).getCell(3).value, "0014");
  assert.equal(sanitizeMembersExportCell("=1+1"), "'=1+1");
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
  assert.match(html, /<dt>Club<\/dt><dd>GK &lt;Aura&gt;<\/dd>/);
  assert.match(html, /<dt>Programme<\/dt><dd>Natjecatelji<\/dd>/);
  assert.match(html, /<dt>Group<\/dt><dd>U14<\/dd>/);
  assert.match(html, /<dt>Report Date<\/dt><dd>2026-12-22<\/dd>/);
  assert.match(html, /<dt>Total Members<\/dt><dd>1<\/dd>/);
  assert.match(
    html,
    /<th>Full Name<\/th><th>Email<\/th><th>Phone<\/th><th>Membership Status<\/th>/
  );
  assert.match(html, /Ana Kovač/);
  assert.match(html, /Active/);
  assert.match(html, /size: A4 portrait/);
  assert.match(html, /MEMBERS DIRECTORY/);
  assert.match(html, /ABASA/);
  assert.doesNotMatch(html, /ABASA Enterprise/);
  assert.equal(escapeMembersExportHtml(`A&B`), "A&amp;B");
});

test("print header uses All programmes and All groups when filters are empty", () => {
  assert.equal(membersPrintProgramLabel(""), "All programmes");
  assert.equal(membersPrintProgramLabel("  Škola gimnastike  "), "Škola gimnastike");
  assert.equal(membersPrintGroupLabel(null), "All groups");
  assert.equal(membersPrintGroupLabel("Početnici"), "Početnici");

  const html = buildMembersPrintHtml({
    clubName: "GK Šibenik",
    exportedOn: "2026-12-22",
    rows: [],
  });
  assert.match(html, /<dt>Programme<\/dt><dd>All programmes<\/dd>/);
  assert.match(html, /<dt>Group<\/dt><dd>All groups<\/dd>/);
  assert.match(html, /<dt>Total Members<\/dt><dd>0<\/dd>/);
});

test("export actions stay on the signed-in club and ignore the current page", () => {
  const actions = readFileSync("app/dashboard/members/_lib/actions.ts", "utf8");
  const exportFn = actions.slice(
    actions.indexOf("export async function listMembersForExport"),
    actions.indexOf("export type MembersGroupedPrintPayload")
  );
  const exportLoader = actions.slice(
    actions.indexOf("async function loadMembersForExport"),
    actions.indexOf("async function loadMemberGroupLinks")
  );
  const filterNames = actions.slice(actions.indexOf("function membersPrintFilterNames"));
  const workbookFn = actions.slice(actions.indexOf("export async function exportMembersWorkbook"));
  assert.match(exportFn, /resolveMembersListScope/);
  assert.match(exportFn, /loadMembersForExport/);
  assert.match(exportLoader, /\.eq\("club_id", scope\.clubId\)/);
  assert.match(exportLoader, /EXPORT_PAGE_SIZE/);
  assert.match(exportLoader, /\.order\("id", \{ ascending: false \}\)/);
  assert.match(exportFn, /membersPrintFilterNames/);
  assert.match(filterNames, /selectedProgramId/);
  assert.match(filterNames, /selectedGroupIds/);
  assert.match(filterNames, /membersGroupFilterLabel/);
  assert.match(actions, /\.in\("group_id", groupIds\)/);
  assert.match(actions, /MEMBERSHIP_PAGE_SIZE/);
  assert.match(actions, /MEMBER_ID_FILTER_CHUNK/);
  assert.match(actions, /if \(left\.created_at === null\) return -1/);
  assert.match(exportLoader, /loadMembersForIdChunks/);
  assert.match(actions, /retainClubGroupIds/);
  assert.match(actions, /uniqueMemberIds/);
  assert.doesNotMatch(exportFn, /parsed\.page/);
  assert.match(workbookFn, /parseMembersExportColumns/);
  assert.match(workbookFn, /Select at least one column/);
  assert.match(workbookFn, /listMembersForExport/);
  const page = readFileSync("app/dashboard/members/page.tsx", "utf8");
  assert.match(page, /MembersDirectoryActions/);
  assert.match(page, /search=\{result\.search\}/);
  const printPage = readFileSync("app/dashboard/members/print/page.tsx", "utf8");
  assert.match(printPage, /requireClubManager/);
  assert.match(printPage, /listMembersForExport/);
  assert.match(printPage, /readMembersGroupSearchParam/);
  assert.match(printPage, /payload\.programName/);
  assert.match(printPage, /payload\.groupName/);
  assert.match(printPage, /payload\.rows\.length/);
  assert.match(printPage, /messages\.totalMembers/);
  assert.match(printPage, /messages\.reportTitle/);
  assert.doesNotMatch(printPage, /autoPrint/);
  assert.doesNotMatch(printPage, /print=1/);
});
