import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("members header moves Add member and Import Excel into the Actions menu", () => {
  const page = readFileSync("app/dashboard/members/page.tsx", "utf8");
  const actions = readFileSync(
    "app/dashboard/members/_components/MembersDirectoryActions.tsx",
    "utf8"
  );

  assert.match(page, /MembersDirectoryActions/);
  assert.doesNotMatch(page, /href="\/dashboard\/members\/add"/);
  assert.doesNotMatch(page, /href="\/dashboard\/members\/import"/);
  assert.doesNotMatch(page, /Add Member/);
  assert.doesNotMatch(page, /Import Excel/);

  const add = actions.indexOf("+ Add member");
  const importExcel = actions.indexOf("Import Excel");
  const print = actions.indexOf("Print Members to PDF");
  const excel = actions.indexOf("Export Members to Excel");

  assert.ok(add >= 0);
  assert.ok(importExcel > add);
  assert.ok(print > importExcel);
  assert.ok(excel > print);
  assert.match(actions, /href="\/dashboard\/members\/add"/);
  assert.match(actions, /href="\/dashboard\/members\/import"/);
  assert.match(actions, /printHref\(filters\)/);
  assert.match(actions, /exportMembersWorkbook/);
  assert.match(actions, /createPortal/);
  assert.match(actions, /document\.body/);
});

test("add and import destinations keep their existing permission gates", () => {
  const addPage = readFileSync("app/dashboard/members/add/page.tsx", "utf8");
  const importPage = readFileSync("app/dashboard/members/import/page.tsx", "utf8");
  const membersActions = readFileSync("app/dashboard/members/_lib/actions.ts", "utf8");

  assert.match(addPage, /requireMembersUser/);
  assert.match(importPage, /requireClubManager/);
  assert.match(membersActions, /requireClubManager/);
});
