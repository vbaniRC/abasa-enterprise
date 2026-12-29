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

pass("compensation pages are manager gated and club scoped", () => {
  const page = source("app/dashboard/coaches/compensation/page.tsx");
  const detail = source("app/dashboard/coaches/compensation/[coachId]/page.tsx");
  const actions = source("app/dashboard/coaches/_lib/coach-compensation-actions.ts");
  const layout = source("app/dashboard/coaches/layout.tsx");
  const coachesPage = source("app/dashboard/coaches/page.tsx");

  assert.match(page, /CoachCompensationOverview/);
  assert.match(detail, /CoachCompensationDetail/);
  assert.match(layout, /ManagerOnlyGate/);
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /getMembersAuthClient/);
  assert.doesNotMatch(actions, /getMembersAdminClient/);
  assert.match(actions, /\.eq\("club_id", clubId\)/);
  assert.match(actions, /create_coach_compensation_agreement/);
  assert.match(actions, /end_coach_compensation_agreement/);
  assert.match(actions, /void_scheduled_coach_compensation_agreement/);
  assert.match(actions, /QUERY_PAGE = 500/);
  assert.match(coachesPage, /\/dashboard\/coaches\/compensation/);
  assert.match(coachesPage, /Compensation/);
});

pass("C5a stores rates and does not calculate or pay compensation", () => {
  const actions = source("app/dashboard/coaches/_lib/coach-compensation-actions.ts");
  const form = source("app/dashboard/coaches/_components/CoachCompensationForm.tsx");
  const domain = source("app/dashboard/coaches/_lib/coach-compensation.ts");
  const migration = source(
    "supabase/migrations/20261229120000_coaches_staff_c5a_compensation_v1.sql"
  );

  assert.match(domain, /parseDecimalToMinor/);
  assert.doesNotMatch(actions, /coach_work_records|amount_minor \*|calculateCompensation/);
  assert.doesNotMatch(actions, /membership_payments|writes_enabled|Stripe|invoice/i);
  assert.doesNotMatch(form, /payroll|Stripe|invoice/i);
  assert.match(form, /confirmCreate/);
  assert.match(form, /disabled=\{pending\}/);
  assert.match(form, /scheduledAgreements\.map/);
  assert.match(migration, /coach_compensation_agreements_no_overlap/);
  assert.match(migration, /for update/);
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = ''/);
  assert.doesNotMatch(migration, /membership_payments_writes_enabled/);
  assert.doesNotMatch(migration, /update public.coaches/);
});

pass("C4a and C4b work-hour behavior stays in place", () => {
  const reviewActions = source(
    "app/dashboard/coaches/_lib/coach-work-hours-actions.ts"
  );
  const monthly = source(
    "app/dashboard/coaches/_lib/coach-work-hours-monthly-actions.ts"
  );
  const monthlyLib = source(
    "app/dashboard/coaches/_lib/coach-work-hours-monthly.ts"
  );
  const attendance = source(
    "app/dashboard/training-sessions/_components/SessionAttendancePanel.tsx"
  );

  assert.match(reviewActions, /approve_coach_work_record/);
  assert.match(monthly, /loadPagedRows/);
  assert.match(monthlyLib, /session_date|reportingDate|sessionDate/);
  assert.match(attendance, /Close Training/);
  assert.doesNotMatch(reviewActions, /coach_compensation/);
  assert.doesNotMatch(monthly, /coach_compensation/);
});
