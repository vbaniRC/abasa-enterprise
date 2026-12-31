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

pass("scrolling pauses on hover and keeps moving after keyboard focus", () => {
  assert.match(styles, /pulse-marquee/);
  assert.match(styles, /mask-image:\s*linear-gradient/);
  assert.match(styles, /\.ticker:hover \.track/);
  assert.doesNotMatch(styles, /\.ticker:focus-visible \.track/);
  assert.doesNotMatch(styles, /\.ticker:focus-within \.track/);
  assert.match(styles, /animation-play-state:\s*paused/);
});

pass("reduced motion disables the marquee and shows static text", () => {
  assert.match(styles, /prefers-reduced-motion:\s*reduce/);
  assert.match(styles, /animation:\s*none\s*!important/);
  assert.match(styles, /text-overflow:\s*ellipsis/);
  const reduced = styles.slice(styles.lastIndexOf("prefers-reduced-motion"));
  assert.match(reduced, /\.ticker \.viewport \{[\s\S]*display:\s*none/);
  assert.match(reduced, /\.ticker \.idle \{[\s\S]*display:\s*block/);
  assert.match(source, /className=\{styles\.idle\}[\s\S]*ABASA Pulse/);
});

pass("collapsed ticker scrolls the signature on one line", () => {
  assert.match(
    source,
    /ABASA Pulse Dashboard · Powered by Microsoft Copilot · Human Vision\. AI Intelligence\. One Future\./
  );
  assert.match(source, /styles\.viewportScrolling/);
  assert.match(source, /styles\.track/);
  assert.match(source, /animationDuration: signatureDuration/);
  assert.match(source, /PULSE_SIGNATURE_SEPARATOR/);
  assert.match(source, /aria-hidden="true"/);
  assert.match(styles, /\.copy \{[\s\S]*white-space:\s*nowrap/);
  assert.match(styles, /\.ticker \{[\s\S]*overflow:\s*hidden/);
  assert.match(styles, /\.viewportScrolling/);
  assert.match(source, /break-words/);
  assert.doesNotMatch(source, /pulseTickerText/);
  assert.doesNotMatch(source, /setTickerOverflows/);
});

pass("collapsed ticker does not invent notification messages", () => {
  assert.match(source, /ABASA Pulse/);
  assert.match(source, /notifications\.map/);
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

pass("expanded panel scrolls one Copilot signature line without logos", () => {
  assert.match(
    source,
    /ABASA Pulse Dashboard · Powered by Microsoft Copilot · Human Vision\. AI Intelligence\. One Future\./
  );
  assert.match(source, /styles\.signatureTrack/);
  assert.match(source, /styles\.signatureCopy/);
  assert.match(source, /aria-hidden="true"/);
  assert.doesNotMatch(source, /microsoft\.com|copilot-logo|Microsoft logo/i);
  assert.doesNotMatch(source, /Your Club at a Glance/);
  assert.doesNotMatch(source, /sequenceA|sequenceB|signatureStage/);
  assert.match(source, /PULSE_SIGNATURE_SEPARATOR/);
  assert.match(source, /styles\.signatureSeparator/);
  assert.match(styles, /\.signatureCopy \{[\s\S]*white-space:\s*nowrap/);
  assert.match(styles, /\.signatureCopy \{[\s\S]*line-height:\s*var\(--line-height-normal\)/);
  assert.match(styles, /\.signatureViewport \{[\s\S]*margin-top:\s*0\.125rem/);
  assert.match(styles, /\.signatureTrack \{[\s\S]*pulse-marquee/);
  assert.match(styles, /text-shadow/);
  assert.doesNotMatch(styles, /min-height:\s*5\.25rem/);
  assert.doesNotMatch(styles, /overflow-wrap:\s*anywhere/);
});

pass("reduced motion keeps the signature on one static line", () => {
  const reduced = styles.slice(styles.lastIndexOf("prefers-reduced-motion"));
  assert.match(reduced, /\.signatureTrack \{[\s\S]*animation:\s*none/);
  assert.match(reduced, /\.signatureCopy \{[\s\S]*text-overflow:\s*ellipsis/);
  assert.match(reduced, /\.signatureCopy \+ \.signatureCopy,[\s\S]*\.signatureSeparator \{[\s\S]*display:\s*none/);
  assert.doesNotMatch(reduced, /flex-direction:\s*column/);
});

pass("exports AbasaPulseProps and client directive", () => {
  assert.match(source, /"use client"/);
  assert.match(source, /export type AbasaPulseProps/);
  assert.match(source, /userId:\s*string/);
  assert.match(source, /notifications:\s*AbasaPulseNotification\[\]/);
});

console.log("AbasaPulse contract tests complete.");
