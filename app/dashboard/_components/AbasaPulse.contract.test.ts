import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(
  resolve("app/dashboard/_components/AbasaPulse.tsx"),
  "utf8"
);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("uses Black Edition opaque surfaces and soft shadow", () => {
  assert.match(source, /bg-\[#090B0D\]/);
  assert.match(source, /bg-\[#171B1D\]/);
  assert.match(source, /border-white\/10/);
  assert.match(source, /shadow-xl/);
  assert.doesNotMatch(source, /bg-surface-overlay/);
  assert.doesNotMatch(source, /bg-surface-raised/);
  assert.doesNotMatch(source, /border-border/);
});

pass("uses Black Edition text and accent tokens", () => {
  assert.match(source, /text-\[#F3F4F6\]/);
  assert.match(source, /text-\[#9CA3AF\]/);
  assert.match(source, /text-\[#6B7280\]/);
  assert.match(source, /bg-\[#4ADE80\]/);
  assert.match(source, /text-\[#090B0D\]/);
});

pass("does not use translucent glass or panel background tokens", () => {
  assert.doesNotMatch(source, /\bbg-panel\b/);
  assert.doesNotMatch(source, /bg-panel-inset/);
  assert.doesNotMatch(source, /backdrop-panel/);
  assert.doesNotMatch(source, /backdrop-filter/);
  assert.doesNotMatch(source, /bg-panel-soft/);
});

pass("greeting falls back to Hello! when firstName is missing", () => {
  assert.match(source, /Hello!/);
  assert.match(source, /Hello, \$\{firstName/);
  assert.doesNotMatch(source, /greeting.*email/i);
});

pass("exposes collapse and open aria-labels", () => {
  assert.match(source, /aria-label="Collapse ABASA Pulse"/);
  assert.match(source, /aria-label="Open ABASA Pulse"/);
});

pass("floats at z-30 below sidebar scrim and Club Information modal", () => {
  assert.match(source, /\bz-30\b/);
  assert.doesNotMatch(source, /\bz-40\b/);
  assert.doesNotMatch(source, /z-\[80\]/);
  assert.match(source, /aria-modal="true"/);
  assert.match(source, /role="dialog"/);
});

pass("Open Dashboard links to /dashboard", () => {
  assert.match(source, /from "next\/link"/);
  assert.match(source, /href="\/dashboard"/);
  assert.match(source, />\s*Open Dashboard\s*</);
});

pass("exports AbasaPulseProps and client directive", () => {
  assert.match(source, /"use client"/);
  assert.match(source, /export type AbasaPulseProps/);
  assert.match(source, /userId:\s*string/);
});

console.log("AbasaPulse contract tests complete.");
