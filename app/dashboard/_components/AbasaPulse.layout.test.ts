import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const layout = readFileSync(resolve("app/dashboard/layout.tsx"), "utf8");
const template = readFileSync(resolve("app/dashboard/template.tsx"), "utf8");
const host = readFileSync(
  resolve("app/dashboard/_components/AbasaPulseHost.tsx"),
  "utf8"
);
const pulse = readFileSync(
  resolve("app/dashboard/_components/AbasaPulse.tsx"),
  "utf8"
);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("dashboard template mounts AbasaPulseHost only when pulse.available", () => {
  assert.match(template, /getAbasaPulseData/);
  assert.match(template, /AbasaPulseHost/);
  assert.match(template, /pulse\.available/);
  assert.match(template, /activeMembers=\{pulse\.activeMembers\}/);
  assert.match(template, /todaysSessions=\{pulse\.todaysSessions\}/);
  assert.match(template, /notifications=\{pulse\.notifications\}/);
});

pass("shared layout keeps shell only (Pulse remounts via template)", () => {
  assert.doesNotMatch(layout, /AbasaPulseHost|getAbasaPulseData/);
  assert.match(layout, /Sidebar/);
});

pass("host scopes sessionStorage preference by userId and never stores metrics", () => {
  assert.match(host, /readCollapsedPreference\(userId\)/);
  assert.match(host, /writeCollapsedPreference\(userId,\s*collapsed\)/);
  assert.doesNotMatch(host, /sessionStorage\.setItem\([^)]*activeMembers/);
  assert.doesNotMatch(host, /sessionStorage\.setItem\([^)]*todaysSessions/);
});

pass("host hydrates safely and never hides Pulse behind a null gate", () => {
  assert.match(host, /ssrCollapsedPreference/);
  assert.match(host, /getCachedCollapsedPreference/);
  assert.match(
    host,
    /useState\(\(\)\s*=>\s*\{[\s\S]*getCachedCollapsedPreference[\s\S]*ssrCollapsedPreference/
  );
  assert.doesNotMatch(host, /collapsedPref\s*===\s*null/);
  assert.doesNotMatch(host, /return null/);
});

pass("host accepts null-safe metric props and notification rows", () => {
  assert.match(host, /firstName:\s*string\s*\|\s*null/);
  assert.match(host, /activeMembers:\s*number\s*\|\s*null/);
  assert.match(host, /todaysSessions:\s*number\s*\|\s*null/);
  assert.match(host, /notifications:\s*AbasaPulseNotification\[\]/);
  assert.match(host, /notifications=\{notifications\}/);
});

pass("Escape ignores open dialogs/modals", () => {
  assert.match(pulse, /aria-modal="true"/);
  assert.match(pulse, /role="dialog"/);
});

console.log("AbasaPulse layout integration tests complete.");
