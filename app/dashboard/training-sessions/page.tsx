import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
} from "@/app/dashboard/_components/ModuleShell";
import { TrainingSessionRow } from "@/app/dashboard/training-sessions/_components/TrainingSessionRow";
import { getClubTrainingSessions } from "@/app/dashboard/training-sessions/_lib/data";
import type { TrainingSessionListItem } from "@/app/dashboard/training-sessions/_lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function TrainingSessionsPage() {
  let sessions: TrainingSessionListItem[] = [];
  let clubId: string | null = null;
  let loadError: string | null = null;

  try {
    const result = await getClubTrainingSessions();
    sessions = result.sessions;
    clubId = result.clubId;
  } catch {
    loadError = "Unable to load training sessions for this club.";
  }

  return (
    <ModuleShell
      eyebrow="Training Sessions"
      title="Training Sessions"
      description="Dated training occurrences snapped from recurring schedules. Attendance is not available yet."
    >
      {!clubId && !loadError ? (
        <ModuleAlert>
          Your profile is not linked to a club yet, so training sessions cannot
          be listed.
        </ModuleAlert>
      ) : null}

      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard>
        {loadError ? (
          <p className="text-sm text-content-muted">
            Training session data could not be loaded. Refresh the page or try
            again later.
          </p>
        ) : !clubId ? (
          <p className="text-sm text-content-muted">
            Link your profile to a club before viewing training sessions.
          </p>
        ) : sessions.length === 0 ? (
          <p className="text-content-subtle">
            No training sessions yet. Open an active schedule and choose Create
            training session.
          </p>
        ) : (
          <div className="space-y-4">
            {sessions.map((session) => (
              <TrainingSessionRow key={session.id} session={session} />
            ))}
          </div>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
