import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const layout = readFileSync(resolve("app/dashboard/layout.tsx"), "utf8");
const host = readFileSync(
  resolve("app/dashboard/_components/AbasaPulseHost.tsx"),
  "utf8"
);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("dashboard layout mounts AbasaPulseHost only when pulse.available", () => {
  assert.match(layout, /getAbasaPulseData/);
  assert.match(layout, /AbasaPulseHost/);
  assert.match(layout, /pulse\.available/);
  assert.match(layout, /activeMembers=\{pulse\.activeMembers\}/);
  assert.match(layout, /todaysSessions=\{pulse\.todaysSessions\}/);
});

pass("host scopes sessionStorage preference by userId and never stores metrics", () => {
  assert.match(host, /readCollapsedPreference\(userId\)/);
  assert.match(host, /writeCollapsedPreference\(userId,\s*collapsed\)/);
  assert.doesNotMatch(host, /sessionStorage\.setItem\([^)]*activeMembers/);
  assert.doesNotMatch(host, /sessionStorage\.setItem\([^)]*todaysSessions/);
});

pass("host accepts null-safe metric props", () => {
  assert.match(host, /firstName:\s*string\s*\|\s*null/);
  assert.match(host, /activeMembers:\s*number\s*\|\s*null/);
  assert.match(host, /todaysSessions:\s*number\s*\|\s*null/);
});

console.log("AbasaPulse layout integration tests complete.");
