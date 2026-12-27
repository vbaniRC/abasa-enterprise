import Link from "next/link";

import {
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { getDashboardAccess } from "@/app/dashboard/_lib/authz";
import LogoutButton from "@/components/LogoutButton";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function DashboardAccessPage() {
  const access = await getDashboardAccess();

  if (access.canManageClub) {
    if (!access.clubId) {
      return (
        <ModuleShell
          eyebrow="Access"
          title="Club not assigned"
          description="Your manager profile is not linked to a club yet."
        >
          <ModuleCard className="space-y-3">
            <p className="text-sm text-content-muted">
              Dashboard metrics and Club modules cannot load until your profile
              has a club assignment.
            </p>
            <LogoutButton
              label="Sign out"
              className={`${ui.btnSecondary} inline-flex`}
            >
              Sign out
            </LogoutButton>
          </ModuleCard>
        </ModuleShell>
      );
    }

    return (
      <ModuleShell
        eyebrow="Access"
        title="Manager workspace"
        description="You have club management access."
      >
        <ModuleCard>
          <p className="text-sm text-content-muted">
            Open the dashboard modules from the sidebar to continue.
          </p>
          <Link href="/dashboard" className={`${ui.btnPrimary} mt-4 inline-flex`}>
            Go to dashboard
          </Link>
        </ModuleCard>
      </ModuleShell>
    );
  }

  if (access.coachAccess || access.role === "coach") {
    return (
      <ModuleShell
        eyebrow="Coach"
        title="Coach access pending"
        description="Session assignment and Coach Attendance are not enabled yet."
      >
        <ModuleCard className="space-y-3">
          <p className="text-sm text-content-muted">
            Your account is signed in as a Coach. Administrative Club modules,
            Coach HR/payroll records, and Attendance writes are not available
            from this role.
          </p>
          <p className="text-sm text-content-subtle">
            Assigned Training Sessions will appear here after the next Coach
            Session Assignment release.
          </p>
          <LogoutButton
            label="Sign out"
            className={`${ui.btnSecondary} inline-flex`}
          >
            Sign out
          </LogoutButton>
        </ModuleCard>
      </ModuleShell>
    );
  }

  return (
    <ModuleShell
      eyebrow="Access"
      title="Restricted area"
      description="This workspace section is for club managers."
    >
      <ModuleCard className="space-y-3">
        <p className="text-sm text-content-muted">
          Your account does not have permission to open administrative Club
          modules.
        </p>
        <LogoutButton
          label="Sign out"
          className={`${ui.btnSecondary} inline-flex`}
        >
          Sign out
        </LogoutButton>
      </ModuleCard>
    </ModuleShell>
  );
}
