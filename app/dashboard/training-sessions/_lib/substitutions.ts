export type SessionSubstitutionCoach = {
  coach_id: string;
  profile_id: string | null;
  coach_name: string;
  effective: boolean;
};

export type SessionSubstitutionActive = {
  id: string;
  original_coach_id: string;
  substitute_coach_id: string;
  original_coach_name: string;
  substitute_coach_name: string;
  reason: string;
  effective_at: string;
  status: string;
  created_at: string;
};

export type SessionSubstitutionHistoryRow = {
  id: string;
  original_coach_name: string;
  substitute_coach_name: string;
  reason: string;
  status: string;
  effective_at: string;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
};

export type SessionSubstitutionAuditRow = {
  id: string;
  action: string;
  reason: string | null;
  actor_name: string | null;
  created_at: string;
  original_coach_name: string;
  substitute_coach_name: string;
};

export type SessionSubstitutionState = {
  started: boolean;
  can_manage: boolean;
  can_conduct: boolean;
  blocked_reason: string | null;
  active: SessionSubstitutionActive | null;
  assigned: SessionSubstitutionCoach[];
  history: SessionSubstitutionHistoryRow[];
  audit: SessionSubstitutionAuditRow[];
};

export type SessionSubstituteCandidate = {
  id: string;
  name: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function mapActive(value: unknown): SessionSubstitutionActive | null {
  const row = asRecord(value);
  if (!row) return null;
  const id = asString(row.id);
  const originalId = asString(row.original_coach_id);
  const substituteId = asString(row.substitute_coach_id);
  if (!id || !originalId || !substituteId) return null;
  return {
    id,
    original_coach_id: originalId,
    substitute_coach_id: substituteId,
    original_coach_name: asString(row.original_coach_name) ?? "Coach",
    substitute_coach_name: asString(row.substitute_coach_name) ?? "Coach",
    reason: asString(row.reason) ?? "",
    effective_at: asString(row.effective_at) ?? "",
    status: asString(row.status) ?? "active",
    created_at: asString(row.created_at) ?? "",
  };
}

export function mapSubstitutionState(value: unknown): SessionSubstitutionState | null {
  const row = asRecord(value);
  if (!row || row.ok !== true) return null;

  const assigned = Array.isArray(row.assigned)
    ? row.assigned.flatMap((item) => {
        const coach = asRecord(item);
        const coachId = coach ? asString(coach.coach_id) : null;
        if (!coach || !coachId) return [];
        return [
          {
            coach_id: coachId,
            profile_id: asString(coach.profile_id),
            coach_name: asString(coach.coach_name) ?? "Coach",
            effective: coach.effective === true,
          },
        ];
      })
    : [];

  const history = Array.isArray(row.history)
    ? row.history.flatMap((item) => {
        const entry = asRecord(item);
        const id = entry ? asString(entry.id) : null;
        if (!entry || !id) return [];
        return [
          {
            id,
            original_coach_name: asString(entry.original_coach_name) ?? "Coach",
            substitute_coach_name: asString(entry.substitute_coach_name) ?? "Coach",
            reason: asString(entry.reason) ?? "",
            status: asString(entry.status) ?? "",
            effective_at: asString(entry.effective_at) ?? "",
            cancelled_at: asString(entry.cancelled_at),
            cancellation_reason: asString(entry.cancellation_reason),
            created_at: asString(entry.created_at) ?? "",
          },
        ];
      })
    : [];

  const audit = Array.isArray(row.audit)
    ? row.audit.flatMap((item) => {
        const entry = asRecord(item);
        const id = entry ? asString(entry.id) : null;
        if (!entry || !id) return [];
        return [
          {
            id,
            action: asString(entry.action) ?? "",
            reason: asString(entry.reason),
            actor_name: asString(entry.actor_name),
            created_at: asString(entry.created_at) ?? "",
            original_coach_name: asString(entry.original_coach_name) ?? "Coach",
            substitute_coach_name: asString(entry.substitute_coach_name) ?? "Coach",
          },
        ];
      })
    : [];

  return {
    started: row.started === true,
    can_manage: row.can_manage === true,
    can_conduct: row.can_conduct === true,
    blocked_reason: asString(row.blocked_reason),
    active: mapActive(row.active),
    assigned,
    history,
    audit,
  };
}

export function effectiveCoachLabel(state: SessionSubstitutionState | null): string {
  if (!state) return "Assigned coach";
  if (state.active) {
    const others = state.assigned
      .filter((coach) => coach.effective && coach.coach_id !== state.active?.substitute_coach_id)
      .map((coach) => coach.coach_name);
    return [state.active.substitute_coach_name, ...others].join(", ");
  }
  const assigned = state.assigned.map((coach) => coach.coach_name);
  return assigned.length > 0 ? assigned.join(", ") : "Assigned coach";
}

export function originalCoachLabel(state: SessionSubstitutionState | null): string {
  if (!state) return "Assigned coach";
  if (state.active) return state.active.original_coach_name;
  const assigned = state.assigned.map((coach) => coach.coach_name);
  return assigned.length > 0 ? assigned.join(", ") : "Assigned coach";
}
