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

pass("monthly compensation approval is manager gated and club scoped", () => {
  const page = source("app/dashboard/coaches/compensation/approval/page.tsx");
  const detail = source("app/dashboard/coaches/compensation/approval/[recordId]/page.tsx");
  const actions = source("app/dashboard/coaches/_lib/coach-compensation-approval-actions.ts");
  const layout = source("app/dashboard/coaches/layout.tsx");
  const overview = source("app/dashboard/coaches/_components/CoachCompensationOverview.tsx");

  assert.match(page, /Monthly Compensation Approval|copy.title/);
  assert.match(detail, /CoachMonthlyCompensationApprovalDetail/);
  assert.match(layout, /ManagerOnlyGate/);
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /getMembersAuthClient/);
  assert.doesNotMatch(actions, /getMembersAdminClient/);
  assert.match(actions, /\.eq\("club_id", clubId\)/);
  assert.match(actions, /evaluateDraftEligibility/);
  assert.match(actions, /generate_coach_compensation_draft/);
  assert.doesNotMatch(actions, /p_total_minor: input/);
  assert.match(overview, /\/dashboard\/coaches\/compensation\/approval/);
  const list = source("app/dashboard/coaches/_components/CoachMonthlyCompensationApproval.tsx");
  assert.match(list, /amountLabel\(row\.draftMinor, row\.draftCurrency\)/);
  assert.match(list, /amountLabel\(row\.approvedMinor, row\.approvedCurrency\)/);
});

pass("C5c does not trust browser amounts or pay compensation", () => {
  const actions = source("app/dashboard/coaches/_lib/coach-compensation-approval-actions.ts");
  const engine = source("app/dashboard/coaches/_lib/coach-compensation-approval.ts");
  const migration = source(
    "supabase/migrations/20261229140000_coaches_staff_c5c_compensation_approval_v1.sql"
  );
  const preview = source("app/dashboard/coaches/_lib/coach-compensation-preview.ts");
  const payments = source("app/dashboard/payments/_lib/money.ts");

  assert.match(engine, /calculateCoachCompensationPreview/);
  assert.match(engine, /c5b-monthly-compensation-preview/);
  assert.doesNotMatch(actions, /membership_payments|writes_enabled|Stripe|invoice/i);
  assert.doesNotMatch(migration, /membership_payments|writes_enabled/i);
  assert.match(migration, /self_approval/);
  assert.match(migration, /Independent approval is required/);
  assert.match(migration, /coach_compensation_records_one_draft_idx/);
  assert.match(migration, /coach_compensation_record_authoritative_amount/);
  assert.match(migration, /amount_mismatch/);
  assert.match(migration, /extensions\.digest/);
  assert.match(migration, /public\.digest/);
  assert.match(migration, /append-only/);
  assert.match(migration, /Compensation snapshot values are immutable/);
  assert.match(migration, /security definer/);
  assert.match(migration, /set search_path = ''/);
  assert.doesNotMatch(preview, /coach_compensation_records/);
  assert.match(payments, /divideRoundHalfAwayFromZero/);
});

pass("C5b preview remains read-only", () => {
  const previewActions = source(
    "app/dashboard/coaches/_lib/coach-compensation-preview-actions.ts"
  );
  assert.doesNotMatch(previewActions, /\.insert\(|\.update\(|\.delete\(|\.upsert\(/);
  assert.doesNotMatch(previewActions, /generate_coach_compensation_draft/);
});
