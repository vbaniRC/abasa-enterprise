import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("C7c availability UI is manager gated and advisory", () => {
  const page = source("app/dashboard/coaches/availability/page.tsx");
  const profile = source("app/dashboard/coaches/[id]/page.tsx");
  const directory = source("app/dashboard/coaches/page.tsx");
  const actions = source("app/dashboard/coaches/_lib/coach-availability-actions.ts");
  const assign = source("app/dashboard/training-sessions/_components/SessionCoachAssignmentsPanel.tsx");
  const substitute = source("app/dashboard/training-sessions/_components/SessionSubstitutionPanel.tsx");
  const sessionActions = source("app/dashboard/training-sessions/_lib/actions.ts");

  assert.match(directory, /\/dashboard\/coaches\/availability/);
  assert.match(page, /Coach Availability|copy.title/);
  assert.match(page, /CoachAvailabilityOverview/);
  assert.match(profile, /CoachProfileAvailability/);
  assert.match(source("app/dashboard/coaches/_components/CoachAvailabilityEditor.tsx"), /Edit Weekly Availability|copy.editWeekly/);
  assert.match(source("app/dashboard/coaches/_components/CoachAvailabilityEditor.tsx"), /Add Unavailability|copy.addUnavailability/);
  assert.match(source("app/dashboard/coaches/_components/CoachAvailabilityEditor.tsx"), /Cancel Unavailability|copy.cancelUnavailability/);
  assert.match(source("app/dashboard/coaches/_components/CoachAvailabilityEditor.tsx"), /schedules/);
  assert.match(source("app/dashboard/coaches/_components/CoachAvailabilityEditor.tsx"), /formatClubDateTime/);
  assert.match(source("app/dashboard/coaches/_components/CoachAvailabilityEditor.tsx"), /clubLocalDate/);
  assert.match(source("app/dashboard/coaches/_components/CoachAvailabilityEditor.tsx"), /copy.cancelled/);
  assert.match(source("app/dashboard/coaches/_components/CoachAvailabilityOverview.tsx"), /scheduleForDate/);
  assert.match(source("app/dashboard/coaches/_components/CoachAvailabilityOverview.tsx"), /status === "conflict"/);
  assert.match(source("app/dashboard/coaches/_components/CoachAvailabilityOverview.tsx"), /fullDay: item.full_day/);
  assert.match(source("app/dashboard/coaches/_components/CoachProfileAvailability.tsx"), /History|copy.history/);
  assert.match(source("app/dashboard/coaches/_components/CoachProfileAvailability.tsx"), /status === "conflict"/);
  assert.match(source("app/dashboard/coaches/_components/CoachProfileAvailability.tsx"), /copy.emptySessions/);
  assert.match(source("app/dashboard/coaches/_components/CoachProfileAvailability.tsx"), /sessions.map/);
  assert.match(assign, /setFingerprint\(null\)/);
  assert.match(substitute, /setFingerprint\(null\)/);
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /getMembersAuthClient/);
  assert.match(assign, /availability warning/);
  assert.match(substitute, /availability warning/);
  assert.match(sessionActions, /p_availability_ack/);
  assert.match(sessionActions, /preview_training_session_coach_availability|availability_warning/);
  assert.doesNotMatch(actions, /membership_payments/);
});

pass("C7c migration stays additive and advisory", () => {
  const migration = source(
    "supabase/migrations/20261229200000_coaches_staff_c7c_availability_v1.sql"
  );
  assert.match(migration, /coach_weekly_availability/);
  assert.match(migration, /coach_unavailability/);
  assert.match(migration, /coach_availability_audit/);
  assert.match(migration, /Availability audit history is append-only/);
  assert.match(migration, /availability_warning/);
  assert.match(migration, /p_availability_ack/);
  assert.match(migration, /can_manage_club/);
  assert.match(migration, /superseded_at/);
  assert.doesNotMatch(migration, /update public.training_sessions/);
  assert.doesNotMatch(migration, /membership_payments/);
  assert.doesNotMatch(migration, /coach_compensation/);
  assert.doesNotMatch(migration, /coach_licenses/);
});

pass("C7c does not change attendance authorization or payment gates", () => {
  const migration = source(
    "supabase/migrations/20261229200000_coaches_staff_c7c_availability_v1.sql"
  );
  const payments = source("supabase/migrations/20261225120000_membership_payments_v1.sql");
  assert.doesNotMatch(migration, /can_record_attendance/);
  assert.match(payments, /membership_payments/);
  assert.doesNotMatch(migration, /membership_payment/);
});
