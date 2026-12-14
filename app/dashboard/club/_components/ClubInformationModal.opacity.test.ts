import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = readFileSync(
  join(__dirname, "ClubInformationModal.tsx"),
  "utf8"
);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("dialog shell uses opaque surface tokens, not glass panel bg", () => {
  assert.match(source, /bg-surface-overlay/);
  assert.doesNotMatch(source, /className="[^"]*bg-panel[^"]*"/);
  assert.doesNotMatch(source, /bg-panel-inset/);
  assert.doesNotMatch(source, /backdrop-panel|backdrop-filter/);
});

pass("backdrop dimming remains translucent", () => {
  assert.match(source, /bg-black\/60/);
});

pass("field surfaces use opaque raised background", () => {
  assert.match(source, /bg-surface-raised/);
});

console.log("Club Information modal opacity contract tests complete.");
