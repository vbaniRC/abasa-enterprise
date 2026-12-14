import type { ReactNode } from "react";

import Sidebar from "@/components/Sidebar";

import AbasaPulseHost from "@/app/dashboard/_components/AbasaPulseHost";
import { getDashboardAccess } from "@/app/dashboard/_lib/authz";
import { getAbasaPulseData } from "@/app/dashboard/_lib/abasa-pulse-data";
import { navKeysForAccess } from "@/app/dashboard/_lib/nav";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const access = await getDashboardAccess();
  const navKeys = navKeysForAccess(access);
  const pulse = await getAbasaPulseData();

  return (
    <div className="min-h-screen bg-background text-content lg:flex">
      <Sidebar navKeys={navKeys} />
      <div className="min-w-0 flex-1 transition-all duration-[275ms] ease-in-out">
        {children}
      </div>
      {pulse.available ? (
        <AbasaPulseHost
          userId={pulse.userId}
          firstName={pulse.firstName}
          activeMembers={pulse.activeMembers}
          todaysSessions={pulse.todaysSessions}
        />
      ) : null}
    </div>
  );
}
