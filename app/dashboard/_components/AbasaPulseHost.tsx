"use client";

import { useEffect, useState } from "react";

import {
  readCollapsedPreference,
  writeCollapsedPreference,
} from "@/app/dashboard/_lib/abasa-pulse-persistence";

import AbasaPulse from "./AbasaPulse";

export type AbasaPulseHostProps = {
  firstName: string | null;
  activeMembers: number | null;
  todaysSessions: number | null;
  userId: string;
  className?: string;
};

/**
 * Thin client host: loads/saves collapsed preference and renders AbasaPulse.
 * Preference is scoped by userId in sessionStorage (never stores metrics).
 */
export function AbasaPulseHost({
  firstName,
  activeMembers,
  todaysSessions,
  userId,
  className,
}: AbasaPulseHostProps) {
  const [collapsedPref, setCollapsedPref] = useState<boolean | null>(null);

  useEffect(() => {
    setCollapsedPref(readCollapsedPreference(userId));
  }, [userId]);

  // Wait for sessionStorage so we do not flash the wrong open/collapsed state.
  if (collapsedPref === null) {
    return null;
  }

  return (
    <AbasaPulse
      firstName={firstName}
      activeMembers={activeMembers}
      todaysSessions={todaysSessions}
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
