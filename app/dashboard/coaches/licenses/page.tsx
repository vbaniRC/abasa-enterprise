import Link from "next/link";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { CoachLicenseForm } from "@/app/dashboard/coaches/_components/CoachLicenseForm";
import { CoachLicenseOverview } from "@/app/dashboard/coaches/_components/CoachLicenseOverview";
import { listCoachDirectory } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import { listCoachLicenses } from "@/app/dashboard/coaches/_lib/coach-licenses-actions";
import { coachLicenseMessages } from "@/app/dashboard/coaches/_lib/coach-licenses-i18n";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";
import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";
import { isFailure } from "@/app/dashboard/coaches/_lib/coach-input";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function CoachLicensesPage({ searchParams }: PageProps) {
  const terminology = await loadClubCoachTerminology();
  const copy = coachLicenseMessages("en", terminology);
  const staff = resolveCoachTerminology(terminology, "en");
  const filters = {
    coachId: paramValue(searchParams?.coach),
    status: paramValue(searchParams?.status) || "all",
    licenseType: paramValue(searchParams?.type),
    expiresWithinDays: paramValue(searchParams?.expires),
    archived: paramValue(searchParams?.archived) || "current",
  };
  const licenses = await listCoachLicenses({
    coachId: filters.coachId,
    status: filters.status,
    licenseType: filters.licenseType,
    expiresWithinDays: filters.expiresWithinDays,
    archived: filters.archived,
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
      action={
        <Link href="#add-license" className={ui.btnPrimary}>
          {copy.add}
        </Link>
      }
    >
      <CoachLicenseOverview
        available={licenses.available}
        message={licenses.message}
        rows={licenses.rows}
        summary={licenses.summary}
        coaches={coaches}
        filters={filters}
        page={licenses.page}
        pageCount={licenses.pageCount}
      />
      <div id="add-license" className="mt-6">
        <ModuleCard title={copy.add}>
          <CoachLicenseForm coaches={coaches} defaultCoachId={filters.coachId} />
        </ModuleCard>
      </div>
    </ModuleShell>
  );
}
