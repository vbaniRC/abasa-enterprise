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
const DRAG_IDLE_MS = 1500;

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
  const dragIdleTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef(false);
  const dragActiveRef = useRef(false);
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

    function clearDragIdleTimer() {
      if (dragIdleTimerRef.current === null) return;
      window.clearTimeout(dragIdleTimerRef.current);
      dragIdleTimerRef.current = null;
    }

    function noteDragActivity() {
      dragActiveRef.current = true;
      clearDragIdleTimer();
      dragIdleTimerRef.current = window.setTimeout(() => {
        dragIdleTimerRef.current = null;
        if (!dragActiveRef.current) return;
        dragActiveRef.current = false;
        if (!pointerDownRef.current && shieldRef.current) releaseShield();
      }, DRAG_IDLE_MS);
    }

    function shieldIsHeld() {
      return pointerDownRef.current || dragActiveRef.current;
    }

    function releaseShield() {
      clearShieldTimer();
      clearShieldMaxTimer();
      clearShieldStuckTimer();
      clearDragIdleTimer();
      pointerDownRef.current = false;
      dragActiveRef.current = false;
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
        noteDragActivity();
      }

      armShield();
      controller.noteActivity();
    }

    function onActivity(event: Event) {
      rememberPointer(event);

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
      if (!visibleRef.current && !shieldRef.current) return;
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
        releaseShield();
        return;
      }

      if (event.type === "click" && dragActiveRef.current) {
        dragActiveRef.current = false;
        releaseShield();
        return;
      }

      if ((event.type === "click" || event.type === "keyup") && !dragActiveRef.current) {
        releaseShield();
      }
    }

    function onDragOver(event: Event) {
      if (!visibleRef.current && !shieldRef.current) return;
      if (!event.isTrusted) return;
      event.preventDefault();
      noteDragActivity();
      if (visibleRef.current) dismissVisibleOverlay(event);
      else armShield();
    }

    function onDragLeave(event: Event) {
      if (!dragActiveRef.current || !event.isTrusted) return;
      const drag = event as DragEvent;
      if (drag.relatedTarget) return;
      const leftWindow =
        drag.clientX <= 0 ||
        drag.clientY <= 0 ||
        drag.clientX >= window.innerWidth ||
        drag.clientY >= window.innerHeight;
      if (!leftWindow) return;
      dragActiveRef.current = false;
      clearDragIdleTimer();
      if (!pointerDownRef.current && shieldRef.current) releaseShield();
    }

    function syncBlockers() {
      const active = visibleRef.current || shieldRef.current;
      for (const eventName of BLOCK_EVENTS) {
        window.removeEventListener(eventName, onBlockEvent, true);
        if (active) {
          window.addEventListener(eventName, onBlockEvent, {
            capture: true,
            passive: false,
          });
        }
      }

      window.removeEventListener("dragover", onDragOver, true);
      window.removeEventListener("dragleave", onDragLeave, true);
      if (active) {
        window.addEventListener("dragover", onDragOver, {
          capture: true,
          passive: false,
        });
        window.addEventListener("dragleave", onDragLeave, true);
      }
    }

    syncBlockersRef.current = syncBlockers;

    function onVisibilityChange() {
      releaseShield();
      controller.handleVisibilityChange();
    }

    function onHistoryNavigation() {
      releaseShield();
      controller.noteActivity();
    }

    function onBeforePrint() {
      printingRef.current = true;
      releaseShield();
      controller.handleVisibilityChange();
    }

    function onAfterPrint() {
      printingRef.current = false;
      controller.noteActivity();
    }

    function onWindowBlur() {
      if (!shieldRef.current) return;
      releaseShield();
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
      window.removeEventListener("dragleave", onDragLeave, true);
      window.removeEventListener("popstate", onHistoryNavigation);
      window.removeEventListener("beforeprint", onBeforePrint);
      window.removeEventListener("afterprint", onAfterPrint);
      window.removeEventListener("blur", onWindowBlur);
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
