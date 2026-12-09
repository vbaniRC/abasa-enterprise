import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
} from "@/app/dashboard/_components/ModuleShell";
import { AddProgramForm } from "@/app/dashboard/programs/_components/AddProgramForm";
import { requireUserClubId } from "@/app/dashboard/members/_lib/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AddProgramPage() {
  let clubId: string | null = null;
  let loadError: string | null = null;

  try {
    const result = await requireUserClubId();
    clubId = result.clubId;
  } catch {
    loadError = "Unable to verify your club for creating a program.";
  }

  return (
    <ModuleShell
      eyebrow="Programs"
      title="Add Program"
      description="Create a new training program."
      backHref="/dashboard/programs"
    >
      {!clubId && !loadError ? (
        <ModuleAlert>
          Your profile is not linked to a club yet, so programs cannot be
          created.
        </ModuleAlert>
      ) : null}

      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard className="max-w-xl">
        {loadError ? (
          <p className="text-sm text-content-muted">
            Program creation is unavailable right now. Refresh the page or try
            again later.
          </p>
        ) : !clubId ? (
          <p className="text-sm text-content-muted">
            Link your profile to a club before creating a program.
          </p>
        ) : (
          <AddProgramForm />
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
