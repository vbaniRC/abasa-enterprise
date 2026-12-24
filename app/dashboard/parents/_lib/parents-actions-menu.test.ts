import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("parents header moves Add Parent and Import into the Actions menu", () => {
  const page = readFileSync("app/dashboard/parents/page.tsx", "utf8");
  const actions = readFileSync(
    "app/dashboard/parents/_components/ParentsDirectoryActions.tsx",
    "utf8"
  );

  assert.match(page, /ParentsDirectoryActions/);
  assert.match(page, /heroOverflowVisible/);
  assert.doesNotMatch(page, /href="\/dashboard\/parents\/new"/);
  assert.doesNotMatch(page, /href="\/dashboard\/parents\/import"/);
  assert.doesNotMatch(page, />\s*Add Parent\s*</);
  assert.doesNotMatch(page, /Import Excel/);

  const add = actions.indexOf("+ Add Parent");
  const importExcel = actions.indexOf("Import Parents from Excel");
  const print = actions.indexOf("Print Parents to PDF");
  const excel = actions.indexOf("Export Parents to Excel");

  assert.ok(add >= 0);
  assert.ok(importExcel > add);
  assert.ok(print > importExcel);
  assert.ok(excel > print);
  assert.match(actions, />\s*Actions\s*</);
  assert.match(actions, /href="\/dashboard\/parents\/new"/);
  assert.match(actions, /href="\/dashboard\/parents\/import"/);
  assert.match(actions, /ParentsPrintDialog/);
  assert.match(actions, /exportParentsWorkbook/);
  assert.match(actions, /member/);
  assert.match(actions, /aria-haspopup="menu"/);
  assert.match(actions, /ArrowDown/);
  assert.match(actions, /Escape/);
  assert.match(actions, /w-\[min\(18rem,calc\(100vw-5rem\)\)\]/);
});

test("add and import destinations keep their existing permission gates", () => {
  const addPage = readFileSync("app/dashboard/parents/new/page.tsx", "utf8");
  const importPage = readFileSync("app/dashboard/parents/import/page.tsx", "utf8");
  const layout = readFileSync("app/dashboard/parents/layout.tsx", "utf8");
  assert.match(layout, /ManagerOnlyGate/);
  assert.match(addPage, /getParentManagementStatus/);
  assert.match(importPage, /ParentImportWizard/);
});

test("members actions menu remains unchanged", () => {
  const members = readFileSync(
    "app/dashboard/members/_components/MembersDirectoryActions.tsx",
    "utf8"
  );
  assert.match(members, /Print Members to PDF/);
  assert.match(members, /Export Members to Excel/);
});
