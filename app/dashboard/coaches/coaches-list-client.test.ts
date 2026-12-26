import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const listPage = readFileSync(resolve("app/dashboard/coaches/page.tsx"), "utf8");
const detailPage = readFileSync(
  resolve("app/dashboard/coaches/[id]/page.tsx"),
  "utf8"
);
const schedulePage = readFileSync(
  resolve("app/dashboard/coaches/[id]/schedule/page.tsx"),
  "utf8"
);
const gate = readFileSync(resolve("app/dashboard/coaches/layout.tsx"), "utf8");
const actions = readFileSync(
  resolve("app/dashboard/coaches/_lib/coach-management-actions.ts"),
  "utf8"
);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("coach directory and editor do not use a browser client", () => {
  for (const source of [listPage, detailPage]) {
    assert.doesNotMatch(source, /from \"@\/utils\/supabase\/client\"/);
    assert.doesNotMatch(source, /from \"@\/lib\/supabaseClient\"/);
    assert.doesNotMatch(source, /SERVICE_ROLE|service_role/);
  }
});

pass("schedule page keeps its existing browser read", () => {
  assert.match(schedulePage, /from \"@\/utils\/supabase\/client\"/);
  assert.doesNotMatch(schedulePage, /from \"@\/lib\/supabaseClient\"/);
});

pass("directory select omits payroll columns", () => {
  assert.match(
    actions,
    /id, club_id, first_name, last_name, email, phone, active, profile_id/
  );
  assert.doesNotMatch(actions, /\boib\b/);
  assert.doesNotMatch(actions, /\biban\b/);
  assert.doesNotMatch(actions, /cijena_po_satu/);
  assert.doesNotMatch(listPage, /\boib\b/);
  assert.doesNotMatch(listPage, /\biban\b/);
  assert.match(listPage, /Programs/);
  assert.match(listPage, /Groups/);
  assert.match(listPage, /Reset filters|CoachesDirectoryFilters/);
});

pass("query errors are not shown as an empty directory", () => {
  assert.match(actions, /Could not load coaches/);
  assert.match(listPage, /isFailure\(directory\)/);
  assert.match(listPage, /No coaches in this club/);
});

pass("manager route gate remains on coaches segment", () => {
  assert.match(gate, /ManagerOnlyGate/);
});

console.log("Coach list client tests complete.");
