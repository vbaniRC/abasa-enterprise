"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import {
  SCREEN_SAVER_ACTIVITY_THROTTLE_MS,
  createScreenSaverController,
  isCriticalWorkflowActive,
} from "./screen-saver";
import styles from "./screen-saver.module.css";

const ACTIVITY_EVENTS = [
  "pointermove",
  "pointerdown",
  "keydown",
  "wheel",
  "scroll",
  "touchstart",
  "dragenter",
  "drop",
] as const;

const BLOCK_EVENTS = [
  "pointerdown",
  "pointerup",
  "pointercancel",
  "click",
  "keydown",
  "keyup",
  "wheel",
  "touchstart",
  "touchend",
  "touchcancel",
  "drop",
  "dragend",
] as const;

const SHIELD_MS = 450;
const SHIELD_MAX_MS = 2000;
const SHIELD_STUCK_MS = 30000;
const DRAG_ABANDON_GRACE_MS = 400;

function subscribeToNothing() {
  return () => {};
}

export default function ScreenSaver() {
  const mounted = useSyncExternalStore(subscribeToNothing, () => true, () => false);
  const [visible, setVisible] = useState(false);
  const [shieldActive, setShieldActive] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const visibleRef = useRef(false);
  const shieldRef = useRef(false);
  const printingRef = useRef(false);
  const lastMoveAtRef = useRef(0);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const shownPointerRef = useRef<{ x: number; y: number } | null>(null);
  const shieldTimerRef = useRef<number | null>(null);
  const shieldMaxTimerRef = useRef<number | null>(null);
  const shieldStuckTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef(false);
  const dragActiveRef = useRef(false);
  const dragSessionRef = useRef(false);
  const dragSeenSinceFocusRef = useRef(false);
  const dragLeftAtRef = useRef(0);
  const escapeHeldRef = useRef(false);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const syncBlockersRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!mounted) return;

    function clearShieldTimer() {
      if (shieldTimerRef.current === null) return;
      window.clearTimeout(shieldTimerRef.current);
      shieldTimerRef.current = null;
    }

    function clearShieldMaxTimer() {
      if (shieldMaxTimerRef.current === null) return;
      window.clearTimeout(shieldMaxTimerRef.current);
      shieldMaxTimerRef.current = null;
    }

    function clearShieldStuckTimer() {
      if (shieldStuckTimerRef.current === null) return;
      window.clearTimeout(shieldStuckTimerRef.current);
      shieldStuckTimerRef.current = null;
    }

    function shieldIsHeld() {
      return pointerDownRef.current || dragActiveRef.current || escapeHeldRef.current;
    }

    function releaseShield(keepDragSession = false) {
      clearShieldTimer();
      clearShieldMaxTimer();
      clearShieldStuckTimer();
      pointerDownRef.current = false;
      dragActiveRef.current = false;
      if (!keepDragSession) dragSessionRef.current = false;
      escapeHeldRef.current = false;
      if (shieldRef.current) {
        shieldRef.current = false;
        setShieldActive(false);
      }
      syncBlockersRef.current();
    }

    function scheduleShieldMaxTimer() {
      clearShieldMaxTimer();
      shieldMaxTimerRef.current = window.setTimeout(() => {
        shieldMaxTimerRef.current = null;
        if (shieldIsHeld()) {
          scheduleShieldMaxTimer();
          return;
        }
        releaseShield();
      }, SHIELD_MAX_MS);
    }

    function armShield() {
      shieldRef.current = true;
      setShieldActive(true);
      clearShieldTimer();
      shieldTimerRef.current = window.setTimeout(() => {
        shieldTimerRef.current = null;
        if (!shieldIsHeld()) releaseShield();
      }, SHIELD_MS);
      scheduleShieldMaxTimer();
      if (dragActiveRef.current) clearShieldStuckTimer();
      if (shieldStuckTimerRef.current === null) {
        shieldStuckTimerRef.current = window.setTimeout(() => {
          shieldStuckTimerRef.current = null;
          if (dragActiveRef.current) return;
          releaseShield();
        }, SHIELD_STUCK_MS);
      }
      syncBlockersRef.current();
    }

    const controller = createScreenSaverController({
      clock: {
        now: () => Date.now(),
        setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
        clearTimeout: (id) => window.clearTimeout(id),
      },
      isHidden: () => document.hidden || printingRef.current,
      isCriticalWorkflowActive: () => isCriticalWorkflowActive(document),
      onShow: () => {
        const active = document.activeElement;
        restoreFocusRef.current =
          active instanceof HTMLElement && active !== document.body ? active : null;
        if (restoreFocusRef.current) restoreFocusRef.current.blur();
        shownPointerRef.current = lastPointerRef.current;
        visibleRef.current = true;
        setVisible(true);
        syncBlockersRef.current();
      },
      onHide: () => {
        visibleRef.current = false;
        setVisible(false);
      },
    });

    function rememberPointer(event: Event) {
      if (!("clientX" in event) || !("clientY" in event)) return;
      const pointer = event as PointerEvent;
      lastPointerRef.current = { x: pointer.clientX, y: pointer.clientY };
    }

    function isStationaryPointerMove(event: Event) {
      if (event.type !== "pointermove" || !visibleRef.current) return false;
      if (!("clientX" in event) || !("clientY" in event)) return false;
      const pointer = event as PointerEvent;
      const origin = shownPointerRef.current;
      if (!origin) {
        shownPointerRef.current = { x: pointer.clientX, y: pointer.clientY };
        return true;
      }
      return origin.x === pointer.clientX && origin.y === pointer.clientY;
    }

    function dismissVisibleOverlay(event: Event) {
      if (!visibleRef.current || !event.isTrusted || isStationaryPointerMove(event)) {
        return;
      }

      if (event.type === "pointerdown" || event.type === "touchstart") {
        pointerDownRef.current = true;
      }

      if (event.type === "dragenter" || event.type === "dragover") {
        markDragReturned();
      }

      armShield();
      controller.noteActivity();
    }

    function markDragReturned() {
      dragSeenSinceFocusRef.current = true;
      dragActiveRef.current = true;
      dragSessionRef.current = true;
    }

    function markDragLeftWindow() {
      if (!dragSessionRef.current) return;
      dragSeenSinceFocusRef.current = false;
      dragLeftAtRef.current = Date.now();
    }

    function releaseAbandonedDrag(event: Event) {
      if (!dragSessionRef.current || !event.isTrusted || event.type !== "pointermove") {
        return false;
      }
      if (!document.hasFocus() || dragSeenSinceFocusRef.current) return false;
      if (Date.now() - dragLeftAtRef.current < DRAG_ABANDON_GRACE_MS) return false;
      releaseShield();
      return true;
    }

    function onActivity(event: Event) {
      rememberPointer(event);

      if (dragSessionRef.current && event.isTrusted && event.type === "dragenter") {
        markDragReturned();
        if (visibleRef.current) dismissVisibleOverlay(event);
        else armShield();
        return;
      }

      if (releaseAbandonedDrag(event)) return;

      if (visibleRef.current || shieldRef.current) {
        dismissVisibleOverlay(event);
        return;
      }

      if (event.type === "pointermove") {
        const now = Date.now();
        if (now - lastMoveAtRef.current < SCREEN_SAVER_ACTIVITY_THROTTLE_MS) {
          return;
        }
        lastMoveAtRef.current = now;
      }

      controller.noteActivity();
    }

    function onBlockEvent(event: Event) {
      if (!visibleRef.current && !shieldRef.current && !dragSessionRef.current) return;
      if (!event.isTrusted) return;

      event.preventDefault();
      event.stopPropagation();

      if (isStationaryPointerMove(event)) return;
      if (visibleRef.current) dismissVisibleOverlay(event);

      if (event.type === "pointerdown" || event.type === "touchstart") {
        pointerDownRef.current = true;
        clearShieldTimer();
      }

      if (
        event.type === "pointerup" ||
        event.type === "pointercancel" ||
        event.type === "touchend" ||
        event.type === "touchcancel"
      ) {
        pointerDownRef.current = false;
        if (dragActiveRef.current) return;
        clearShieldTimer();
        shieldTimerRef.current = window.setTimeout(() => {
          shieldTimerRef.current = null;
          if (!shieldIsHeld()) releaseShield();
        }, SHIELD_MS);
        return;
      }

      if (event.type === "keyup" && pointerDownRef.current) return;

      if (event.type === "drop" || event.type === "dragend") {
        dragActiveRef.current = false;
        dragSessionRef.current = false;
        if (escapeHeldRef.current) return;
        releaseShield();
        return;
      }

      if (
        event.type === "keydown" &&
        dragActiveRef.current &&
        "key" in event &&
        (event as KeyboardEvent).key === "Escape"
      ) {
        dragActiveRef.current = false;
        dragSessionRef.current = false;
        escapeHeldRef.current = true;
        return;
      }

      if (
        event.type === "keyup" &&
        escapeHeldRef.current &&
        "key" in event &&
        (event as KeyboardEvent).key === "Escape"
      ) {
        escapeHeldRef.current = false;
        releaseShield();
        return;
      }

      if (event.type === "click" && (dragActiveRef.current || dragSessionRef.current)) {
        dragActiveRef.current = false;
        dragSessionRef.current = false;
        releaseShield();
        return;
      }

      if ((event.type === "click" || event.type === "keyup") && !dragActiveRef.current) {
        releaseShield();
      }
    }

    function onDragOver(event: Event) {
      if (!visibleRef.current && !shieldRef.current && !dragSessionRef.current) return;
      if (!event.isTrusted) return;
      event.preventDefault();
      event.stopPropagation();
      markDragReturned();
      if (visibleRef.current) dismissVisibleOverlay(event);
      else armShield();
    }

    function onDragLeave(event: Event) {
      if (!dragSessionRef.current || !event.isTrusted) return;
      const related = "relatedTarget" in event ? (event as DragEvent).relatedTarget : null;
      if (related instanceof Node && document.documentElement.contains(related)) return;
      markDragLeftWindow();
    }

    function syncBlockers() {
      const active = visibleRef.current || shieldRef.current;
      const dragGuarded = active || dragSessionRef.current;
      for (const eventName of BLOCK_EVENTS) {
        window.removeEventListener(eventName, onBlockEvent, true);
        if (active || (dragSessionRef.current && (eventName === "drop" || eventName === "dragend"))) {
          window.addEventListener(eventName, onBlockEvent, {
            capture: true,
            passive: false,
          });
        }
      }

      window.removeEventListener("dragover", onDragOver, true);
      if (dragGuarded) {
        window.addEventListener("dragover", onDragOver, {
          capture: true,
          passive: false,
        });
      }
    }

    syncBlockersRef.current = syncBlockers;

    function onVisibilityChange() {
      if (!dragSessionRef.current) releaseShield();
      controller.handleVisibilityChange();
    }

    function onHistoryNavigation() {
      if (!dragSessionRef.current) releaseShield();
      controller.noteActivity();
    }

    function onBeforePrint() {
      printingRef.current = true;
      if (!dragSessionRef.current) releaseShield();
      controller.handleVisibilityChange();
    }

    function onAfterPrint() {
      printingRef.current = false;
      controller.noteActivity();
    }

    function onWindowBlur() {
      if (dragSessionRef.current) {
        markDragLeftWindow();
        return;
      }
      if (!shieldRef.current) return;
      releaseShield();
    }

    function onWindowFocus() {
      if (dragSessionRef.current) markDragLeftWindow();
    }

    for (const eventName of ACTIVITY_EVENTS) {
      window.addEventListener(eventName, onActivity, {
        capture: true,
        passive: true,
      });
    }

    window.addEventListener("popstate", onHistoryNavigation);
    window.addEventListener("beforeprint", onBeforePrint);
    window.addEventListener("afterprint", onAfterPrint);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("focus", onWindowFocus);
    document.addEventListener("dragleave", onDragLeave);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      controller.dispose();
      releaseShield();
      syncBlockersRef.current = () => {};
      for (const eventName of ACTIVITY_EVENTS) {
        window.removeEventListener(eventName, onActivity, true);
      }
      for (const eventName of BLOCK_EVENTS) {
        window.removeEventListener(eventName, onBlockEvent, true);
      }
      window.removeEventListener("dragover", onDragOver, true);
      window.removeEventListener("popstate", onHistoryNavigation);
      window.removeEventListener("beforeprint", onBeforePrint);
      window.removeEventListener("afterprint", onAfterPrint);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("focus", onWindowFocus);
      document.removeEventListener("dragleave", onDragLeave);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [mounted]);

  useEffect(() => {
    if (!visible && !shieldActive) {
      const restore = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (restore?.isConnected) restore.focus();
      return;
    }

    const overlay = overlayRef.current;
    const parent = overlay?.parentElement;
    if (!parent) return;

    const siblings = Array.from(parent.children).filter((child) => child !== overlay);
    const blocked = siblings.filter((sibling) => !sibling.hasAttribute("inert"));
    for (const sibling of blocked) sibling.setAttribute("inert", "");

    return () => {
      for (const sibling of blocked) sibling.removeAttribute("inert");
    };
  }, [visible, shieldActive]);

  if (!mounted || (!visible && !shieldActive)) return null;

  return (
    <div
      ref={overlayRef}
      className={`${styles.overlay} ${visible ? styles.overlayVisible : styles.overlayShield}`}
      aria-hidden="true"
      data-abasa-screensaver={visible ? "visible" : "shield"}
    >
      {visible ? (
        <>
          <div className={styles.depth} />
          <div className={styles.reflection} />
          <div className={styles.reflectionSecondary} />
          <div className={styles.wordmarkWrap}>
            <p className={styles.wordmark}>ABASA</p>
          </div>
        </>
      ) : null}
    </div>
  );
}
