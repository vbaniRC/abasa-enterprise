import Link from "next/link";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { ProgramsList } from "@/app/dashboard/programs/_components/ProgramsList";
import { getClubProgramList } from "@/app/dashboard/programs/_lib/data";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ProgramsPage() {
  let programs: Awaited<ReturnType<typeof getClubProgramList>>["programs"] = [];
  let clubId: string | null = null;
  let loadError: string | null = null;

  try {
    const result = await getClubProgramList();
    programs = result.programs;
    clubId = result.clubId;
  } catch {
    loadError = "Unable to load programs for this club.";
  }

  return (
    <ModuleShell
      eyebrow="Programs"
      title="Programs"
      description="Search and manage training programs."
      action={
        <Link href="/dashboard/programs/add" className={ui.btnPrimary}>
          Add Program
        </Link>
      }
    >
      {!clubId && !loadError ? (
        <ModuleAlert>
          Your profile is not linked to a club yet, so programs cannot be listed.
        </ModuleAlert>
      ) : null}

      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard>
        {loadError ? (
          <p className="text-sm text-content-muted">
            Program data could not be loaded. Refresh the page or try again
            later.
          </p>
        ) : !clubId ? (
          <p className="text-sm text-content-muted">
            Link your profile to a club before viewing programs.
          </p>
        ) : (
          <ProgramsList programs={programs} />
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
