import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachAvailabilityOverview } from "@/app/dashboard/coaches/_components/CoachAvailabilityOverview";
import { listCoachAvailabilityOverview } from "@/app/dashboard/coaches/_lib/coach-availability-actions";
import { coachAvailabilityMessages } from "@/app/dashboard/coaches/_lib/coach-availability-i18n";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";
import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";
import { COACH_AVAILABILITY_PAGE_SIZE } from "@/app/dashboard/coaches/_lib/coach-availability";
import { listCoachDirectory } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import { isFailure } from "@/app/dashboard/coaches/_lib/coach-input";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function CoachAvailabilityPage({ searchParams }: PageProps) {
  const terminology = await loadClubCoachTerminology();
  const copy = coachAvailabilityMessages("en", terminology);
  const staff = resolveCoachTerminology(terminology, "en");
  const filters = {
    coachId: paramValue(searchParams?.coach),
    date: paramValue(searchParams?.date),
    week: paramValue(searchParams?.week) || paramValue(searchParams?.date),
    status: paramValue(searchParams?.status) || "all",
  };
  const overview = await listCoachAvailabilityOverview({
    weekStart: filters.week,
    coachId: filters.coachId,
    status: filters.status,
    page: paramValue(searchParams?.page) || "1",
  });
  const directory = await listCoachDirectory({});
  const coaches = isFailure(directory)
    ? []
    : directory.coaches.map((coach) => ({
        id: coach.id,
        name: `${coach.firstName} ${coach.lastName}`.trim(),
      }));

  return (
    <ModuleShell
      eyebrow={staff.eyebrow}
      title={copy.title}
      description={copy.description}
      backHref="/dashboard/coaches"
      backLabel={staff.back}
    >
      {!overview.ok ? (
        <ModuleCard title={copy.title}>
          <p className="text-content-muted">{overview.message}</p>
        </ModuleCard>
      ) : (
        <CoachAvailabilityOverview
          timezone={String(overview.payload.timezone ?? "Europe/Zagreb")}
          weekStart={String(overview.payload.week_start ?? "")}
          weekEnd={String(overview.payload.week_end ?? "")}
          rows={(overview.payload.rows as never[]) ?? []}
          coaches={coaches}
          filters={filters}
          page={Number(overview.payload.page ?? 1)}
          total={Number(overview.payload.total ?? 0)}
          pageSize={COACH_AVAILABILITY_PAGE_SIZE}
        />
      )}
    </ModuleShell>
  );
}
