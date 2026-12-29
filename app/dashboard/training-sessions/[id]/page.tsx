import Link from "next/link";
import { notFound } from "next/navigation";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { SessionAttendancePanel } from "@/app/dashboard/training-sessions/_components/SessionAttendancePanel";
import { SessionCoachAssignmentsPanel } from "@/app/dashboard/training-sessions/_components/SessionCoachAssignmentsPanel";
import { SessionSubstitutionPanel } from "@/app/dashboard/training-sessions/_components/SessionSubstitutionPanel";
import { SessionNotesForm } from "@/app/dashboard/training-sessions/_components/SessionNotesForm";
import { SessionRosterPanel } from "@/app/dashboard/training-sessions/_components/SessionRosterPanel";
import { SessionStatusActions } from "@/app/dashboard/training-sessions/_components/SessionStatusActions";
import { formatIsoDateDisplay } from "@/app/dashboard/training-sessions/_lib/date";
import { loadStaffPresentation } from "@/app/dashboard/coaches/_lib/coach-terminology-server";
import {
  canManageTrainingSessions,
  getClubTrainingSessionById,
  getSessionCoachAssignments,
  getSessionSubstitutionState,
  getTrainingSessionAttendance,
  getTrainingSessionRoster,
  isValidTrainingSessionId,
  type SessionCoachAssignmentRow,
  type SessionCoachCandidate,
} from "@/app/dashboard/training-sessions/_lib/data";
import type {
  SessionSubstituteCandidate,
  SessionSubstitutionState,
} from "@/app/dashboard/training-sessions/_lib/substitutions";
import type {
  TrainingSessionAttendanceState,
  TrainingSessionDetail,
  TrainingSessionRosterState,
} from "@/app/dashboard/training-sessions/_lib/types";
import { formatScheduleTimeRange } from "@/app/dashboard/schedules/_lib/time";
import { weekdayLabel } from "@/app/dashboard/schedules/_lib/weekday";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type TrainingSessionDetailsPageProps = {
  params: {
    id: string;
  };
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

export default async function TrainingSessionDetailsPage({
  params,
}: TrainingSessionDetailsPageProps) {
  const staff = await loadStaffPresentation();
  if (!isValidTrainingSessionId(params.id)) {
    notFound();
  }

  let session: TrainingSessionDetail | null = null;
  let roster: TrainingSessionRosterState | null = null;
  let attendance: TrainingSessionAttendanceState | null = null;
  let assignments: SessionCoachAssignmentRow[] = [];
  let candidates: SessionCoachCandidate[] = [];
  let substitution: SessionSubstitutionState | null = null;
  let substituteCandidates: SessionSubstituteCandidate[] = [];
  let canManage = false;
  let loadError: string | null = null;

  try {
    const result = await getClubTrainingSessionById(params.id);
    session = result?.session ?? null;
    if (session) {
      const [
        rosterResult,
        attendanceResult,
        manageResult,
        coachResult,
        substitutionResult,
      ] = await Promise.all([
          getTrainingSessionRoster(params.id),
          getTrainingSessionAttendance(params.id),
          canManageTrainingSessions(),
          getSessionCoachAssignments(params.id),
          getSessionSubstitutionState(params.id),
        ]);
      roster = rosterResult;
      attendance = attendanceResult;
      canManage = manageResult;
      assignments = coachResult?.assignments ?? [];
      candidates = coachResult?.candidates ?? [];
      substitution = substitutionResult.state;
      substituteCandidates = substitutionResult.candidates;
    }
  } catch {
    loadError = "Unable to load this training session.";
  }

  if (!loadError && !session) {
    notFound();
  }

  const title = session
    ? `${formatIsoDateDisplay(session.session_date)} · ${weekdayLabel(
        session.weekday
      )}`
    : "Training Session";

  return (
    <ModuleShell
      eyebrow="Training Sessions"
      title={title}
      description="Historical occurrence for one calendar date. Later schedule edits do not rewrite this session."
      backHref="/dashboard/training-sessions"
      backLabel="Back to training sessions"
      action={
        session?.schedule_id ? (
          <Link
            href={`/dashboard/schedules/${session.schedule_id}`}
            className={ui.btnSecondary}
          >
            Source schedule
          </Link>
        ) : null
      }
    >
      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard>
        {loadError || !session ? (
          <p className="text-sm text-content-muted">
            Training session data could not be loaded. Refresh the page or
            return to the list.
          </p>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  session.status === "scheduled"
                    ? "border-success/25 bg-success/10 text-success"
                    : "border-panel bg-panel-chip text-content-muted"
                }`}
              >
                {session.status === "scheduled" ? "Scheduled" : "Cancelled"}
              </span>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <MetadataRow
                label="Date"
                value={formatIsoDateDisplay(session.session_date)}
              />
              <MetadataRow
                label="Weekday"
                value={weekdayLabel(session.weekday)}
              />
              <MetadataRow
                label="Time"
                value={formatScheduleTimeRange(
                  session.start_time,
                  session.end_time
                )}
              />
              <MetadataRow label="Group" value={session.group_name} />
              <MetadataRow
                label="Program"
                value={session.program_name ?? "—"}
              />
              <MetadataRow
                label="Location"
                value={
                  session.location_active
                    ? session.location_name
                    : `${session.location_name} (inactive)`
                }
              />
              {session.cancelled_at ? (
                <MetadataRow
                  label="Cancelled at"
                  value={new Date(session.cancelled_at).toLocaleString("hr-HR", {
                    timeZone: "Europe/Zagreb",
                  })}
                />
              ) : null}
              <MetadataRow
                label="Created"
                value={new Date(session.created_at).toLocaleString("hr-HR", {
                  timeZone: "Europe/Zagreb",
                })}
              />
            </div>

          </div>
        )}
      </ModuleCard>

      {session && roster ? (
        <ModuleCard
          title="Session roster"
          description="Frozen historical eligibility for this dated occurrence. Not attendance."
        >
          <SessionRosterPanel
            sessionId={session.id}
            status={session.status}
            roster={roster}
            canManage={canManage}
          />
        </ModuleCard>
      ) : null}

      {session && attendance ? (
        <ModuleCard
          title="Attendance"
          description="Marks for the frozen session roster. Unmarked means no attendance row."
        >
          <SessionAttendancePanel
            key={session.id}
            sessionId={session.id}
            attendance={attendance}
            canManage={canManage}
            canReopen={canManage}
          />
        </ModuleCard>
      ) : null}

      {session && canManage && substitution ? (
        <ModuleCard
          title={`${staff.singular} substitution`}
          description={`Assign a substitute without changing the original ${staff.singularLower} assignment.`}
        >
          <SessionSubstitutionPanel
            sessionId={session.id}
            sessionLabel={`${formatIsoDateDisplay(session.session_date)} · ${formatScheduleTimeRange(
              session.start_time,
              session.end_time
            )}`}
            state={substitution}
            candidates={substituteCandidates}
          />
        </ModuleCard>
      ) : null}

      {session && canManage ? (
        <ModuleCard
          title={staff.assigned}
          description="Manager-controlled session assignments. History is preserved on revoke."
        >
          <SessionCoachAssignmentsPanel
            sessionId={session.id}
            assignments={assignments}
            candidates={candidates}
          />
        </ModuleCard>
      ) : null}

      {session ? (
        <ModuleCard
          title="Notes"
          description="Optional operational note for this dated occurrence."
        >
          <SessionNotesForm
            sessionId={session.id}
            initialNotes={session.notes}
          />
        </ModuleCard>
      ) : null}

      {session ? (
        <ModuleCard
          title="Cancellation"
          description="Cancel or reactivate without deleting the historical row."
        >
          <SessionStatusActions
            sessionId={session.id}
            status={session.status}
          />
        </ModuleCard>
      ) : null}
    </ModuleShell>
  );
}
