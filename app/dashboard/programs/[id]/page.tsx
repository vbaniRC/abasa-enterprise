import { notFound } from "next/navigation";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
} from "@/app/dashboard/_components/ModuleShell";
import { EditProgramForm } from "@/app/dashboard/programs/_components/EditProgramForm";
import {
  getClubProgramById,
  isValidProgramId,
} from "@/app/dashboard/programs/_lib/data";
import type { ProgramDetail } from "@/app/dashboard/programs/_lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type EditProgramPageProps = {
  params: {
    id: string;
  };
};

export default async function EditProgramPage({ params }: EditProgramPageProps) {
  if (!isValidProgramId(params.id)) {
    notFound();
  }

  let program: ProgramDetail | null = null;
  let loadError: string | null = null;

  try {
    const result = await getClubProgramById(params.id);
    program = result?.program ?? null;
  } catch {
    loadError = "Unable to load this program.";
  }

  if (!loadError && !program) {
    notFound();
  }

  return (
    <ModuleShell
      eyebrow="Programs"
      title="Edit Program"
      description="Update program name and description."
      backHref="/dashboard/programs"
    >
      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard className="max-w-xl">
        {loadError || !program ? (
          <p className="text-sm text-content-muted">
            Program data could not be loaded. Refresh the page or return to the
            programs list.
          </p>
        ) : (
          <EditProgramForm program={program} />
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
