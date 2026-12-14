import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { QUICK_ACTIONS } from "@/app/dashboard/_components/QuickActions";

const source = readFileSync(
  resolve("app/dashboard/_components/QuickActions.tsx"),
  "utf8"
);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const expectedRoutes = [
  "/dashboard/members/add",
  "/dashboard/groups",
  "/dashboard/schedules",
  "/dashboard/settings",
] as const;

pass("exports four quick actions with expected routes", () => {
  assert.equal(QUICK_ACTIONS.length, 4);
  assert.deepEqual(
    QUICK_ACTIONS.map((action) => action.href),
    [...expectedRoutes]
  );
});

pass("source wires full-card Link targets for each route", () => {
  for (const href of expectedRoutes) {
    assert.match(source, new RegExp(`href:\\s*"${href}"`));
  }
  assert.match(source, /from "next\/link"/);
  assert.match(source, /@heroicons\/react\/24\/outline/);
});

pass("uses dashboard card styling tokens", () => {
  assert.match(source, /dashboard-card/);
  assert.match(source, /rounded-3xl/);
  assert.match(source, /border-panel/);
  assert.match(source, /bg-panel/);
  assert.match(source, /shadow-panel/);
  assert.match(source, /hover:border-accent\/40/);
});

console.log("Quick Actions 2.0 contract tests complete.");
