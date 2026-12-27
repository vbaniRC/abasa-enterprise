/**
 * ABASA Pulse ticker text helpers.
 * Run: npx --yes tsx app/dashboard/_lib/abasa-pulse-ticker.test.ts
 */

import assert from "node:assert/strict";

import {
  pulseNotificationLine,
  pulseTickerDurationSeconds,
  pulseTickerText,
} from "@/app/dashboard/_lib/abasa-pulse-ticker";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("empty notifications produce no ticker text", () => {
  assert.equal(pulseTickerText([]), null);
  assert.equal(pulseTickerText([{ title: "  ", message: "" }]), null);
});

pass("ticker uses existing title and message without inventing copy", () => {
  assert.equal(
    pulseNotificationLine({
      title: "Training update",
      message: "Session moved to 18:00",
    }),
    "Training update: Session moved to 18:00"
  );
  assert.equal(
    pulseTickerText([
      { title: "Training update", message: "Session moved to 18:00" },
      { title: "Club announcement", message: "Hall closed Friday" },
    ]),
    "Training update: Session moved to 18:00   ·   Club announcement: Hall closed Friday"
  );
});

pass("long notification text stays intact for the ticker", () => {
  const message =
    "Please arrive fifteen minutes early and bring indoor shoes for the evening session.";
  const text = pulseTickerText([{ title: "Schedule", message }]);
  assert.equal(text, `Schedule: ${message}`);
  assert.ok(pulseTickerDurationSeconds(text ?? "") >= 16);
  assert.ok(pulseTickerDurationSeconds(text ?? "") <= 56);
});

console.log("Abasa Pulse ticker helper tests complete.");
