"use client";

import { useEffect, useState } from "react";

import {
  readCollapsedPreference,
  writeCollapsedPreference,
} from "@/app/dashboard/_lib/abasa-pulse-persistence";

import AbasaPulse from "./AbasaPulse";

export type AbasaPulseHostProps = {
  firstName: string;
  activeMembers: number;
  todaysSessions: number;
  userId: string;
  className?: string;
};

/**
 * Thin client host: loads/saves collapsed preference and renders AbasaPulse.
 */
export function AbasaPulseHost({
  firstName,
  activeMembers,
  todaysSessions,
  userId,
  className,
}: AbasaPulseHostProps) {
  const [initiallyCollapsed, setInitiallyCollapsed] = useState(false);

  useEffect(() => {
    setInitiallyCollapsed(readCollapsedPreference(userId));
  }, [userId]);

  return (
    <AbasaPulse
      firstName={firstName}
      activeMembers={activeMembers}
      todaysSessions={todaysSessions}
      className={className}
      initiallyCollapsed={initiallyCollapsed}
      onCollapsedChange={(collapsed) => {
        writeCollapsedPreference(userId, collapsed);
      }}
    />
  );
}

export default AbasaPulseHost;
