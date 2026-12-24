import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildMembersPrintHtml } from "./members-export";
import {
  membersExportMessages,
  resolveMembersExportLocale,
} from "./members-export-i18n";
import {
  MEMBERS_EXCEL_STORAGE_KEY,
  MEMBERS_PRINT_COLUMN_IDS,
  MEMBERS_PRINT_STORAGE_KEY,
  defaultMembersPrintPreference,
  membersPrintCell,
  membersPrintGenderLabel,
  membersPrintUsesLandscape,
  moveMembersPrintColumn,
  parseMembersExportColumns,
  parseMembersPrintColumns,
  readMembersExcelPreference,
  readMembersPrintPreference,
  selectedMembersPrintColumns,
  serializeMembersPrintColumns,
  writeMembersExcelPreference,
  writeMembersPrintPreference,
  type MembersPrintRow,
} from "./members-print-columns";

const sample: MembersPrintRow = {
  name: "Šime Đurić",
  email: "sime.djuric.with.a.very.long.address@example-club.hr",
  phone: "+385 91 111 222",
  status: "Active",
  joined: "2024-03-09T10:00:00.000Z",
  code: "ŠK-014",
  birthdate: "2012-06-01",
  gender: "Muški",
  address: "Ulica kneza Domagoja 12, Šibenik",
};

test("default print columns keep the Print 1.0 set and exclude OIB", () => {
  assert.deepEqual(parseMembersPrintColumns(undefined), [
    "name",
    "email",
    "phone",
    "status",
  ]);
  assert.equal(MEMBERS_PRINT_COLUMN_IDS.includes("oib" as never), false);
  assert.deepEqual(parseMembersPrintColumns("oib,photo,name"), ["name"]);
  assert.deepEqual(parseMembersPrintColumns("oib"), [
    "name",
    "email",
    "phone",
    "status",
  ]);
  assert.deepEqual(parseMembersExportColumns([]), []);
  assert.deepEqual(parseMembersExportColumns(undefined), [
    "name",
    "email",
    "phone",
    "status",
  ]);
});

test("one selected column prints only that column", () => {
  const html = buildMembersPrintHtml({
    clubName: "GK Šibenik",
    exportedOn: "2026-12-23",
    rows: [sample],
    columns: ["name"],
  });
  assert.match(html, /<th>Full Name<\/th>/);
  assert.doesNotMatch(html, /<th>Email<\/th>/);
  assert.match(html, /Šime Đurić/);
  assert.match(html, /size: A4 portrait/);
});

test("all allowed columns print in the chosen order and use landscape", () => {
  const columns = parseMembersPrintColumns(
    "address,gender,birthdate,code,joined,status,phone,email,name"
  );
  assert.deepEqual(columns, [
    "address",
    "gender",
    "birthdate",
    "code",
    "joined",
    "status",
    "phone",
    "email",
    "name",
  ]);
  assert.equal(membersPrintUsesLandscape(columns), true);
  const html = buildMembersPrintHtml({
    clubName: "GK Aura",
    exportedOn: "2026-12-23",
    rows: [sample],
    columns,
  });
  assert.match(
    html,
    /<th>Address<\/th><th>Gender<\/th><th>Date of Birth<\/th><th>Member Code<\/th><th>Join Date<\/th><th>Membership Status<\/th><th>Phone<\/th><th>Email<\/th><th>Full Name<\/th>/
  );
  assert.match(html, /size: A4 landscape/);
  assert.match(html, /Ulica kneza Domagoja 12, Šibenik/);
  assert.match(html, /2024-03-09/);
  assert.match(html, /2012-06-01/);
  assert.match(html, /Male/);
  assert.doesNotMatch(html, /OIB/);
});

test("column order can move without dropping unselected columns", () => {
  const moved = moveMembersPrintColumn(
    ["name", "email", "phone", "status"],
    "status",
    -1
  );
  assert.deepEqual(moved, ["name", "email", "status", "phone"]);
  assert.equal(
    serializeMembersPrintColumns(["phone", "name", "phone", "oib"]),
    "phone,name"
  );
});

