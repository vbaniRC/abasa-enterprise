import Link from "next/link";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { AddGroupForm } from "@/app/dashboard/groups/_components/AddGroupForm";
import { getClubProgramOptions } from "@/app/dashboard/programs/_lib/data";
import type { ProgramOption } from "@/app/dashboard/programs/_lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AddGroupPage() {
  let programs: ProgramOption[] = [];
  let clubId: string | null = null;
  let loadError: string | null = null;

  try {
    const result = await getClubProgramOptions();
    programs = result.programs;
    clubId = result.clubId;
  } catch {
    loadError = "Unable to load programs for this club.";
  }

  return (
    <ModuleShell
      eyebrow="Groups"
      title="Add Group"
      description="Create a new group under an existing program."
      backHref="/dashboard/groups"
    >
      {!clubId && !loadError ? (
        <ModuleAlert>
          Your profile is not linked to a club yet, so groups cannot be created.
        </ModuleAlert>
      ) : null}

      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard className="max-w-xl">
        {loadError ? (
          <div className="space-y-4">
            <p className="text-sm text-content-muted">
              Program options could not be loaded. Refresh the page or try again
              later.
            </p>
            <Link href="/dashboard/programs" className={ui.btnSecondary}>
              Back to programs
            </Link>
          </div>
        ) : !clubId ? (
          <p className="text-sm text-content-muted">
            Link your profile to a club before creating a group.
          </p>
        ) : (
          <AddGroupForm programs={programs} />
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
