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

pass("coach profile includes a compact Work Hours section", () => {
  const page = source("app/dashboard/coaches/[id]/page.tsx");
  const panel = source(
    "app/dashboard/coaches/_components/CoachWorkHoursPanel.tsx"
  );
  const dialog = source(
    "app/dashboard/coaches/_components/CoachWorkRecordDialog.tsx"
  );
  assert.match(page, /CoachWorkHoursPanel/);
  assert.match(page, /workCopy.workHours/);
  assert.match(panel, /md:hidden/);
  assert.match(panel, /copy.recordWork/);
  assert.match(panel, /copy.recentEntries/);
  assert.match(dialog, /copy.saveDraft/);
  assert.match(dialog, /copy.submitForApproval/);
  assert.match(dialog, /copy.actualStart/);
  assert.match(dialog, /copy.actualEnd/);
  assert.match(dialog, /durationMinutesFromLocalRange/);
  assert.match(panel, /setBusy\(true\)/);
  assert.match(panel, /result.record\?\.id/);
  assert.match(panel, /clearCorrection/);
});

pass("coaches can record their own work outside the manager profile", () => {
  const layout = source("app/dashboard/my-work-hours/layout.tsx");
  const page = source("app/dashboard/my-work-hours/page.tsx");
  const authz = source("app/dashboard/_lib/authz-shared.ts");
  assert.match(layout, /CoachOnlyGate/);
  assert.match(page, /getOwnCoachWorkHours/);
  assert.match(authz, /my-work-hours/);
});

pass("manager review requires confirmation and a rejection reason", () => {
  const page = source("app/dashboard/coaches/work-hours/page.tsx");
  const panel = source(
    "app/dashboard/coaches/_components/CoachWorkReviewPanel.tsx"
  );
  assert.match(page, /CoachWorkReviewPanel/);
  assert.match(panel, /copy.confirmApprove/);
  assert.match(panel, /copy.rejectionReason/);
  assert.match(panel, /copy.selfApprovalBlocked/);
});

pass("C4a writes use authenticated RPCs and do not trust client approval fields", () => {
  const actions = source(
    "app/dashboard/coaches/_lib/coach-work-hours-actions.ts"
  );
  const migration = source(
    "supabase/migrations/20261229010000_coaches_staff_c4a_work_hours_v1.sql"
  );
  assert.match(actions, /getMembersAuthClient/);
  assert.doesNotMatch(actions, /getMembersAdminClient/);
  assert.doesNotMatch(actions, /from\("club_financial_settings"\)/);
  const ownLoader = actions.slice(
    actions.indexOf("export async function getOwnCoachWorkHours"),
    actions.indexOf("export async function getClubSubmittedWorkHours")
  );
  assert.doesNotMatch(ownLoader, /from\("coaches"\)/);
  assert.match(ownLoader, /resolveLinkedCoachId/);
  assert.match(actions, /rpc\("get_own_coach_work_identity"\)/);
  assert.match(actions, /get_coach_work_club_timezone/);
  assert.match(actions, /get_own_coach_work_identity/);
  assert.match(actions, /save_coach_work_draft/);
  assert.match(actions, /approve_coach_work_record/);
  assert.match(migration, /security definer/i);
  assert.doesNotMatch(migration, /create policy coaches_select_own_linked/);
  assert.match(migration, /get_own_coach_work_identity/);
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