test("empty column selection is rejected by the dialog contract", () => {
  const dialog = readFileSync(
    "app/dashboard/members/_components/MembersPrintDialog.tsx",
    "utf8"
  );
  assert.match(dialog, /disabled=\{!canConfirm\}/);
  assert.match(dialog, /messages\.selectAtLeastOneColumn/);
  assert.match(dialog, /messages\.selectAll/);
  assert.match(dialog, /messages\.clearSelection/);
  assert.match(dialog, /messages\.cancel/);
  assert.match(dialog, /messages\.previewPdf/);
  assert.match(dialog, /messages\.exportToExcel/);
  assert.match(dialog, /messages\.customizePdfReport/);
  assert.match(dialog, /messages\.customizeExcelReport/);
  assert.doesNotMatch(dialog, /OIB/);
  const messages = membersExportMessages();
  assert.equal(messages.selectAtLeastOneColumn, "Select at least one column.");
  assert.equal(messages.selectAll, "Select All");
  assert.equal(messages.clearSelection, "Clear Selection");
  assert.equal(messages.cancel, "Cancel");
  assert.equal(messages.previewPdf, "Preview PDF");
  assert.equal(messages.customizePdfReport, "Customize PDF Report");
  assert.equal(messages.customizeExcelReport, "Customize Excel Report");
  assert.equal(messages.moveUp, "Move Up");
  assert.equal(messages.moveDown, "Move Down");
});

test("empty member list still prints the report header", () => {
  const html = buildMembersPrintHtml({
    clubName: "GK Šibenik",
    exportedOn: "2026-12-23",
    rows: [],
    columns: ["name", "status"],
  });
  assert.match(html, /MEMBERS DIRECTORY/);
  assert.match(html, /Total Members<\/dt><dd>0<\/dd>/);
  assert.match(html, /No members match the current filters/);
});

test("print document keeps Croatian characters, long values, header, and footer", () => {
  const html = buildMembersPrintHtml({
    clubName: "Gimnastički klub Šibenik",
    programName: "Škola gimnastike",
    groupName: "Početnici",
    exportedOn: "2026-12-23",
    rows: [sample],
    columns: ["name", "email", "address"],
  });
  assert.match(html, /Gimnastički klub Šibenik/);
  assert.match(html, /Škola gimnastike/);
  assert.match(html, /Početnici/);
  assert.match(html, /sime\.djuric\.with\.a\.very\.long\.address@example-club\.hr/);
  assert.match(html, /overflow-wrap: anywhere/);
  assert.match(html, /thead \{ display: table-header-group; \}/);
  assert.match(html, /content: "ABASA"/);
  assert.match(html, /counter\(page\)/);
  assert.match(html, /charset="utf-8"/);
  assert.match(html, /lang="en"/);
  assert.equal(membersPrintCell(sample, "status"), "Active");
  assert.equal(membersPrintGenderLabel("ženski"), "Female");
  assert.equal(membersPrintGenderLabel("ženska"), "Female");
  assert.equal(membersPrintGenderLabel("zenska"), "Female");
  assert.equal(membersPrintGenderLabel("F"), "Female");
  assert.equal(membersPrintGenderLabel("Ostalo"), "Other");
  assert.equal(membersPrintGenderLabel("Muški"), "Male");
});

test("a failed preference write does not throw", () => {
  const storage = {
    setItem() {
      throw new Error("QuotaExceededError");
    },
  };
  assert.doesNotThrow(() =>
    writeMembersPrintPreference(storage, defaultMembersPrintPreference())
  );
  assert.doesNotThrow(() =>
    writeMembersExcelPreference(storage, defaultMembersPrintPreference())
  );
  const dialog = readFileSync(
    "app/dashboard/members/_components/MembersPrintDialog.tsx",
    "utf8"
  );
  assert.match(dialog, /browserMembersPrintStorage/);
  assert.doesNotMatch(dialog, /window\.localStorage/);
});

