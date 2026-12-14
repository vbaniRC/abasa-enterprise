"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { XMarkIcon } from "@heroicons/react/24/outline";

export type AbasaPulseProps = {
  firstName: string | null;
  activeMembers: number | null;
  todaysSessions: number | null;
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
  userId,
  initiallyCollapsed = false,
  onCollapsedChange,
  className,
}: AbasaPulseProps) {
  const [collapsed, setCollapsed] = useState(Boolean(initiallyCollapsed));

  function updateCollapsed(next: boolean) {
    setCollapsed(next);
    onCollapsedChange?.(next);
  }

  useEffect(() => {
    setCollapsed(Boolean(initiallyCollapsed));
  }, [initiallyCollapsed, userId]);

  useEffect(() => {
    if (collapsed) {
      return;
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

      updateCollapsed(true);
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [collapsed, onCollapsedChange]);

  const greeting =
    firstName && firstName.trim().length > 0
      ? `Hello, ${firstName.trim()}!`
      : "Hello!";

  return (
    <div
      className={[
        // z-30 stays below mobile sidebar scrim, drawer, and Club Information modal.
        "fixed bottom-4 right-4 z-30 pb-[env(safe-area-inset-bottom)] pr-[env(safe-area-inset-right)]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      data-userid={userId}
    >
      {collapsed ? (
        <button
          type="button"
          aria-label="Open ABASA Pulse"
          onClick={() => updateCollapsed(false)}
          className="flex h-14 w-14 items-center justify-center rounded-full border border-white/10 bg-[#090B0D] text-lg font-bold text-[#F3F4F6] shadow-xl shadow-black/40 motion-safe:transition-transform motion-safe:duration-200 motion-safe:hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ADE80]/50"
        >
          <span className="relative">
            A
            <span
              className="absolute -right-1 -top-0.5 h-1.5 w-1.5 rounded-full bg-[#4ADE80]"
              aria-hidden="true"
            />
          </span>
        </button>
      ) : (
        <section
          aria-label="ABASA Pulse"
          className="w-[min(100vw-2rem,20rem)] overflow-hidden rounded-3xl border border-white/10 bg-[#090B0D] shadow-xl shadow-black/40"
        >
          <div className="flex items-start justify-between gap-3 border-b border-white/10 bg-[#090B0D] px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#4ADE80]"
                  aria-hidden="true"
                />
                <h2 className="text-base font-semibold text-[#F3F4F6]">
                  ABASA Pulse
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-[#9CA3AF]">
                Your Club at a Glance
              </p>
            </div>
            <button
              type="button"
              aria-label="Collapse ABASA Pulse"
              onClick={() => updateCollapsed(true)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 text-[#9CA3AF] motion-safe:transition-colors motion-safe:duration-200 hover:text-[#F3F4F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ADE80]/50"
            >
              <XMarkIcon className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-4 bg-[#090B0D] px-4 py-4">
            <p className="text-sm font-medium text-[#F3F4F6]">{greeting}</p>

            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/10 bg-[#171B1D] p-3">
                <dt className="text-xs font-medium text-[#6B7280]">
                  Today&apos;s Sessions
                </dt>
                <dd className="mt-1 text-xl font-semibold text-[#F3F4F6]">
                  {formatMetric(todaysSessions)}
                </dd>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#171B1D] p-3">
                <dt className="text-xs font-medium text-[#6B7280]">
                  Active Members
                </dt>
                <dd className="mt-1 text-xl font-semibold text-[#F3F4F6]">
                  {formatMetric(activeMembers)}
                </dd>
              </div>
            </dl>

            <Link
              href="/dashboard"
              className="inline-flex w-full items-center justify-center rounded-full bg-[#4ADE80] px-4 py-2.5 text-sm font-semibold text-[#090B0D] motion-safe:transition-colors motion-safe:duration-200 hover:bg-[#4ADE80]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ADE80]/50"
            >
              Open Dashboard
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

export default AbasaPulse;
