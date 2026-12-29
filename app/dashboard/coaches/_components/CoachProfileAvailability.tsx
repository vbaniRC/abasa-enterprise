import Link from "next/link";

import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import { CoachAvailabilityEditor } from "@/app/dashboard/coaches/_components/CoachAvailabilityEditor";
import {
  getCoachAvailabilityDetail,
  listCoachAvailabilityHistory,
} from "@/app/dashboard/coaches/_lib/coach-availability-actions";
import { coachAvailabilityMessages } from "@/app/dashboard/coaches/_lib/coach-availability-i18n";
import { availabilityStatusLabel } from "@/app/dashboard/coaches/_lib/coach-availability";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";

export async function CoachProfileAvailability({ coachId }: { coachId: string }) {
  const terminology = await loadClubCoachTerminology();
  const copy = coachAvailabilityMessages("en", terminology);
  const detail = await getCoachAvailabilityDetail(coachId);
  const history = await listCoachAvailabilityHistory(coachId);

  if (!detail.ok) {
    return (
      <ModuleCard title={copy.title}>
        <p className="text-sm text-content-muted">{detail.message}</p>
      </ModuleCard>
    );
  }

  const sessions = (detail.payload.sessions as Array<{
    id: string;
    session_date: string;
    start_time: string;
    end_time: string;
    evaluation?: { status?: string; reasons?: Array<{ label?: string }> };
  }>) ?? [];
  const unavailability = (detail.payload.unavailability as Array<{
    id: string;
    category: string;
    starts_at: string;
    ends_at: string;
    full_day?: boolean;
    note: string | null;
    cancelled_at: string | null;
  }>) ?? [];
  const schedules = (detail.payload.schedules as Array<{
    effective_start: string;
    effective_end: string | null;
    superseded_at: string | null;
    intervals: Array<{ weekday: number; start_time: string; end_time: string }>;
  }>) ?? [];
  const conflicts = sessions.filter(
    (session) => session.evaluation?.status === "conflict"
  );

  return (
    <ModuleCard title={copy.title}>
      <p className="mb-4 text-sm text-content-muted">
        {copy.timezone}: {String(detail.payload.timezone ?? "Europe/Zagreb")}
      </p>
      <p className="mb-4">
        <Link className={ui.link} href="/dashboard/coaches/availability">
          {copy.navLabel}
        </Link>
      </p>
      <CoachAvailabilityEditor
        coachId={coachId}
        timezone={String(detail.payload.timezone ?? "Europe/Zagreb")}
        schedules={schedules}
        unavailability={unavailability}
      />
      <div className="mt-6 space-y-3">
        <p className="text-sm font-semibold text-heading">{copy.conflicts}</p>
        {conflicts.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.emptyConflicts}</p>
        ) : (
          conflicts.map((session) => (
            <p key={session.id} className="text-sm text-content-muted">
              {session.session_date} {session.start_time.slice(0, 5)}–{session.end_time.slice(0, 5)} ·{" "}
              {availabilityStatusLabel("conflict")}
              {session.evaluation?.reasons?.length
                ? ` · ${session.evaluation.reasons.map((reason) => reason.label).join("; ")}`
                : ""}
            </p>
          ))
        )}
      </div>
      <div className="mt-6 space-y-3">
        <p className="text-sm font-semibold text-heading">{copy.sessions}</p>
        {sessions.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.emptySessions}</p>
        ) : (
          sessions.map((session) => (
            <p key={session.id} className="text-sm text-content-muted">
              {session.session_date} {session.start_time.slice(0, 5)}–{session.end_time.slice(0, 5)} ·{" "}
              {availabilityStatusLabel(
                session.evaluation?.status === "conflict" ||
                  session.evaluation?.status === "unavailable" ||
                  session.evaluation?.status === "not_configured"
                  ? session.evaluation.status
                  : "available"
              )}
              {session.evaluation?.reasons?.length
                ? ` · ${session.evaluation.reasons.map((reason) => reason.label).join("; ")}`
                : ""}
            </p>
          ))
        )}
      </div>
      <div className="mt-6 space-y-2">
        <p className="text-sm font-semibold text-heading">{copy.history}</p>
        {!history.ok ? (
          <p className="text-sm text-content-muted">{history.message}</p>
        ) : (
          ((history.payload.rows as Array<{ id: string; action: string; created_at: string }>) ?? []).map(
            (row) => (
              <p key={row.id} className="text-sm text-content-muted">
                {row.action} · {row.created_at}
              </p>
            )
          )
        )}
      </div>
    </ModuleCard>
  );
}
