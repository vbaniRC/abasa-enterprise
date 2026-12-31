import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(
  resolve("app/dashboard/_components/AbasaPulse.tsx"),
  "utf8"
);
const styles = readFileSync(
  resolve("app/dashboard/_components/AbasaPulse.module.css"),
  "utf8"
);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("compact ticker is opaque, near-black, and about 160 by 42", () => {
  assert.match(styles, /background:\s*#080a0f/);
  assert.match(styles, /width:\s*min\(160px,\s*calc\(100vw - 32px\)\)/);
  assert.match(styles, /height:\s*42px/);
  assert.match(styles, /border-radius:\s*14px/);
  assert.doesNotMatch(styles, /backdrop-filter/);
  assert.doesNotMatch(styles, /rgb\(255 255 255 \/ 0\.0/);
});

pass("ticker sits in the bottom-right and respects safe areas", () => {
  assert.match(styles, /position:\s*fixed/);
  assert.match(styles, /safe-area-inset-right/);
  assert.match(styles, /safe-area-inset-bottom/);
  assert.match(styles, /z-index:\s*30/);
});

pass("scrolling pauses on hover and keyboard focus", () => {
  assert.match(styles, /pulse-marquee/);
  assert.match(styles, /mask-image:\s*linear-gradient/);
  assert.match(styles, /\.ticker:hover \.track/);
  assert.match(styles, /\.ticker:focus-visible \.track/);
  assert.match(styles, /\.ticker:focus-within \.track/);
  assert.match(styles, /animation-play-state:\s*paused/);
});

pass("reduced motion disables the marquee and shows static text", () => {
  assert.match(styles, /prefers-reduced-motion:\s*reduce/);
  assert.match(styles, /animation:\s*none\s*!important/);
  assert.match(styles, /text-overflow:\s*ellipsis/);
});

pass("short ticker text stays static and long panel text wraps", () => {
  assert.match(source, /setTickerOverflows/);
  assert.match(source, /scrollWidth - gap/);
  assert.match(source, /tickerOverflows \? styles\.track : styles\.trackStatic/);
  assert.match(source, /styles\.viewportScrolling/);
  assert.match(source, /break-words/);
  assert.match(styles, /\.trackStatic/);
  assert.match(styles, /\.viewportScrolling/);
  assert.match(styles, /\.copyGap/);
});

pass("idle state does not invent messages or animate", () => {
  assert.match(source, /ABASA Pulse/);
  assert.match(source, /tickerText \?/);
  assert.match(source, /pulseTickerText\(notifications\)/);
  assert.doesNotMatch(source, /Training schedule updates/);
  assert.doesNotMatch(source, /Membership payment/);
});

pass("expanded panel leaves room for bottom-left controls on small screens", () => {
  assert.match(source, /w-\[min\(20rem,calc\(100vw-7rem\)\)\]/);
  assert.match(source, /max-h-\[min\(32rem,calc\(100dvh-2rem\)\)\]/);
});

pass("expanded panel keeps metrics, notifications, and existing navigation", () => {
  assert.match(source, /Hello!/);
  assert.match(source, /Hello, \$\{firstName/);
  assert.match(source, /Today&apos;s Sessions/);
  assert.match(source, /Active Members/);
  assert.match(source, /No notifications found\./);
  assert.match(source, /href="\/dashboard\/notifications"/);
  assert.match(source, /href="\/dashboard"/);
  assert.match(source, />\s*Open Dashboard\s*</);
});

pass("exposes collapse and open aria-labels and expanded state", () => {
  assert.match(source, /aria-label="Collapse ABASA Pulse"/);
  assert.match(source, /aria-label="Open ABASA Pulse"/);
  assert.match(source, /aria-expanded="false"/);
  assert.match(source, /aria-expanded="true"/);
});

pass("floats at z-30 below sidebar scrim and Club Information modal", () => {
  assert.match(styles, /z-index:\s*30/);
  assert.doesNotMatch(source, /\bz-40\b/);
  assert.doesNotMatch(source, /z-\[80\]/);
  assert.match(source, /aria-modal="true"/);
  assert.match(source, /role="dialog"/);
});

pass("restores focus to the compact ticker after close", () => {
  assert.match(source, /openButtonRef\.current\?\.focus\(\)/);
  assert.match(source, /closeButtonRef\.current\?\.focus\(\)/);
  assert.match(source, /restoreFocusRef/);
  assert.match(source, /event\.key !== "Escape"/);
});

pass("expanded panel shows the looping Copilot signature without logos", () => {
  assert.match(source, /ABASA Pulse Dashboard/);
  assert.match(source, /Powered by Microsoft Copilot/);
  assert.match(source, /ABASA Pulse × Microsoft Copilot/);
  assert.match(source, /Human Vision\. AI Intelligence\. One Future\./);
  assert.match(source, /styles\.signature/);
  assert.match(source, /aria-hidden="true"/);
  assert.doesNotMatch(source, /microsoft\.com|copilot-logo|Microsoft logo/i);
  assert.match(styles, /pulse-signature-a/);
  assert.match(styles, /pulse-signature-b/);
  assert.match(styles, /text-shadow/);
  assert.match(styles, /data-ui-theme="stripe"/);
  assert.match(styles, /data-ui-theme="horizon"/);
  assert.match(styles, /overflow-wrap:\s*anywhere/);
});

pass("reduced motion shows both signature sequences as static text", () => {
  const reduced = styles.slice(styles.lastIndexOf("prefers-reduced-motion"));
  assert.match(reduced, /\.sequence \{[\s\S]*animation:\s*none/);
  assert.match(reduced, /\.sequence \{[\s\S]*opacity:\s*1/);
  assert.match(reduced, /\.signatureStage \{[\s\S]*flex-direction:\s*column/);
});

pass("exports AbasaPulseProps and client directive", () => {
  assert.match(source, /"use client"/);
  assert.match(source, /export type AbasaPulseProps/);
  assert.match(source, /userId:\s*string/);
  assert.match(source, /notifications:\s*AbasaPulseNotification\[\]/);
});

console.log("AbasaPulse contract tests complete.");
