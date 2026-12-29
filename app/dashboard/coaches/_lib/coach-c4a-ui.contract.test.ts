import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("coach-facing work hours routes and forms are removed", () => {
  assert.equal(existsSync(resolve("app/dashboard/my-work-hours/page.tsx")), false);
  assert.equal(existsSync(resolve("app/dashboard/my-work-hours/layout.tsx")), false);
  assert.equal(
    existsSync(resolve("app/dashboard/coaches/_components/CoachWorkHoursPanel.tsx")),
    false
  );
  assert.equal(
    existsSync(resolve("app/dashboard/coaches/_components/CoachWorkRecordDialog.tsx")),
    false
  );
  const profile = source("app/dashboard/coaches/[id]/page.tsx");
  const authz = source("app/dashboard/_lib/authz-shared.ts");
  const sidebar = source("components/Sidebar.tsx");
  assert.doesNotMatch(profile, /CoachWorkHoursPanel|Work Hours|getCoachProfileWorkHours/);
  assert.doesNotMatch(authz, /my-work-hours/);
  assert.doesNotMatch(sidebar, /my-work-hours|My Work Hours/);
});

pass("attendance records work automatically and does not show work timestamps to coaches", () => {
  const panel = source(
    "app/dashboard/training-sessions/_components/SessionAttendancePanel.tsx"
  );
  const coachPage = source("app/dashboard/my-training-sessions/[id]/page.tsx");
  const actions = source("app/dashboard/training-sessions/_lib/actions.ts");
  assert.match(panel, /Close Training/);
  assert.match(panel, /closeTrainingSessionAttendanceAction/);
  assert.doesNotMatch(panel, /started_at|duration_minutes|work hours/i);
  assert.doesNotMatch(coachPage, /started_at|duration_minutes|Work Hours/);
  assert.match(actions, /requireAttendanceRecorder/);
  assert.match(actions, /close_training_session_attendance/);
  assert.match(actions, /save_training_session_attendance/);
  assert.doesNotMatch(actions, /started_at|duration_minutes/);
});

pass("manager review distinguishes measured time from approved time", () => {
  const page = source("app/dashboard/coaches/work-hours/page.tsx");
  const panel = source(
    "app/dashboard/coaches/_components/CoachWorkReviewPanel.tsx"
  );
  assert.match(page, /CoachWorkReviewPanel/);
  assert.match(panel, /copy.confirmApprove/);
  assert.match(panel, /copy.rejectionReason/);
  assert.match(panel, /copy.selfApprovalBlocked/);
  assert.match(panel, /copy.measuredTime/);
  assert.match(panel, /copy.approvedTime/);
  assert.match(panel, /copy.correctionReason/);
  assert.match(panel, /copy.auditHistory/);
  assert.match(panel, /Save correction/);
  assert.match(panel, /record.status === "draft" && record.attendanceClosed === true/);
});

pass("C4a writes use authenticated RPCs and coaches cannot read work records", () => {
  const actions = source(
    "app/dashboard/coaches/_lib/coach-work-hours-actions.ts"
  );
  const migration = source(
    "supabase/migrations/20261229010000_coaches_staff_c4a_work_hours_v1.sql"
  );
  assert.match(actions, /getMembersAuthClient/);
  assert.doesNotMatch(actions, /getMembersAdminClient/);
  assert.doesNotMatch(actions, /from\("club_financial_settings"\)/);
  assert.doesNotMatch(actions, /getOwnCoachWorkHours|saveCoachWorkDraftAction/);
  assert.match(actions, /get_coach_work_club_timezone/);
  assert.match(actions, /approve_coach_work_record/);
  assert.match(actions, /correct_approved_coach_work_record/);
  assert.match(actions, /\.eq\("status", "submitted"\)/);
  assert.match(actions, /\.in\("status", \["draft", "approved", "rejected"\]\)/);
  assert.match(migration, /security definer/i);
  assert.doesNotMatch(migration, /create policy coaches_select_own_linked/);
  assert.match(migration, /return v_is_manager;/);
  assert.match(migration, /coach_work_start_from_present/);
  assert.match(migration, /close_training_session_attendance/);
  assert.match(migration, /revoke all on function public.save_coach_work_draft/);
  assert.match(migration, /A person cannot approve work they submitted/);
  assert.match(migration, /coach_work_records_coach_session_uidx/);
  assert.match(migration, /enable row level security/);
  assert.doesNotMatch(migration, /grant insert on table public.coach_work_records to authenticated/);
});

pass("C1-C3c coach surfaces remain in place", () => {
  assert.match(source("app/dashboard/coaches/page.tsx"), /CoachesDirectoryList/);
  assert.match(
    source("app/dashboard/coaches/[id]/page.tsx"),
    /CoachIdentityPanel/
  );
  assert.match(
    source("app/dashboard/coaches/_components/CoachIdentityPanel.tsx"),
    /Change Login Role to Coach/
  );
  assert.match(
    source("app/dashboard/my-training-sessions/layout.tsx"),
    /CoachOnlyGate/
  );
});
