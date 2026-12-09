import { notFound } from "next/navigation";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
} from "@/app/dashboard/_components/ModuleShell";
import { EditGroupForm } from "@/app/dashboard/groups/_components/EditGroupForm";
import {
  getClubGroupById,
  isValidGroupId,
} from "@/app/dashboard/groups/_lib/data";
import { getClubProgramOptions } from "@/app/dashboard/programs/_lib/data";
import type { ProgramOption } from "@/app/dashboard/programs/_lib/types";
import type { GroupDetail } from "@/app/dashboard/groups/_lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type EditGroupPageProps = {
  params: {
    id: string;
  };
};

export default async function EditGroupPage({ params }: EditGroupPageProps) {
  if (!isValidGroupId(params.id)) {
    notFound();
  }

  let group: GroupDetail | null = null;
  let programs: ProgramOption[] = [];
  let groupLoadError: string | null = null;
  let programsLoadError: string | null = null;

  try {
    const result = await getClubGroupById(params.id);
    group = result?.group ?? null;
  } catch {
    groupLoadError = "Unable to load this group.";
  }

  if (!groupLoadError && !group) {
    notFound();
  }

  if (!groupLoadError && group) {
    try {
      const result = await getClubProgramOptions();
      programs = result.programs;
    } catch {
      programsLoadError = "Unable to load programs for this club.";
    }
  }

  return (
    <ModuleShell
      eyebrow="Groups"
      title="Edit Group"
      description="Update group metadata and age bounds."
      backHref={`/dashboard/groups/${params.id}`}
      backLabel="Back to group"
    >
      {groupLoadError ? (
        <ModuleAlert tone="danger">{groupLoadError}</ModuleAlert>
      ) : null}

      {programsLoadError ? (
        <ModuleAlert tone="danger">{programsLoadError}</ModuleAlert>
      ) : null}

      <ModuleCard className="max-w-xl">
        {groupLoadError || !group ? (
          <p className="text-sm text-content-muted">
            Group data could not be loaded. Refresh the page or return to the
            group details.
          </p>
        ) : programsLoadError ? (
          <p className="text-sm text-content-muted">
            Program options could not be loaded, so this group cannot be edited
            safely.
          </p>
        ) : (
          <EditGroupForm group={group} programs={programs} />
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
