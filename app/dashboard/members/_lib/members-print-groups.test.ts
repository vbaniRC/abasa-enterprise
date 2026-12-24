import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildMembersPrintHtml } from "./members-export";
import { membersExportMessages } from "./members-export-i18n";
import {
  buildMembersPrintGroupSections,
  membersPrintGroupHeading,
  readMembersPrintByGroups,
  selectedMembersPrintGroups,
} from "./members-print-groups";
import type { MembersPrintRow } from "./members-print-columns";

const GROUP_A = "11111111-1111-4111-8111-111111111111";
const GROUP_B = "22222222-2222-4222-8222-222222222222";
const GROUP_C = "33333333-3333-4333-8333-333333333333";

function row(name: string): MembersPrintRow {
  return {
    name,
    email: `${name.toLowerCase()}@example.com`,
    phone: "091",
    status: "Active",
    joined: "2024-03-09T10:00:00.000Z",
    code: "0014",
    birthdate: "2012-06-01",
    gender: "Female",
    address: "Šibenik",
  };
}

const ungroupedInput = {
  clubName: "GK Šibenik",
  programName: "Škola gimnastike",
  groupName: "2 groups selected",
  exportedOn: "2026-12-24",
  rows: [row("Ana Kovač"), row("Šime Đurić")],
  columns: ["name", "email", "status"] as const,
};

test("Print by Groups stays off unless the print URL asks for it", () => {
  assert.equal(readMembersPrintByGroups(undefined), false);
  assert.equal(readMembersPrintByGroups("0"), false);
  assert.equal(readMembersPrintByGroups("1"), true);
  assert.equal(membersExportMessages().printByGroups, "Print by Groups");
  assert.equal(
    membersExportMessages().selectAtLeastOneGroup,
    "Select at least one group to print by groups."
  );
});

test("unchecked print keeps one table and the existing ABASA header", () => {
  const html = buildMembersPrintHtml(ungroupedInput);
  assert.equal(html.includes("GROUP:"), false);
  assert.equal(html.includes("members-print-group"), false);
  assert.match(html, /<p class="members-print-brand">ABASA<\/p>/);
  assert.match(html, /content: "ABASA"/);
  assert.doesNotMatch(html, /ABASA Pulse/);
  assert.doesNotMatch(html, /ABASA Enterprise/);
  assert.match(html, /<dt>Group<\/dt><dd>2 groups selected<\/dd>/);
  assert.match(html, /<dt>Total Members<\/dt><dd>2<\/dd>/);
  assert.equal((html.match(/<table>/g) ?? []).length, 1);
  assert.match(html, /Ana Kovač/);
  assert.match(html, /Šime Đurić/);
});

test("selected groups keep the club directory order", () => {
  const selected = selectedMembersPrintGroups(
    [
      { id: GROUP_B, name: "Advanced" },
      { id: GROUP_A, name: "Beginners" },
      { id: GROUP_C, name: "Team" },
    ],
    [GROUP_A, GROUP_B]
  );
  assert.deepEqual(
    selected.map((group) => group.name),
    ["Advanced", "Beginners"]
  );
});

test("one selected group prints a titled table", () => {
  const sections = buildMembersPrintGroupSections({
    groups: [{ id: GROUP_A, name: "Beginners" }],
    members: [
      { id: 1, row: row("Ana Kovač") },
      { id: 2, row: row("Šime Đurić") },
    ],
    memberships: [
      { memberId: 1, groupId: GROUP_A },
      { memberId: 2, groupId: GROUP_B },
    ],
  });
  assert.equal(sections.length, 1);
  assert.equal(sections[0]?.name, "Beginners");
  assert.deepEqual(
    sections[0]?.rows.map((item) => item.name),
    ["Ana Kovač"]
  );

  const html = buildMembersPrintHtml({
    ...ungroupedInput,
    groupName: "Beginners",
    rows: [row("Ana Kovač")],
    groupSections: sections,
  });
  assert.match(html, /GROUP: Beginners/);
  assert.equal((html.match(/<table>/g) ?? []).length, 1);
  assert.match(html, /Ana Kovač/);
  assert.doesNotMatch(html, /Šime Đurić/);
  assert.doesNotMatch(html, /ABASA Pulse/);
});

test("several selected groups print separate tables in one document", () => {
  const sections = buildMembersPrintGroupSections({
    groups: [
      { id: GROUP_A, name: "Beginners" },
      { id: GROUP_B, name: "Advanced" },
    ],
    members: [
      { id: 1, row: row("Ana Kovač") },
      { id: 2, row: row("Šime Đurić") },
    ],
    memberships: [
      { memberId: 1, groupId: GROUP_A },
      { memberId: 2, groupId: GROUP_B },
    ],
  });
  const html = buildMembersPrintHtml({
    ...ungroupedInput,
    groupSections: sections,
  });
  assert.match(html, /GROUP: Beginners/);
  assert.match(html, /GROUP: Advanced/);
  assert.equal((html.match(/<table>/g) ?? []).length, 2);
  assert.ok(html.indexOf("GROUP: Beginners") < html.indexOf("GROUP: Advanced"));
});

