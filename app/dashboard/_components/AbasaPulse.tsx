"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { XMarkIcon } from "@heroicons/react/24/outline";

import {
  pulseTickerDurationSeconds,
  pulseTickerText,
} from "@/app/dashboard/_lib/abasa-pulse-ticker";

import styles from "./AbasaPulse.module.css";

export type AbasaPulseNotification = {
  id: string;
  title: string;
  message: string;
  createdAt: string;
};

export type AbasaPulseProps = {
  firstName: string | null;
  activeMembers: number | null;
  todaysSessions: number | null;
  notifications: AbasaPulseNotification[];
  userId: string;
  initiallyCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  className?: string;
};

function formatMetric(value: number | null) {
  return value === null ? "—" : String(value);
}

export function AbasaPulse({
  firstName,
  activeMembers,
  todaysSessions,
  notifications,
  userId,
  initiallyCollapsed = true,
  onCollapsedChange,
  className,
}: AbasaPulseProps) {
  const [collapsed, setCollapsed] = useState(Boolean(initiallyCollapsed));
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const restoreFocusRef = useRef(false);
  const focusCloseOnExpandRef = useRef(false);
  const viewportRef = useRef<HTMLSpanElement>(null);
  const copyRef = useRef<HTMLSpanElement>(null);
  const [tickerOverflows, setTickerOverflows] = useState(false);

  function updateCollapsed(next: boolean) {
    setCollapsed(next);
    onCollapsedChange?.(next);
  }

  useEffect(() => {
    setCollapsed(Boolean(initiallyCollapsed));
  }, [initiallyCollapsed, userId]);

  useEffect(() => {
    if (collapsed) {
      if (restoreFocusRef.current) {
        restoreFocusRef.current = false;
        openButtonRef.current?.focus();
      }
      return;
    }

    if (focusCloseOnExpandRef.current) {
      focusCloseOnExpandRef.current = false;
      closeButtonRef.current?.focus();
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") {
        return;
      }

      // Defer to open dialogs/modals (e.g. Club Information) so Escape does not
      // also collapse Pulse while another overlay owns the interaction.
      if (document.querySelector('[aria-modal="true"], [role="dialog"]')) {
        return;
      }

      restoreFocusRef.current = true;
      updateCollapsed(true);
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [collapsed, onCollapsedChange]);

  const greeting =
    firstName && firstName.trim().length > 0
      ? `Hello, ${firstName.trim()}!`
      : "Hello!";

  const tickerText = pulseTickerText(notifications);
  const tickerDuration = tickerText
    ? `${pulseTickerDurationSeconds(tickerText)}s`
    : undefined;

  useLayoutEffect(() => {
    if (!collapsed || !tickerText) {
      setTickerOverflows(false);
      return;
    }

    const viewport = viewportRef.current;
    const copy = copyRef.current;
    if (!viewport || !copy) {
      return;
    }

    function measure() {
      const nextViewport = viewportRef.current;
      const nextCopy = copyRef.current;
      if (!nextViewport || !nextCopy) {
        return;
      }
      // Ignore the marquee gap padding. Scroll only when the text itself
      // is wider than the visible track.
      const gap = Number.parseFloat(getComputedStyle(nextCopy).paddingRight) || 0;
      const textWidth = nextCopy.scrollWidth - gap;
      setTickerOverflows(textWidth > nextViewport.clientWidth + 1);
    }

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(copy);
    return () => observer.disconnect();
  }, [collapsed, tickerText]);

  function collapseAndRestoreFocus() {
    restoreFocusRef.current = true;
    updateCollapsed(true);
  }

  return (
    <div
      className={[styles.anchor, className].filter(Boolean).join(" ")}
      data-userid={userId}
    >
      {collapsed ? (
        <button
          ref={openButtonRef}
          type="button"
          aria-label="Open ABASA Pulse"
          aria-expanded="false"
          aria-controls={panelId}
          onClick={() => {
            focusCloseOnExpandRef.current = true;
            updateCollapsed(false);
          }}
          className={styles.ticker}
        >
          <span className={styles.dot} aria-hidden="true" />
          <span className="sr-only">
            {tickerText ?? "ABASA Pulse"}
          </span>
          {tickerText ? (
            <span
              ref={viewportRef}
              className={
                tickerOverflows
                  ? `${styles.viewport} ${styles.viewportScrolling}`
                  : styles.viewport
              }
              aria-hidden="true"
            >
              <span
                className={tickerOverflows ? styles.track : styles.trackStatic}
                style={
                  tickerOverflows
                    ? { animationDuration: tickerDuration }
                    : undefined
                }
              >
                <span
                  ref={copyRef}
                  className={
                    tickerOverflows
                      ? `${styles.copy} ${styles.copyGap}`
                      : styles.copy
                  }
                >
                  {tickerText}
                </span>
                {tickerOverflows ? (
                  <span className={`${styles.copy} ${styles.copyGap}`}>
                    {tickerText}
                  </span>
                ) : null}
              </span>
            </span>
          ) : (
            <span className={styles.idle} aria-hidden="true">
              ABASA Pulse
            </span>
          )}
        </button>
      ) : (
        <section
          id={panelId}
          aria-label="ABASA Pulse"
          className="max-h-[min(32rem,calc(100dvh-2rem))] w-[min(20rem,calc(100vw-7rem))] overflow-y-auto rounded-2xl border border-white/10 bg-[#080A0F] shadow-lg shadow-black/30"
        >
          <div className="flex items-start justify-between gap-3 border-b border-white/10 bg-[#080A0F] px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-[#38BDF8]"
                  aria-hidden="true"
                />
                <h2 className="text-sm font-semibold text-[#F3F4F6]">
                  ABASA Pulse
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-[#9CA3AF]">
                Your Club at a Glance
              </p>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              aria-label="Collapse ABASA Pulse"
              aria-expanded="true"
              aria-controls={panelId}
              onClick={collapseAndRestoreFocus}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 text-[#9CA3AF] motion-safe:transition-colors motion-safe:duration-200 hover:text-[#F3F4F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7DD3FC]/60"
            >
              <XMarkIcon className="h-5 w-5" aria-hidden="true" />
              <span className="sr-only">Close</span>
            </button>
          </div>

          <div className="space-y-4 bg-[#080A0F] px-4 py-4">
            <p className="text-sm font-medium text-[#F3F4F6]">{greeting}</p>

            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/10 bg-[#11151C] p-3">
                <dt className="text-xs font-medium text-[#6B7280]">
                  Today&apos;s Sessions
                </dt>
                <dd className="mt-1 text-xl font-semibold text-[#F3F4F6]">
                  {formatMetric(todaysSessions)}
                </dd>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#11151C] p-3">
                <dt className="text-xs font-medium text-[#6B7280]">
                  Active Members
                </dt>
                <dd className="mt-1 text-xl font-semibold text-[#F3F4F6]">
                  {formatMetric(activeMembers)}
                </dd>
              </div>
            </dl>

            <div>
              <p className="text-xs font-medium text-[#9CA3AF]">Notifications</p>
              {notifications.length === 0 ? (
                <p className="mt-2 text-sm text-[#9CA3AF]">
                  No notifications found.
                </p>
              ) : (
                <ul className="mt-2 max-h-40 space-y-2 overflow-y-auto">
                  {notifications.map((notification) => (
                    <li
                      key={notification.id}
                      className="rounded-xl border border-white/10 bg-[#11151C] px-3 py-2"
                    >
                      <p className="break-words text-sm font-medium text-[#F3F4F6]">
                        {notification.title}
                      </p>
                      <p className="mt-0.5 break-words text-xs text-[#9CA3AF]">
                        {notification.message}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              <Link
                href="/dashboard/notifications"
                className="mt-2 inline-flex text-xs font-medium text-[#7DD3FC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7DD3FC]/60"
              >
                View notifications
              </Link>
            </div>

            <Link
              href="/dashboard"
              className="inline-flex w-full items-center justify-center rounded-full bg-[#4ADE80] px-4 py-2.5 text-sm font-semibold text-[#090B0D] motion-safe:transition-colors motion-safe:duration-200 hover:bg-[#4ADE80]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ADE80]/50"
            >
              Open Dashboard
            </Link>

            <div
              className={styles.signature}
              aria-label="ABASA Pulse and Microsoft Copilot"
            >
              <p className="sr-only">
                ABASA Pulse Dashboard. Powered by Microsoft Copilot. ABASA Pulse
                × Microsoft Copilot. Human Vision. AI Intelligence. One Future.
              </p>
              <div className={styles.signatureStage} aria-hidden="true">
                <div className={`${styles.sequence} ${styles.sequenceA}`}>
                  <p className={styles.signatureTitle}>ABASA Pulse Dashboard</p>
                  <p className={styles.copilotCredit}>
                    Powered by Microsoft Copilot
                  </p>
                </div>
                <div className={`${styles.sequence} ${styles.sequenceB}`}>
                  <p className={styles.signatureTitle}>
                    ✨ ABASA Pulse × Microsoft Copilot
                  </p>
                  <p className={styles.signatureLine}>
                    Human Vision. AI Intelligence. One Future.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

export default AbasaPulse;
