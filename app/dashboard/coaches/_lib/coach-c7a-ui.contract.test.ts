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

pass("C7a substitution UI is manager gated and preserves original assignment", () => {
  const page = source("app/dashboard/training-sessions/[id]/page.tsx");
  const panel = source(
    "app/dashboard/training-sessions/_components/SessionSubstitutionPanel.tsx"
  );
  const actions = source("app/dashboard/training-sessions/_lib/actions.ts");
  assert.match(page, /SessionSubstitutionPanel/);
  assert.match(page, /Original Coach|Coach substitution|staff\.original|staff\.singular\} substitution/);
  assert.match(panel, /Assign Substitute/);
  assert.match(panel, /Cancel Substitution/);
  assert.match(panel, /Original Coach|staff\.original/);
  assert.match(panel, /Effective Coach|staff\.effective/);
  assert.match(panel, /Substitution History/);
  assert.match(panel, /Confirm that the substitute/);
  assert.match(actions, /requireTrainingSessionsManager/);
  assert.match(actions, /assign_training_session_substitute/);
  assert.match(actions, /cancel_training_session_substitute/);
  assert.match(actions, /getMembersAuthClient/);
  assert.doesNotMatch(actions, /assignTrainingSessionSubstituteAction[\s\S]*getMembersAdminClient/);
});

pass("C7a migration keeps assignments and attributes work to the effective coach", () => {
  const migration = source(
    "supabase/migrations/20261229160000_coaches_staff_c7a_substitutions_v1.sql"
  );
  assert.match(migration, /coach_training_substitutions/);
  assert.match(migration, /coach_training_substitutions_one_active_uidx/);
  assert.match(migration, /coach_profile_is_effective_for_session/);
  assert.match(migration, /missing link stays allowed/);
  assert.match(migration, /v_linked_hr_active is not null and v_linked_hr_active is not true/);
  assert.match(migration, /coach_work_actor_coach_id/);
  assert.match(migration, /can_record_attendance/);
  assert.match(migration, /Lock order/);
  assert.match(migration, /for update/);
  assert.match(migration, /auth.uid\(\)/);
  assert.doesNotMatch(migration, /update public.training_session_coaches/);
  assert.doesNotMatch(migration, /insert into public.coach_work_records/);
  assert.doesNotMatch(migration, /insert into public.coach_compensation_records/);
  assert.doesNotMatch(migration, /membership_payments/);
  assert.match(migration, /revoke all on table public.coach_training_substitutions from public, anon, authenticated/);
  assert.match(migration, /grant select on table public.coach_training_substitutions to authenticated/);
});

pass("substitute coaches can open assigned sessions without manager actions", () => {
  const data = source("app/dashboard/my-training-sessions/_lib/data.ts");
  const page = source("app/dashboard/my-training-sessions/[id]/page.tsx");
  assert.match(data, /coach_training_substitutions/);
  assert.match(data, /substitute_profile_id/);
  assert.match(page, /can_conduct/);
  assert.match(page, /Original Coach|staff\.original/);
  assert.match(page, /Effective Coach|staff\.effective/);
  assert.doesNotMatch(page, /Assign Substitute/);
});

pass("C4b C5 and C6 still attribute hours from work-record coach id", () => {
  const monthly = source(
    "app/dashboard/coaches/_lib/coach-work-hours-monthly-actions.ts"
  );
  const preview = source(
    "app/dashboard/coaches/_lib/coach-compensation-preview.ts"
  );
  const reports = source("app/dashboard/coaches/_lib/coach-reports-actions.ts");
  const approval = source(
    "supabase/migrations/20261229140000_coaches_staff_c5c_compensation_approval_v1.sql"
  );
  assert.match(monthly, /coach_id/);
  assert.match(preview, /status === "approved"/);
  assert.match(reports, /coach_id/);
  assert.match(approval, /snapshot/);
  assert.doesNotMatch(monthly, /coach_training_substitutions/);
  assert.doesNotMatch(reports, /coach_training_substitutions/);
});

pass("C7a does not change membership payment write gates", () => {
  const payments = source("supabase/migrations/20261225120000_membership_payments_v1.sql");
  const migration = source(
    "supabase/migrations/20261229160000_coaches_staff_c7a_substitutions_v1.sql"
  );
  assert.match(payments, /membership_payments/);
  assert.doesNotMatch(migration, /membership_payment/);
});
