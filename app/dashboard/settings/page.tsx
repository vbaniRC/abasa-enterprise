import Link from "next/link";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  ClubCard,
  ClubShell,
  EmptyClubState,
} from "@/app/dashboard/club/_components/ClubShell";
import { getClubContext } from "@/app/dashboard/club/_lib/data";
import AppearanceSettings from "@/app/dashboard/settings/_components/AppearanceSettings";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function valueOrDash(value: string | null | undefined) {
  return value || "-";
}

export default async function SettingsPage() {
  const { user, club, profile } = await getClubContext();

  if (!club) {
    return <EmptyClubState />;
  }

  const displayName =
    profile?.full_name ||
    (typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name
      : null) ||
    "User";

  return (
    <ClubShell
      title="Settings"
      description="Manage account details and club configuration for your authenticated dashboard."
    >
      <ClubCard title="Account settings">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-panel bg-panel-inset p-4">
            <p className="text-sm text-content-muted">Name</p>
            <p className="mt-2 text-lg font-semibold text-heading">{displayName}</p>
          </div>
          <div className="rounded-2xl border border-panel bg-panel-inset p-4">
            <p className="text-sm text-content-muted">Email</p>
            <p className="mt-2 text-lg font-semibold text-heading">
              {valueOrDash(user.email ?? profile?.email)}
            </p>
          </div>
        </div>
      </ClubCard>

      <ClubCard title="Appearance">
        <AppearanceSettings />
      </ClubCard>

      <ClubCard title="Club settings">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-panel bg-panel-inset p-4">
            <p className="text-sm text-content-muted">Club name</p>
            <p className="mt-2 text-lg font-semibold text-heading">{club.name}</p>
          </div>
          <div className="rounded-2xl border border-panel bg-panel-inset p-4">
            <p className="text-sm text-content-muted">Location</p>
            <p className="mt-2 text-lg font-semibold text-heading">
              {[club.city, club.country].filter(Boolean).join(", ") || "-"}
            </p>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/dashboard/club/edit" className={ui.btnPrimary}>
            Edit club details
          </Link>
          <Link href="/dashboard/club/logo" className={ui.btnSecondary}>
            Manage logo
          </Link>
          <Link href="/dashboard/club/roles" className={ui.btnSecondary}>
            Manage roles
          </Link>
        </div>
      </ClubCard>
    </ClubShell>
  );
}