test("a member in two selected groups appears in both sections", () => {
  const sections = buildMembersPrintGroupSections({
    groups: [
      { id: GROUP_A, name: "Beginners" },
      { id: GROUP_B, name: "Advanced" },
    ],
    members: [{ id: 7, row: row("Ana Kovač") }],
    memberships: [
      { memberId: 7, groupId: GROUP_A },
      { memberId: 7, groupId: GROUP_B },
      { memberId: 7, groupId: GROUP_A },
    ],
  });
  assert.equal(sections.length, 2);
  assert.deepEqual(
    sections.map((section) => section.rows.map((item) => item.name)),
    [["Ana Kovač"], ["Ana Kovač"]]
  );
});

test("group tables reuse the selected columns and omit empty groups", () => {
  const sections = buildMembersPrintGroupSections({
    groups: [
      { id: GROUP_A, name: "Početnici" },
      { id: GROUP_C, name: "Empty" },
      { id: GROUP_B, name: "Napredni" },
    ],
    members: [
      { id: 1, row: row("Ana Kovač") },
      { id: 2, row: row("Šime Đurić") },
    ],
    memberships: [
      { memberId: 1, groupId: GROUP_A },
      { memberId: 2, groupId: GROUP_B },
    ],
  });
  assert.deepEqual(
    sections.map((section) => section.name),
    ["Početnici", "Napredni"]
  );

  const html = buildMembersPrintHtml({
    ...ungroupedInput,
    columns: ["status", "name"],
    groupSections: sections,
  });
  assert.equal(
    (html.match(/<th>Membership Status<\/th><th>Full Name<\/th>/g) ?? []).length,
    2
  );
  assert.doesNotMatch(html, /<th>Email<\/th>/);
  assert.doesNotMatch(html, /GROUP: Empty/);
  assert.match(html, /GROUP: Početnici/);
  assert.match(html, /overflow-wrap: anywhere/);
});

test("all empty selected groups keep the existing empty report", () => {
  const sections = buildMembersPrintGroupSections({
    groups: [{ id: GROUP_A, name: "Beginners" }],
    members: [],
    memberships: [{ memberId: 1, groupId: GROUP_A }],
  });
  assert.deepEqual(sections, []);
  const html = buildMembersPrintHtml({
    clubName: "GK Šibenik",
    exportedOn: "2026-12-24",
    rows: [],
    groupSections: sections,
  });
  assert.match(html, /No members match the current filters/);
  assert.equal((html.match(/<table>/g) ?? []).length, 1);
  assert.doesNotMatch(html, /GROUP:/);
});

test("group headings stay with the table header and first row", () => {
  const rows = Array.from({ length: 40 }, (_, index) =>
    row(`Member ${index + 1}`)
  );
  const html = buildMembersPrintHtml({
    ...ungroupedInput,
    rows,
    groupSections: [
      { id: GROUP_A, name: "Škola početnika — dugačka grupa", rows },
      { id: GROUP_B, name: "Advanced", rows: rows.slice(0, 3) },
    ],
  });
  assert.match(html, /break-after: avoid/);
  assert.match(html, /page-break-after: avoid/);
  assert.match(html, /thead \{ display: table-header-group; \}/);
  assert.match(html, /tr \{ break-inside: avoid; page-break-inside: avoid; \}/);
  assert.match(html, /GROUP: Škola početnika — dugačka grupa/);
  assert.match(html, /Member 40/);
});

test("the PDF dialog owns Print by Groups and the print page hides ABASA Pulse", () => {
  const dialog = readFileSync(
    "app/dashboard/members/_components/MembersPrintDialog.tsx",
    "utf8"
  );
  const actions = readFileSync(
    "app/dashboard/members/_components/MembersDirectoryActions.tsx",
    "utf8"
  );
  const printPage = readFileSync("app/dashboard/members/print/page.tsx", "utf8");
  const exportActions = readFileSync("app/dashboard/members/_lib/actions.ts", "utf8");
  const excel = readFileSync("app/dashboard/members/_lib/members-export.ts", "utf8");

  assert.match(dialog, /useState\(false\)/);
  assert.match(dialog, /messages\.printByGroups/);
  assert.match(dialog, /kind === "pdf"/);
  assert.match(dialog, /messages\.selectAtLeastOneGroup/);
  assert.match(dialog, /setPrintByGroups/);
  assert.match(dialog, /writeMembersPrintPreference\(storage, preference\)/);
  assert.match(dialog, /const \[printByGroups, setPrintByGroups\] = useState\(false\)/);
  assert.match(actions, /byGroups|MEMBERS_PRINT_BY_GROUPS_PARAM/);
  assert.match(actions, /hasSelectedGroup/);
  assert.match(printPage, /readMembersPrintByGroups/);
  assert.match(printPage, /listMembersForGroupedPrint/);
  assert.match(printPage, /messages\.selectAtLeastOneGroup/);
  assert.match(printPage, /aria-label="ABASA Pulse"/);
  assert.match(printPage, /Open ABASA Pulse/);
  assert.match(exportActions, /listMembersForGroupedPrint/);
  assert.match(exportActions, /requireMembersManagerContext|resolveMembersListScope/);
  assert.doesNotMatch(excel, /printByGroups/);
  assert.equal(membersPrintGroupHeading("Beginners"), "GROUP: Beginners");
});
