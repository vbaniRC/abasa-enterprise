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

pass("monthly compensation preview is manager gated and club scoped", () => {
  const page = source("app/dashboard/coaches/compensation/monthly/page.tsx");
  const detail = source(
    "app/dashboard/coaches/compensation/monthly/[coachId]/page.tsx"
  );
  const actions = source(
    "app/dashboard/coaches/_lib/coach-compensation-preview-actions.ts"
  );
  const layout = source("app/dashboard/coaches/layout.tsx");
  const overview = source(
    "app/dashboard/coaches/_components/CoachCompensationOverview.tsx"
  );

  assert.match(page, /Monthly Compensation Preview|copy.title/);
  assert.match(detail, /CoachMonthlyCompensationDetail/);
  assert.match(detail, /compensationPreviewHref/);
  assert.match(detail, /parseCompensationPreviewFilters/);
  assert.match(detail, /detailPage/);
  assert.match(detail, /overviewFilters/);
  assert.doesNotMatch(
    detail,
    /backHref="\/dashboard\/coaches\/compensation\/monthly"/
  );
  assert.match(layout, /ManagerOnlyGate/);
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /getMembersAuthClient/);
  assert.doesNotMatch(actions, /getMembersAdminClient/);
  assert.match(actions, /\.eq\("club_id", clubId\)/);
  assert.match(actions, /loadPagedRows/);
  assert.match(actions, /\.range\(from, to\)/);
  assert.match(actions, /PAGE_SIZE = 500/);
  assert.match(actions, /status, cancelled_at/);
  assert.match(overview, /\/dashboard\/coaches\/compensation\/monthly/);
});

pass("C5b preview does not persist obligations or change earlier phases", () => {
  const actions = source(
    "app/dashboard/coaches/_lib/coach-compensation-preview-actions.ts"
  );
  const engine = source(
    "app/dashboard/coaches/_lib/coach-compensation-preview.ts"
  );
  const c5aActions = source(
    "app/dashboard/coaches/_lib/coach-compensation-actions.ts"
  );
  const c4b = source(
    "app/dashboard/coaches/_lib/coach-work-hours-monthly-actions.ts"
  );
  const c4a = source("app/dashboard/coaches/_lib/coach-work-hours-actions.ts");
  const payments = source("app/dashboard/payments/_lib/money.ts");

  assert.match(engine, /roundHalfAwayFromZero/);
  assert.match(engine, /reportingDate/);
  assert.doesNotMatch(actions, /\.insert\(|\.update\(|\.delete\(|\.upsert\(/);
  assert.doesNotMatch(actions, /membership_payments|writes_enabled|Stripe|invoice/i);
  assert.doesNotMatch(engine, /membership_payments|writes_enabled|Stripe/i);
  assert.doesNotMatch(engine, /create_coach_compensation|approve_coach/);
  assert.doesNotMatch(c5aActions, /calculateMonthlyCompensationPreview/);
  assert.doesNotMatch(c4b, /coach_compensation/);
  assert.doesNotMatch(c4a, /coach_compensation/);
  assert.match(payments, /divideRoundHalfAwayFromZero/);
});

pass("C5b calculation stays out of React components", () => {
  const overview = source(
    "app/dashboard/coaches/_components/CoachMonthlyCompensationPreview.tsx"
  );
  const detail = source(
    "app/dashboard/coaches/_components/CoachMonthlyCompensationDetail.tsx"
  );
  assert.doesNotMatch(overview, /durationMinutes \*|monthlyAmountMinor \*/);
  assert.doesNotMatch(detail, /durationMinutes \*|monthlyAmountMinor \*/);
  assert.match(overview, /previewNote/);
});
