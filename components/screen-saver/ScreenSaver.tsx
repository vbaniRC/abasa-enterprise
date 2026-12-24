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
] as const;

function subscribeToNothing() {
  return () => {};
}

export default function ScreenSaver() {
  const mounted = useSyncExternalStore(subscribeToNothing, () => true, () => false);
  const [visible, setVisible] = useState(false);
  const [shieldActive, setShieldActive] = useState(false);
  const visibleRef = useRef(false);
  const shieldRef = useRef(false);
  const lastMoveAtRef = useRef(0);
  const shieldTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef(false);

  useEffect(() => {
    if (!mounted) return;

    const controller = createScreenSaverController({
      clock: {
        now: () => Date.now(),
        setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
        clearTimeout: (id) => window.clearTimeout(id),
      },
      isHidden: () => document.hidden,
      isCriticalWorkflowActive: () => isCriticalWorkflowActive(document),
      onShow: () => {
        const active = document.activeElement;
        if (active instanceof HTMLElement) active.blur();
        visibleRef.current = true;
        setVisible(true);
      },
      onHide: () => {
        visibleRef.current = false;
        setVisible(false);
      },
    });

    function clearShieldTimer() {
      if (shieldTimerRef.current === null) return;
      window.clearTimeout(shieldTimerRef.current);
      shieldTimerRef.current = null;
    }

    function releaseShield() {
      clearShieldTimer();
      pointerDownRef.current = false;
      if (!shieldRef.current) return;
      shieldRef.current = false;
      setShieldActive(false);
    }

    function armShield() {
      shieldRef.current = true;
      setShieldActive(true);
      clearShieldTimer();
      shieldTimerRef.current = window.setTimeout(() => {
        shieldTimerRef.current = null;
        if (!pointerDownRef.current) releaseShield();
      }, 450);
    }

    function dismissFromActivity(event: Event) {
      if (!visibleRef.current && !shieldRef.current) return false;

      event.preventDefault();
      event.stopPropagation();

      if (event.type === "pointerdown" || event.type === "touchstart") {
        pointerDownRef.current = true;
        clearShieldTimer();
      }

      if (visibleRef.current) {
        armShield();
        controller.noteActivity();
      }

      return true;
    }

    function onActivity(event: Event) {
      if (dismissFromActivity(event)) return;

      if (event.type === "pointermove") {
        const now = Date.now();
        if (now - lastMoveAtRef.current < SCREEN_SAVER_ACTIVITY_THROTTLE_MS) {
          return;
        }
        lastMoveAtRef.current = now;
      }

      controller.noteActivity();
    }

    function onShieldRelease(event: Event) {
      if (!shieldRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      releaseShield();
    }

    function onVisibilityChange() {
      releaseShield();
      controller.handleVisibilityChange();
    }

    function onShieldPointerUp(event: Event) {
      if (!shieldRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      pointerDownRef.current = false;
      clearShieldTimer();
      shieldTimerRef.current = window.setTimeout(() => {
        shieldTimerRef.current = null;
        releaseShield();
      }, 450);
    }

    for (const eventName of ACTIVITY_EVENTS) {
      window.addEventListener(eventName, onActivity, {
        capture: true,
        passive: false,
      });
    }

    window.addEventListener("pointerup", onShieldPointerUp, true);
    window.addEventListener("touchend", onShieldPointerUp, true);
    window.addEventListener("click", onShieldRelease, true);
    window.addEventListener("keyup", onShieldRelease, true);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      controller.dispose();
      clearShieldTimer();
      for (const eventName of ACTIVITY_EVENTS) {
        window.removeEventListener(eventName, onActivity, true);
      }
      window.removeEventListener("pointerup", onShieldPointerUp, true);
      window.removeEventListener("touchend", onShieldPointerUp, true);
      window.removeEventListener("click", onShieldRelease, true);
      window.removeEventListener("keyup", onShieldRelease, true);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [mounted]);

  if (!mounted || (!visible && !shieldActive)) return null;

  return (
    <div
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
