import Link from "next/link";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  ClubCard,
  ClubShell,
  EmptyClubState,
  StatusBanner,
} from "@/app/dashboard/club/_components/ClubShell";
import { getClubContext } from "@/app/dashboard/club/_lib/data";
import { welcomeDisplayName } from "@/app/dashboard/_lib/dashboard-welcome";
import AppearanceSettings from "@/app/dashboard/settings/_components/AppearanceSettings";
import DisplayNameForm from "@/app/dashboard/settings/_components/DisplayNameForm";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function valueOrDash(value: string | null | undefined) {
  return value || "-";
}

export default async function SettingsPage({ searchParams }: PageProps) {
  const { user, club, profile } = await getClubContext();

  if (!club) {
    return <EmptyClubState />;
  }

  const displayName =
    welcomeDisplayName(profile?.full_name, user.user_metadata) ?? "";
  const email = valueOrDash(user.email ?? profile?.email);
  const success = paramValue(searchParams?.success);
  const error = paramValue(searchParams?.error);

  return (
    <ClubShell
      title="Settings"
      description="Manage account details and club configuration for your authenticated dashboard."
    >
      <ClubCard
        title="Account settings"
        description="Your display name is stored on your profile and kept separate from your email."
      >
        <div className="mb-6">
          <StatusBanner success={success} error={error} />
        </div>

        <DisplayNameForm initialName={displayName} email={email} />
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
          <Link href="/dashboard/settings/terminology" className={ui.btnSecondary}>
            Organization Terminology
          </Link>
        </div>
      </ClubCard>
    </ClubShell>
  );
}
