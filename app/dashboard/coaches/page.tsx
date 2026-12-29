import { redirect } from "next/navigation";

import Link from "next/link";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { CoachesDirectoryActions } from "@/app/dashboard/coaches/_components/CoachesDirectoryActions";
import { CoachesDirectoryFilters } from "@/app/dashboard/coaches/_components/CoachesDirectoryFilters";
import { CoachesDirectoryList } from "@/app/dashboard/coaches/_components/CoachesDirectoryList";
import { coachesDirectoryHref } from "@/app/dashboard/coaches/_lib/coach-directory";
import { listCoachDirectory } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import { COACH_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/coaches/_lib/coach-management-gate";
import { isFailure } from "@/app/dashboard/coaches/_lib/coach-input";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CoachesPage({ searchParams }: PageProps) {
  const directory = await listCoachDirectory({
    q: paramValue(searchParams?.q),
    status: paramValue(searchParams?.status),
    program: paramValue(searchParams?.program),
    group: paramValue(searchParams?.group),
  });

  if (!isFailure(directory)) {
    const requestedProgram = paramValue(searchParams?.program)?.trim() ?? "";
    const requestedGroup = paramValue(searchParams?.group)?.trim() ?? "";
    if (
      requestedProgram !== directory.filters.program ||
      requestedGroup !== directory.filters.group
    ) {
      redirect(coachesDirectoryHref(directory.filters));
    }
  }

  return (
    <ModuleShell
      eyebrow="Coaches"
      title="Coaches"
      description="Coach contacts for this club. A contact is not a login account."
      heroOverflowVisible
      action={
        isFailure(directory) ? null : (
          <CoachesDirectoryActions filters={directory.filters} />
        )
      }
    >
      {isFailure(directory) ? (
        <ModuleCard title="Coach management">
          <p className="text-content-muted">{directory.message}</p>
        </ModuleCard>
      ) : (
        <ModuleCard title="Directory">
          <p className="mb-4 flex flex-wrap gap-4 text-sm">
            <Link href="/dashboard/coaches/work-hours/monthly" className={ui.link}>
              Work Hours
            </Link>
            <Link href="/dashboard/coaches/work-hours" className={ui.link}>
              Work Hours Review
            </Link>
            <Link href="/dashboard/coaches/compensation" className={ui.link}>
              Compensation
            </Link>
            <Link href="/dashboard/coaches/reports" className={ui.link}>
              Reports
            </Link>
            <Link href="/dashboard/coaches/licenses" className={ui.link}>
              Licenses
            </Link>
            <Link href="/dashboard/coaches/availability" className={ui.link}>
              Availability
            </Link>
          </p>
          <CoachesDirectoryFilters
            filters={directory.filters}
            programs={directory.programs}
            groups={directory.groups}
          />
          <p className="mt-4 text-sm text-content-muted">
            {directory.total === 1
              ? "1 coach"
              : `${directory.total} coaches`}
          </p>
          {directory.coaches.length === 0 ? (
            <p className="mt-6 rounded-2xl border border-panel bg-panel-inset px-4 py-5 text-sm text-content-subtle">
              {directory.filters.search ||
              directory.filters.status !== "all" ||
              directory.filters.program ||
              directory.filters.group
                ? "No matching coaches."
                : "No coaches in this club."}
            </p>
          ) : (
            <CoachesDirectoryList
              coaches={directory.coaches}
              canWrite={directory.canWrite}
              canDelete={directory.canDelete}
            />
          )}
          {!directory.canWrite ? (
            <p className="mt-4 text-sm text-warning">
              {COACH_MANAGEMENT_PREPARED_MESSAGE}
            </p>
          ) : null}
        </ModuleCard>
      )}
    </ModuleShell>
  );
}
