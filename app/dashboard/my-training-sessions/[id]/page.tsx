import { notFound } from "next/navigation";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { SessionAttendancePanel } from "@/app/dashboard/training-sessions/_components/SessionAttendancePanel";
import {
  getMyAssignedSessionAttendance,
  getMyAssignedTrainingSessionById,
  getMySessionSubstitutionState,
} from "@/app/dashboard/my-training-sessions/_lib/data";
import {
  effectiveCoachLabel,
  originalCoachLabel,
} from "@/app/dashboard/training-sessions/_lib/substitutions";
import { formatIsoDateDisplay } from "@/app/dashboard/training-sessions/_lib/date";
import { formatScheduleTimeRange } from "@/app/dashboard/schedules/_lib/time";
import { loadStaffPresentation } from "@/app/dashboard/coaches/_lib/coach-terminology-server";
import { weekdayLabel } from "@/app/dashboard/schedules/_lib/weekday";
import { isValidTrainingSessionId } from "@/app/dashboard/training-sessions/_lib/data";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  params: { id: string };
};

function MetadataRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
        {label}
      </p>
      <p className="text-sm text-heading">{value}</p>
    </div>
  );
}

export default async function MyTrainingSessionDetailsPage({
  params,
}: PageProps) {
  const staff = await loadStaffPresentation();
  if (!isValidTrainingSessionId(params.id)) {
    notFound();
  }

  const sessionLoad = await getMyAssignedTrainingSessionById(params.id)
    .then((sessionResult) => ({ sessionResult, loadError: null as string | null }))
    .catch(() => ({
      sessionResult: null,
      loadError: "Unable to load this training session." as string | null,
    }));

  const { sessionResult, loadError } = sessionLoad;

  if (!loadError && !sessionResult) {
    notFound();
  }

  const session = sessionResult?.session ?? null;
  const attendance = session
    ? await getMyAssignedSessionAttendance(session.id).catch(() => null)
    : null;
  const substitution = session
    ? await getMySessionSubstitutionState(session.id).catch(() => null)
    : null;

  const canRecord =
    Boolean(session) &&
    session?.status === "scheduled" &&
    Boolean(session?.roster_prepared_at) &&
    Boolean(attendance?.prepared) &&
    (substitution ? substitution.can_conduct : true);

  const title = session
    ? `${formatIsoDateDisplay(session.session_date)} · ${weekdayLabel(
        session.weekday
      )}`
    : "Training Session";

  return (
    <ModuleShell
      eyebrow="My Training Sessions"
      title={title}
      description="Assigned session attendance. Managers manage roster preparation and session status."
      backHref="/dashboard/my-training-sessions"
      backLabel="Back to my sessions"
    >
      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard>
        {!session ? (
          <p className="text-sm text-content-muted">
            Session data could not be loaded.
          </p>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2">
            <MetadataRow
              label="Date"
              value={formatIsoDateDisplay(session.session_date)}
            />
            <MetadataRow
              label="Time"
              value={formatScheduleTimeRange(
                session.start_time,
                session.end_time
              )}
            />
            <MetadataRow label="Group" value={session.group_name} />
            <MetadataRow label="Location" value={session.location_name} />
            <MetadataRow
              label="Status"
              value={
                session.status === "scheduled" ? "Scheduled" : "Cancelled"
              }
            />
          </div>
        )}
      </ModuleCard>

      {session && substitution?.active ? (
        <ModuleCard title={`${staff.singular} substitution`}>
          <div className="grid gap-4 sm:grid-cols-2">
            <MetadataRow
              label={staff.original}
              value={originalCoachLabel(substitution)}
            />
            <MetadataRow
              label={staff.effective}
              value={effectiveCoachLabel(substitution)}
            />
          </div>
          {!substitution.can_conduct ? (
            <p className="mt-4 text-sm text-content-muted">
              A substitute is conducting this session. Attendance stays with the
              effective {staff.singularLower}.
            </p>
          ) : null}
        </ModuleCard>
      ) : null}

      {session && attendance ? (
        <ModuleCard
          title="Attendance"
          description="Marks for the frozen session roster. Unmarked means no attendance row."
          className="min-w-0"
        >
          <div className="min-w-0 overflow-x-hidden">
            <SessionAttendancePanel
              key={session.id}
              sessionId={session.id}
              attendance={attendance}
              canManage={canRecord}
            />
          </div>
        </ModuleCard>
      ) : null}

      {session && !attendance && !loadError ? (
        <ModuleAlert tone="danger">
          Attendance could not be loaded for this session.
        </ModuleAlert>
      ) : null}
    </ModuleShell>
  );
}
