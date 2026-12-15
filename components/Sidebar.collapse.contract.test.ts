import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(resolve("components/Sidebar.tsx"), "utf8");

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("exposes Collapse and Expand sidebar aria-labels", () => {
  assert.match(source, /"Collapse sidebar"/);
  assert.match(source, /"Expand sidebar"/);
  assert.match(
    source,
    /aria-label=\{isExpanded \? "Collapse sidebar" : "Expand sidebar"\}/
  );
  assert.match(source, /aria-label="Expand sidebar"/);
});

pass("primary desktop toggle is a button on the aside right edge", () => {
  assert.match(source, /absolute right-0 top-1\/2/);
  assert.match(source, /translate-x-1\/2/);
  assert.match(source, /type="button"/);
  assert.match(source, /rounded-md/);
  assert.match(source, /border-border\/70/);
  assert.match(source, /bg-background/);
  assert.match(source, /focus-visible:ring-2/);
});

pass("primary desktop toggle is not fixed left-0", () => {
  const rightToggle = source.match(
    /Right-edge collapse control[\s\S]*?<button[\s\S]*?<\/button>/
  );
  assert.ok(rightToggle, "expected aside-attached collapse control");
  assert.doesNotMatch(rightToggle[0], /fixed left-0/);
  assert.match(rightToggle[0], /absolute right-0/);
});

pass("mobile open control is CSS-gated for first paint", () => {
  // Must not wait on isMobileViewport / isSidebarHidden before showing opener.
  assert.match(source, /!isMobileOpen \? \(/);
  assert.match(source, /fixed left-0 top-1\/2 z-\[60\]/);
  assert.match(source, /lg:hidden/);
  assert.doesNotMatch(
    source,
    /isSidebarHidden \? \([\s\S]*fixed left-0/
  );
  assert.match(
    source,
    /before the viewport matchMedia effect runs/
  );
});

pass("collapse controls stay below Club Information modal stacking", () => {
  assert.match(source, /fixed left-0 top-1\/2 z-\[60\]/);
  assert.match(source, /absolute right-0 top-1\/2 z-10/);
  assert.doesNotMatch(
    source,
    /(?:fixed left-0|absolute right-0)[^\n]*z-\[(?:8|9)[0-9]\]/
  );
});

console.log("Sidebar.collapse contract tests complete.");
