/**
 * Pure Attendance helpers + RPC result mapping.
 * Run tests: npx --yes tsx app/dashboard/training-sessions/_lib/attendance.test.ts
 */

export const ATTENDANCE_STATUSES = ["present", "absent", "justified"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export type AttendanceMarkValue = AttendanceStatus | "unmarked";
export type AttendancePayloadStatus = AttendanceStatus | "clear";

export type AttendanceMarkInput = {
  member_id: number;
  status: AttendancePayloadStatus;
};

export type AttendanceCounts = {
  present: number;
  absent: number;
  justified: number;
  unmarked: number;
  roster_count: number;
};

export type AttendanceRowSource = {
  member_id: number;
  status: string;
};

export type SaveAttendanceRpcPayload = {
  ok?: boolean;
  code?: string;
  message?: string;
  roster_count?: number;
  present?: number;
  absent?: number;
  justified?: number;
  unmarked?: number;
};

export type SaveAttendanceMappedResult = {
  ok: boolean;
  message: string;
  counts?: AttendanceCounts;
};

export const MAX_ATTENDANCE_PAYLOAD = 500;

export function isAttendanceStatus(value: string): value is AttendanceStatus {
  return (ATTENDANCE_STATUSES as readonly string[]).includes(value);
}

export function computeAttendanceCounts(
  rosterMemberIds: number[],
  rows: AttendanceRowSource[]
): AttendanceCounts {
  const rosterSet = new Set(rosterMemberIds);
  let present = 0;
  let absent = 0;
  let justified = 0;
  let markedOnRoster = 0;

  for (const row of rows) {
    if (!rosterSet.has(row.member_id)) {
      continue;
    }

    if (row.status === "present") {
      present += 1;
      markedOnRoster += 1;
    } else if (row.status === "absent") {
      absent += 1;
      markedOnRoster += 1;
    } else if (row.status === "justified") {
      justified += 1;
      markedOnRoster += 1;
    }
  }

  const roster_count = rosterMemberIds.length;
  return {
    present,
    absent,
    justified,
    unmarked: Math.max(roster_count - markedOnRoster, 0),
    roster_count,
  };
}

export function statusForMember(
  memberId: number,
  rows: AttendanceRowSource[]
): AttendanceMarkValue {
  const row = rows.find((entry) => entry.member_id === memberId);
  if (!row) {
    return "unmarked";
  }
  if (isAttendanceStatus(row.status)) {
    return row.status;
  }
  return "unmarked";
}

export type AttendancePayloadValidation =
  | { ok: true; marks: AttendanceMarkInput[] }
  | { ok: false; code: string; message: string };

/**
 * Validates the browser/server action payload before calling the RPC.
 * Mirrors RPC rejection rules for early UX feedback (RPC remains authoritative).
 */
export function validateAttendancePayload(
  marks: unknown,
  rosterMemberIds: number[]
): AttendancePayloadValidation {
  if (!Array.isArray(marks)) {
    return {
      ok: false,
      code: "invalid_payload",
      message: "Attendance payload must be an array.",
    };
  }

  if (marks.length > MAX_ATTENDANCE_PAYLOAD) {
    return {
      ok: false,
      code: "payload_too_large",
      message: "Attendance payload exceeds the maximum of 500 marks.",
    };
  }

  const rosterSet = new Set(rosterMemberIds);
  const seen = new Set<number>();
  const normalized: AttendanceMarkInput[] = [];

  for (const entry of marks) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return {
        ok: false,
        code: "invalid_payload",
        message: "Each attendance mark must be an object.",
      };
    }

    const record = entry as Record<string, unknown>;
    const disallowed = [
      "club_id",
      "coach_id",
      "recorded_by_profile_id",
      "recorded_at",
      "updated_at",
      "session_id",
    ];
    for (const key of disallowed) {
      if (key in record) {
        return {
          ok: false,
          code: "invalid_payload",
          message: "Attendance payload contains disallowed fields.",
        };
      }
    }

    if (!("member_id" in record) || !("status" in record)) {
      return {
        ok: false,
        code: "invalid_payload",
        message: "Each attendance mark requires member_id and status.",
      };
    }

    if (typeof record.member_id !== "number" || !Number.isInteger(record.member_id)) {
      return {
        ok: false,
        code: "invalid_payload",
        message: "member_id must be a number.",
      };
    }

    if (record.member_id <= 0) {
      return {
        ok: false,
        code: "invalid_payload",
        message: "member_id must be a positive integer.",
      };
    }

    if (seen.has(record.member_id)) {
      return {
        ok: false,
        code: "duplicate_member",
        message: "Duplicate member_id in attendance payload.",
      };
    }
    seen.add(record.member_id);

    if (typeof record.status !== "string") {
      return {
        ok: false,
        code: "invalid_status",
        message: "Attendance status must be a string.",
      };
    }

    if (
      record.status !== "present" &&
      record.status !== "absent" &&
      record.status !== "justified" &&
      record.status !== "clear"
    ) {
      return {
        ok: false,
        code: "invalid_status",
        message:
          "Attendance status must be present, absent, justified, or clear.",
      };
    }

    if (!rosterSet.has(record.member_id)) {
      return {
        ok: false,
        code: "not_on_roster",
        message:
          "Attendance can only be recorded for members on the frozen session roster.",
      };
    }

    normalized.push({
      member_id: record.member_id,
      status: record.status,
    });
  }

  return { ok: true, marks: normalized };
}

/**
 * Builds the RPC payload from local UI state vs authoritative saved state.
 * Only includes members whose pending value differs from saved.
 */
export function buildAttendanceSavePayload(options: {
  rosterMemberIds: number[];
  saved: AttendanceRowSource[];
  pending: Record<number, AttendanceMarkValue>;
}): AttendanceMarkInput[] {
  const { rosterMemberIds, saved, pending } = options;
  const payload: AttendanceMarkInput[] = [];

  for (const memberId of rosterMemberIds) {
    const next = pending[memberId] ?? statusForMember(memberId, saved);
    const current = statusForMember(memberId, saved);

    if (next === current) {
      continue;
    }

    if (next === "unmarked") {
      payload.push({ member_id: memberId, status: "clear" });
    } else {
      payload.push({ member_id: memberId, status: next });
    }
  }

  return payload;
}

export function mapSaveAttendanceRpcResult(options: {
  data: SaveAttendanceRpcPayload | null;
  error: { message?: string; code?: string; hint?: string } | null;
}): SaveAttendanceMappedResult {
  const { data, error } = options;

  if (error) {
    return {
      ok: false,
      message: "Unable to save attendance.",
    };
  }

  if (!data || data.ok !== true) {
    return {
      ok: false,
      message: data?.message ?? "Unable to save attendance.",
    };
  }

  const roster_count = Number(data.roster_count ?? 0);
  const present = Number(data.present ?? 0);
  const absent = Number(data.absent ?? 0);
  const justified = Number(data.justified ?? 0);
  const unmarked = Number(
    data.unmarked ?? Math.max(roster_count - present - absent - justified, 0)
  );

  return {
    ok: true,
    message: "Attendance saved.",
    counts: {
      roster_count,
      present,
      absent,
      justified,
      unmarked,
    },
  };
}

export function formatAttendanceCountsLabel(counts: AttendanceCounts): string {
  return `Present ${counts.present} · Absent ${counts.absent} · Justified ${counts.justified} · Unmarked ${counts.unmarked}`;
}
