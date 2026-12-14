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
 *
 * Preference is read synchronously on mount so template remounts during
 * dashboard navigation do not briefly unmount / hide the widget.
 */
export function AbasaPulseHost({
  firstName,
  activeMembers,
  todaysSessions,
  userId,
  className,
}: AbasaPulseHostProps) {
  const [collapsedPref, setCollapsedPref] = useState(() =>
    readCollapsedPreference(userId)
  );

  useEffect(() => {
    setCollapsedPref(readCollapsedPreference(userId));
  }, [userId]);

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
