import type { ReactNode } from "react";

import Sidebar from "@/components/Sidebar";

import { getDashboardAccess } from "@/app/dashboard/_lib/authz";
import { navKeysForAccess } from "@/app/dashboard/_lib/nav";
import { CoachTerminologyProvider } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";
import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const access = await getDashboardAccess();
  const navKeys = navKeysForAccess(access);
  const terminology = await loadClubCoachTerminology();
  const staff = resolveCoachTerminology(terminology, "en");

  return (
    <CoachTerminologyProvider terminology={terminology}>
      <div className="min-h-screen bg-background text-content lg:flex">
        <Sidebar navKeys={navKeys} coachesLabel={staff.nav} />
        <div className="min-w-0 flex-1 transition-all duration-[275ms] ease-in-out">
          {children}
        </div>
      </div>
    </CoachTerminologyProvider>
  );
}
