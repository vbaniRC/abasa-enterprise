import Link from "next/link";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

/**
 * Legacy /users directory used unscoped browser queries against public.members.
 * Under production RLS (enabled, zero policies) those reads return empty;
 * restoring USING (true) policies would expose cross-club data.
 * Canonical member management is /dashboard/members (service_role + club_id).
 */
export default function UsersPage() {
  return (
    <ModuleShell
      eyebrow="Users"
      title="Members"
      description="Legacy directory disabled pending security hardening."
    >
      <ModuleCard title="Use Members instead">
        <p className="text-content-muted">
          This legacy page used client-side queries without club scoping. It is
          disabled so it cannot regain cross-club access if permissive RLS
          policies are ever reintroduced.
        </p>
        <p className="mt-4">
          <Link href="/dashboard/members" className={ui.btnPrimary}>
            Open Members
          </Link>
        </p>
      </ModuleCard>
    </ModuleShell>
  );
}
