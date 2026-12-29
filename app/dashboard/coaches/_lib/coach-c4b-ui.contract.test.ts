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

pass("monthly overview is manager gated and club scoped", () => {
  const page = source("app/dashboard/coaches/work-hours/monthly/page.tsx");
  const actions = source(
    "app/dashboard/coaches/_lib/coach-work-hours-monthly-actions.ts"
  );
  const layout = source("app/dashboard/coaches/layout.tsx");
  const coachesPage = source("app/dashboard/coaches/page.tsx");

  assert.match(page, /Monthly Work Hours Overview|copy.title/);
  assert.match(layout, /ManagerOnlyGate/);
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /getMembersAuthClient/);
  assert.doesNotMatch(actions, /getMembersAdminClient/);
  assert.match(actions, /\.eq\("club_id", clubId\)/);
  assert.match(actions, /get_coach_work_club_timezone/);
  assert.match(actions, /loadPagedRows/);
  assert.match(actions, /\.range\(from, to\)/);
  assert.match(actions, /from\("training_sessions"\)/);
  assert.match(actions, /\.order\("session_date"/);
  assert.match(actions, /PAGE_SIZE = 500/);
  assert.match(coachesPage, /\/dashboard\/coaches\/work-hours\/monthly/);
  assert.match(coachesPage, /Work Hours/);
});

pass("C4b does not add approval payroll or compensation writes", () => {
  const actions = source(
    "app/dashboard/coaches/_lib/coach-work-hours-monthly-actions.ts"
  );
  const overview = source(
    "app/dashboard/coaches/_components/CoachMonthlyWorkHoursOverview.tsx"
  );
  assert.doesNotMatch(actions, /approve_coach_work_record|reject_coach_work_record/);
  assert.doesNotMatch(actions, /insert\(|update\(|delete\(/);
  assert.doesNotMatch(overview, /compensation rate|payroll|Stripe|invoice/i);
  assert.match(overview, /\/dashboard\/coaches\/work-hours/);
  assert.match(overview, /approvedNotPayable/);
});

pass("C4a review attendance and close training stay in place", () => {
  const reviewPage = source("app/dashboard/coaches/work-hours/page.tsx");
  const reviewActions = source(
    "app/dashboard/coaches/_lib/coach-work-hours-actions.ts"
  );
  const attendance = source(
    "app/dashboard/training-sessions/_components/SessionAttendancePanel.tsx"
  );
  const sessionActions = source("app/dashboard/training-sessions/_lib/actions.ts");
  const migration = source(
    "supabase/migrations/20261229010000_coaches_staff_c4a_work_hours_v1.sql"
  );

  assert.match(reviewPage, /CoachWorkReviewPanel/);
  assert.match(reviewActions, /approve_coach_work_record/);
  assert.match(reviewActions, /A person cannot approve|canApproveWorkRecord/);
  assert.match(attendance, /Close Training/);
  assert.match(sessionActions, /close_training_session_attendance/);
  assert.match(sessionActions, /save_training_session_attendance/);
  assert.match(migration, /coach_work_start_from_present/);
  assert.match(migration, /A person cannot approve work they submitted/);
});
