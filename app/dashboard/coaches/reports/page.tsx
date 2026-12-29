import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachReportsPanel } from "@/app/dashboard/coaches/_components/CoachReportsPanel";
import { getCoachReportsWorkspace } from "@/app/dashboard/coaches/_lib/coach-reports-actions";
import { coachReportMessages } from "@/app/dashboard/coaches/_lib/coach-reports-i18n";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const copy = coachReportMessages();

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CoachReportsPage({ searchParams }: PageProps) {
  const workspace = await getCoachReportsWorkspace();

  return (
    <ModuleShell
      eyebrow="Coaches & Staff"
      title={copy.title}
      description={copy.description}
      backHref="/dashboard/coaches"
      backLabel="Back to coaches"
    >
      <ModuleCard title={copy.title}>
        {workspace.available ? (
          <CoachReportsPanel
            timeZone={workspace.timeZone}
            year={Number(paramValue(searchParams?.year)) || workspace.year}
            month={Number(paramValue(searchParams?.month)) || workspace.month}
            coaches={workspace.coaches}
            initialReport={paramValue(searchParams?.report)}
            initialCoach={paramValue(searchParams?.coach)}
            initialStatus={paramValue(searchParams?.status)}
            initialCompensationStatus={paramValue(searchParams?.compensationStatus)}
          />
        ) : (
          <p className="text-content-muted">{workspace.message}</p>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
