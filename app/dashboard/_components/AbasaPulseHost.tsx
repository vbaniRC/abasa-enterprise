"use client";

import { useEffect, useState } from "react";

import {
  getCachedCollapsedPreference,
  readCollapsedPreference,
  setCachedCollapsedPreference,
  ssrCollapsedPreference,
  writeCollapsedPreference,
} from "@/app/dashboard/_lib/abasa-pulse-persistence";

import AbasaPulse, {
  type AbasaPulseNotification,
} from "./AbasaPulse";

export type AbasaPulseHostProps = {
  firstName: string | null;
  activeMembers: number | null;
  todaysSessions: number | null;
  notifications: AbasaPulseNotification[];
  userId: string;
  className?: string;
};

/**
 * Thin client host: loads/saves collapsed preference and renders AbasaPulse.
 * Preference is scoped by userId in sessionStorage (never stores metrics).
 *
 * Initial state is SSR/hydrate-safe (constant). After mount, sessionStorage /
 * viewport defaults apply. An in-memory cache keeps the preference across
 * template remounts so Pulse does not disappear or flash on navigation.
 */
export function AbasaPulseHost({
  firstName,
  activeMembers,
  todaysSessions,
  notifications,
  userId,
  className,
}: AbasaPulseHostProps) {
  const [collapsedPref, setCollapsedPref] = useState(() => {
    const cached = getCachedCollapsedPreference(userId);
    if (typeof cached === "boolean") {
      return cached;
    }
    return ssrCollapsedPreference();
  });

  useEffect(() => {
    const next = readCollapsedPreference(userId);
    setCachedCollapsedPreference(userId, next);
    setCollapsedPref(next);
  }, [userId]);

  return (
    <AbasaPulse
      firstName={firstName}
      activeMembers={activeMembers}
      todaysSessions={todaysSessions}
      notifications={notifications}
      userId={userId}
      className={className}
      initiallyCollapsed={collapsedPref}
      onCollapsedChange={(collapsed) => {
        setCollapsedPref(collapsed);
        writeCollapsedPreference(userId, collapsed);
      }}
    />
  );
}

export default AbasaPulseHost;
