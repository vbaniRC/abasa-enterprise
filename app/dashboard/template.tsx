import type { ReactNode } from "react";

import AbasaPulseHost from "@/app/dashboard/_components/AbasaPulseHost";
import { getAbasaPulseData } from "@/app/dashboard/_lib/abasa-pulse-data";

/**
 * Dashboard template remounts on client navigations (unlike layout),
 * so Pulse metrics stay fresh while the shell persists.
 */
export default async function DashboardTemplate({
  children,
}: {
  children: ReactNode;
}) {
  const pulse = await getAbasaPulseData();

  return (
    <>
      {children}
      {pulse.available ? (
        <AbasaPulseHost
          userId={pulse.userId}
          firstName={pulse.firstName}
          activeMembers={pulse.activeMembers}
          todaysSessions={pulse.todaysSessions}
          notifications={pulse.notifications}
        />
      ) : null}
    </>
  );
}
