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
  const list = readFileSync(
    resolve("app/dashboard/coaches/_components/CoachesDirectoryList.tsx"),
    "utf8"
  );
  assert.match(list, /Programs/);
  assert.match(list, /groupsLabel/);
  assert.match(listPage, /Reset filters|CoachesDirectoryFilters/);
  assert.match(listPage, /No matching coaches|staff\.noMatch/);
});

pass("query errors are not shown as an empty directory", () => {
  assert.match(actions, /Could not load coaches/);
  assert.match(listPage, /isFailure\(directory\)/);
  assert.match(listPage, /No coaches in this club|staff\.emptyDirectory/);
});

pass("directory reads page past the PostgREST row cap", () => {
  assert.match(actions, /async function loadPagedRows/);
  assert.match(actions, /\.range\(from, to\)/);
  for (const table of [
    'from("programs")',
    'from("groups")',
    'from("coaches")',
    'from("schedule")',
    'from("training_session_coaches")',
    'from("training_sessions")',
  ]) {
    assert.match(actions, new RegExp(table.replace(/[()]/g, "\\$&")));
  }
  assert.equal((actions.match(/loadPagedRows/g) ?? []).length >= 7, true);
});

pass("session assignments join club sessions without a giant id filter", () => {
  assert.doesNotMatch(actions, /\.in\("id", sessionIds\)/);
  assert.match(actions, /from\("training_sessions"\)/);
  assert.match(actions, /\.eq\("status", "scheduled"\)/);
  assert.match(actions, /\.gte\("session_date", today\)/);
  assert.match(actions, /todaysTrainingDateIso/);
});

pass("only active schedules and current sessions count as assignments", () => {
  assert.match(actions, /\.eq\("active", true\)/);
  assert.match(actions, /row\.active/);
  assert.match(actions, /session\.status === "scheduled"/);
  assert.match(actions, /session\.session_date >= today/);
});

pass("manager route gate remains on coaches segment", () => {
  assert.match(gate, /ManagerOnlyGate/);
});

console.log("Coach list client tests complete.");
