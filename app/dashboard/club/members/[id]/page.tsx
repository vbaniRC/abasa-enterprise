import Link from "next/link";
import { notFound } from "next/navigation";
import { UserCircleIcon } from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  ClubCard,
  ClubShell,
  EmptyClubState,
} from "@/app/dashboard/club/_components/ClubShell";
import { getClubContext, getClubMember } from "@/app/dashboard/club/_lib/data";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  params: { id: string };
};

export default async function ClubMemberDetailPlaceholder({ params }: PageProps) {
  const { club, supabase } = await getClubContext();

  if (!club) {
    return <EmptyClubState />;
  }

  const member = await getClubMember(supabase, club.id, params.id);

  if (!member) {
    notFound();
  }

  return (
    <ClubShell
      title="Member detail"
      description="Placeholder route for the future member detail experience."
      backHref="/dashboard/club/members"
    >
      <ClubCard>
        <div className="flex flex-col gap-5 rounded-3xl border border-panel bg-panel-inset p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="rounded-2xl bg-panel-chip p-3">
              <UserCircleIcon className="h-8 w-8 text-accent-strong" />
            </div>
            <div>
              <p className="text-xl font-semibold text-heading">
                {member.full_name || "Unnamed member"}
              </p>
              <p className="mt-1 text-sm text-content-subtle">
                {member.email || "No email available"}
              </p>
            </div>
          </div>
          <Link href="/dashboard/club/members" className={ui.btnPrimary}>
            Back to members
          </Link>
        </div>
      </ClubCard>
    </ClubShell>
  );
}
