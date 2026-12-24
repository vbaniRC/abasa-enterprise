import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

import {
  SCREEN_SAVER_IDLE_MS,
  createScreenSaverController,
  isCriticalWorkflowActive,
} from "./screen-saver";

function createFakeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; callback: () => void }>();

  return {
    now: () => now,
    setTimeout(callback: () => void, delayMs: number) {
      const id = nextId++;
      timers.set(id, { at: now + delayMs, callback });
      return id;
    },
    clearTimeout(id: number) {
      timers.delete(id);
    },
    advance(ms: number) {
      now += ms;
      const due = Array.from(timers.entries())
        .filter(([, timer]) => timer.at <= now)
        .sort((left, right) => left[1].at - right[1].at);
      for (const [id, timer] of due) {
        timers.delete(id);
        timer.callback();
      }
    },
    pendingCount() {
      return timers.size;
    },
  };
}

test("screen saver idle timeout is three minutes", () => {
  assert.equal(SCREEN_SAVER_IDLE_MS, 180000);
});

test("screen saver activates after inactivity and hides on later activity", () => {
  const clock = createFakeClock();
  let visible = false;
  const controller = createScreenSaverController({
    clock,
    isHidden: () => false,
    isCriticalWorkflowActive: () => false,
    onShow: () => {
      visible = true;
    },
    onHide: () => {
      visible = false;
    },
  });

  clock.advance(SCREEN_SAVER_IDLE_MS - 1);
  assert.equal(visible, false);

  clock.advance(1);
  assert.equal(visible, true);

  controller.noteActivity();
  assert.equal(visible, false);

  clock.advance(SCREEN_SAVER_IDLE_MS);
  assert.equal(visible, true);
  controller.dispose();
});

test("activity resets the inactivity timer", () => {
  const clock = createFakeClock();
  let visible = false;
  const controller = createScreenSaverController({
    clock,
    isHidden: () => false,
    isCriticalWorkflowActive: () => false,
    onShow: () => {
      visible = true;
    },
    onHide: () => {
      visible = false;
    },
  });

  clock.advance(120000);
  controller.noteActivity();
  clock.advance(120000);
  assert.equal(visible, false);
  clock.advance(60000);
  assert.equal(visible, true);
  controller.dispose();
});

test("screen saver does not activate while the tab is hidden", () => {
  const clock = createFakeClock();
  let hidden = true;
  let visible = false;
  const controller = createScreenSaverController({
    clock,
    isHidden: () => hidden,
    isCriticalWorkflowActive: () => false,
    onShow: () => {
      visible = true;
    },
    onHide: () => {
      visible = false;
    },
  });

  clock.advance(SCREEN_SAVER_IDLE_MS);
  assert.equal(visible, false);

  hidden = false;
  controller.handleVisibilityChange();
  clock.advance(SCREEN_SAVER_IDLE_MS);
  assert.equal(visible, true);

  hidden = true;
  controller.handleVisibilityChange();
  assert.equal(visible, false);
  controller.dispose();
});

test("screen saver waits while a critical workflow is active", () => {
  const clock = createFakeClock();
  let critical = true;
  let visible = false;
  const controller = createScreenSaverController({
    clock,
    isHidden: () => false,
    isCriticalWorkflowActive: () => critical,
    onShow: () => {
      visible = true;
    },
    onHide: () => {
      visible = false;
    },
  });

  clock.advance(SCREEN_SAVER_IDLE_MS);
  assert.equal(visible, false);

  critical = false;
  clock.advance(4000);
  assert.equal(visible, true);
  controller.dispose();
});

test("critical workflow detection reads busy labels without changing import modules", () => {
  assert.equal(
    isCriticalWorkflowActive({
      querySelector: () => null,
      body: { innerText: "Export Members to Excel" },
    }),
    false
  );
  assert.equal(
    isCriticalWorkflowActive({
      querySelector: () => null,
      body: { innerText: "Exporting…" },
    }),
    true
  );
  assert.equal(
    isCriticalWorkflowActive({
      querySelector: () => null,
      body: { innerText: "Saving…" },
    }),
    true
  );
  assert.equal(
    isCriticalWorkflowActive({
      querySelector: () => ({}) as Element,
      body: { innerText: "" },
    }),
    true
  );
});

test("screen saver overlay stays isolated from auth, imports, and exports", () => {
  const layout = readFileSync(resolve("app/layout.tsx"), "utf8");
  const component = readFileSync(
    resolve("components/screen-saver/ScreenSaver.tsx"),
    "utf8"
  );
  const styles = readFileSync(
    resolve("components/screen-saver/screen-saver.module.css"),
    "utf8"
  );

  assert.match(layout, /<ScreenSaver \/>/);
  assert.match(component, />ABASA</);
  assert.doesNotMatch(component, /ENTERPRISE/);
  assert.match(component, /pointermove/);
  assert.match(component, /keydown/);
  assert.match(component, /touchstart/);
  assert.match(component, /visibilitychange/);
  assert.match(component, /removeEventListener/);
  assert.match(component, /restoreFocusRef\.current\.blur\(\)/);
  assert.match(component, /restore\.focus\(\)/);
  assert.match(component, /armShield\(\)/);
  assert.match(component, /event\.isTrusted/);
  assert.match(component, /pointercancel/);
  assert.match(component, /popstate/);
  assert.match(component, /beforeprint/);
  assert.match(component, /setAttribute\("inert", ""\)/);
  assert.match(component, /!sibling\.hasAttribute\("inert"\)/);
  assert.match(component, /dragActiveRef/);
  assert.match(component, /SHIELD_STUCK_MS/);
  assert.match(component, /if \(shieldIsHeld\(\)\)/);
  assert.match(component, /if \(dragActiveRef\.current\) return;/);
  assert.match(component, /escapeHeldRef/);
  assert.match(component, /key === "Escape"/);
  assert.match(component, /if \(escapeHeldRef\.current\) return;/);
  assert.match(component, /dragSessionRef/);
  assert.match(component, /dragSeenSinceFocusRef/);
  assert.match(component, /DRAG_ABANDON_GRACE_MS/);
  assert.match(component, /releaseAbandonedDrag/);
  assert.match(component, /dragleave/);
  assert.match(component, /event\.stopPropagation\(\)/);
  assert.doesNotMatch(component, /DRAG_RETURN_MS/);
  assert.doesNotMatch(component, /releaseShield\(true\)/);
  assert.doesNotMatch(component, /event\.type === "drop"\) releaseShield/);
  assert.doesNotMatch(component, /outsideWindow/);
  assert.doesNotMatch(component, /DRAG_IDLE_MS/);
  assert.match(component, /shownPointerRef\.current = \{ x: pointer\.clientX, y: pointer\.clientY \}/);
  assert.match(component, /passive: true/);
  assert.match(styles, /@media print/);
  assert.match(styles, /abasa-ocean-float 6s ease-in-out infinite/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(styles, /abasa-screensaver-in 700ms/);
  assert.match(styles, /translate3d\(0, 8px, 0\)/);
  assert.match(styles, /rotate\(-1\.6deg\)/);
  assert.doesNotMatch(component, /supabase|signOut|localStorage/);
});
