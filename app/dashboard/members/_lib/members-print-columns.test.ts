import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildMembersPrintHtml } from "./members-export";
import {
  MEMBERS_PRINT_COLUMN_IDS,
  MEMBERS_PRINT_STORAGE_KEY,
  defaultMembersPrintPreference,
  membersPrintCell,
  membersPrintUsesLandscape,
  moveMembersPrintColumn,
  parseMembersPrintColumns,
  planMembersAutoPrint,
  readMembersPrintPreference,
  selectedMembersPrintColumns,
  serializeMembersPrintColumns,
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
});

test("one selected column prints only that column", () => {
  const html = buildMembersPrintHtml({
    clubName: "GK Šibenik",
    exportedOn: "2026-12-23",
    rows: [sample],
    columns: ["name"],
  });
  assert.match(html, /<th>Ime i prezime<\/th>/);
  assert.doesNotMatch(html, /<th>E-mail<\/th>/);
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
    /<th>Adresa<\/th><th>Spol<\/th><th>Datum rođenja<\/th><th>Šifra člana<\/th><th>Datum učlanjenja<\/th><th>Status članstva<\/th><th>Telefon<\/th><th>E-mail<\/th><th>Ime i prezime<\/th>/
  );
  assert.match(html, /size: A4 landscape/);
  assert.match(html, /Ulica kneza Domagoja 12, Šibenik/);
  assert.match(html, /09\.03\.2024\./);
  assert.match(html, /01\.06\.2012\./);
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
  assert.match(dialog, /disabled=\{!canPrint\}/);
  assert.match(dialog, /Za ispis odaberite najmanje jedan stupac/);
  assert.match(dialog, /Odaberi sve dopuštene stupce/);
  assert.match(dialog, /Poništi odabir/);
  assert.match(dialog, /Odustani/);
  assert.match(dialog, /Ispiši PDF/);
  assert.match(dialog, /Prilagodi PDF izvještaj/);
  assert.doesNotMatch(dialog, /OIB/);
});

test("empty member list still prints the report header", () => {
  const html = buildMembersPrintHtml({
    clubName: "GK Šibenik",
    exportedOn: "2026-12-23",
    rows: [],
    columns: ["name", "status"],
  });
  assert.match(html, /POPIS ČLANOVA/);
  assert.match(html, /Ukupno članova<\/dt><dd>0<\/dd>/);
  assert.match(html, /Nema članova koji odgovaraju trenutačnim filtrima/);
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
  assert.match(html, /ABASA Enterprise/);
  assert.match(html, /counter\(page\)/);
  assert.match(html, /charset="utf-8"/);
  assert.equal(membersPrintCell(sample, "status"), "Aktivan");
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
  const dialog = readFileSync(
    "app/dashboard/members/_components/MembersPrintDialog.tsx",
    "utf8"
  );
  assert.match(dialog, /browserMembersPrintStorage/);
  assert.doesNotMatch(dialog, /window\.localStorage/);
});

test("automatic print is consumed once from the print URL", () => {
  const first = planMembersAutoPrint({
    autoPrint: true,
    href: "https://abasa.local/dashboard/members/print?columns=name&print=1",
    pending: false,
  });
  assert.equal(first.schedule, true);
  assert.equal(first.pending, true);
  assert.equal(first.replacePath, "/dashboard/members/print?columns=name");

  const remount = planMembersAutoPrint({
    autoPrint: true,
    href: "https://abasa.local/dashboard/members/print?columns=name",
    pending: first.pending,
  });
  assert.equal(remount.schedule, true);
  assert.equal(remount.replacePath, null);

  const afterPrint = planMembersAutoPrint({
    autoPrint: true,
    href: "https://abasa.local/dashboard/members/print?columns=name",
    pending: false,
  });
  assert.equal(afterPrint.schedule, false);

  const refresh = planMembersAutoPrint({
    autoPrint: false,
    href: "https://abasa.local/dashboard/members/print?columns=name",
    pending: false,
  });
  assert.equal(refresh.schedule, false);

  const button = readFileSync(
    "app/dashboard/members/print/PrintMembersButton.tsx",
    "utf8"
  );
  assert.match(button, /planMembersAutoPrint/);
  assert.match(button, /history\.replaceState/);
  assert.match(button, /membersAutoPrintPending = false/);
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
  const saved = memory.get(MEMBERS_PRINT_STORAGE_KEY) ?? "";
  assert.match(saved, /"selected":\["status","name"\]/);
  assert.doesNotMatch(saved, /Šime|example-club|091/);
  const loaded = readMembersPrintPreference(storage);
  assert.deepEqual(selectedMembersPrintColumns(loaded), ["status", "name"]);
  assert.deepEqual(
    selectedMembersPrintColumns(defaultMembersPrintPreference()),
    ["name", "email", "phone", "status"]
  );
});

test("print stays club-scoped, filter-scoped, and free of OIB", () => {
  const actions = readFileSync("app/dashboard/members/_lib/actions.ts", "utf8");
  const exportStart = actions.indexOf("export async function listMembersForExport");
  const exportFn = actions.slice(
    exportStart,
    actions.indexOf("export async function exportMembersWorkbook")
  );
  const printPage = readFileSync("app/dashboard/members/print/page.tsx", "utf8");
  const directory = readFileSync(
    "app/dashboard/members/_components/MembersDirectoryActions.tsx",
    "utf8"
  );
  assert.match(exportFn, /resolveMembersListScope/);
  assert.match(exportFn, /\.eq\("club_id", scope\.clubId\)/);
  assert.match(exportFn, /EXPORT_PAGE_SIZE/);
  assert.doesNotMatch(exportFn, /parsed\.page/);
  assert.doesNotMatch(exportFn, /oib/);
  assert.match(exportFn, /external_code/);
  assert.match(exportFn, /date_of_birth/);
  assert.match(printPage, /requireClubManager/);
  assert.match(printPage, /listMembersForExport/);
  assert.match(printPage, /parseMembersPrintColumns/);
  assert.match(printPage, /POPIS ČLANOVA/);
  assert.match(directory, /MembersPrintDialog/);
  assert.match(directory, /search/);
  assert.match(directory, /query\.set\("columns"/);
  assert.doesNotMatch(directory, /oib/);
});