test("preview page does not print automatically", () => {
  const button = readFileSync(
    "app/dashboard/members/print/PrintMembersButton.tsx",
    "utf8"
  );
  const printPage = readFileSync("app/dashboard/members/print/page.tsx", "utf8");
  const directory = readFileSync(
    "app/dashboard/members/_components/MembersDirectoryActions.tsx",
    "utf8"
  );
  assert.match(button, /onClick=\{\(\) => window\.print\(\)\}/);
  assert.match(button, /printOrSavePdf/);
  assert.doesNotMatch(button, /useEffect/);
  assert.doesNotMatch(button, /autoPrint/);
  assert.doesNotMatch(button, /planMembersAutoPrint/);
  assert.doesNotMatch(printPage, /autoPrint/);
  assert.doesNotMatch(directory, /print=1/);
  assert.match(directory, /Preview PDF|onConfirm/);
  assert.match(directory, /kind="excel"/);
  assert.match(directory, /setExcelOpen\(true\)/);
});

test("last column choice is stored without member personal data", () => {
  const memory = new Map<string, string>();
  const storage = {
    getItem(key: string) {
      return memory.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      memory.set(key, value);
    },
  };
  writeMembersPrintPreference(storage, {
    order: ["status", "name", "email", "phone", "joined", "code", "birthdate", "gender", "address"],
    selected: ["status", "name"],
  });
  writeMembersExcelPreference(storage, {
    order: ["code", "name", "email", "phone", "status", "joined", "birthdate", "gender", "address"],
    selected: ["code"],
  });
  const savedPrint = memory.get(MEMBERS_PRINT_STORAGE_KEY) ?? "";
  const savedExcel = memory.get(MEMBERS_EXCEL_STORAGE_KEY) ?? "";
  assert.match(savedPrint, /"selected":\["status","name"\]/);
  assert.match(savedExcel, /"selected":\["code"\]/);
  assert.doesNotMatch(savedPrint, /Šime|example-club|091/);
  assert.doesNotMatch(savedExcel, /Šime|example-club|091/);
  const loaded = readMembersPrintPreference(storage);
  assert.deepEqual(selectedMembersPrintColumns(loaded), ["status", "name"]);
  assert.deepEqual(selectedMembersPrintColumns(readMembersExcelPreference(storage)), [
    "code",
  ]);
  assert.deepEqual(
    selectedMembersPrintColumns(defaultMembersPrintPreference()),
    ["name", "email", "phone", "status"]
  );
});

test("print stays club-scoped, filter-scoped, and free of OIB", () => {
  const actions = readFileSync("app/dashboard/members/_lib/actions.ts", "utf8");
  const exportLoader = actions.slice(
    actions.indexOf("async function loadMembersForExport"),
    actions.indexOf("async function loadMemberGroupLinks")
  );
  const exportFn = actions.slice(
    actions.indexOf("export async function listMembersForExport"),
    actions.indexOf("export type MembersGroupedPrintPayload")
  );
  const printPage = readFileSync("app/dashboard/members/print/page.tsx", "utf8");
  const directory = readFileSync(
    "app/dashboard/members/_components/MembersDirectoryActions.tsx",
    "utf8"
  );
  assert.match(exportFn, /resolveMembersListScope/);
  assert.match(exportLoader, /\.eq\("club_id", scope\.clubId\)/);
  assert.match(exportLoader, /EXPORT_PAGE_SIZE/);
  assert.doesNotMatch(exportFn, /parsed\.page/);
  assert.doesNotMatch(exportLoader, /parsed\.page/);
  assert.doesNotMatch(exportLoader, /oib/);
  assert.match(actions, /external_code/);
  assert.match(actions, /date_of_birth/);
  assert.match(exportLoader, /MEMBERS_EXPORT_COLUMNS/);
  assert.match(printPage, /requireClubManager/);
  assert.match(printPage, /listMembersForExport/);
  assert.match(printPage, /parseMembersPrintColumns/);
  assert.match(printPage, /messages\.reportTitle/);
  assert.match(directory, /MembersPrintDialog/);
  assert.match(directory, /search/);
  assert.match(directory, /query\.set\("columns"/);
  assert.doesNotMatch(directory, /oib/);
});

test("export localization defaults to English and keeps a Croatian catalog", () => {
  assert.equal(resolveMembersExportLocale(undefined), "en");
  assert.equal(membersExportMessages().reportTitle, "MEMBERS DIRECTORY");
  assert.equal(membersExportMessages("hr").reportTitle, "POPIS ČLANOVA");
  assert.equal(membersExportMessages().columns.name, "Full Name");
  const layout = readFileSync("app/layout.tsx", "utf8");
  assert.match(layout, /lang="en"/);
});
