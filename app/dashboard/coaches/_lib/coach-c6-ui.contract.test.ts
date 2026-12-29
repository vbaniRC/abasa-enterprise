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

pass("C6 reports are manager gated, club scoped, and read-only", () => {
  const page = source("app/dashboard/coaches/reports/page.tsx");
  const route = source("app/dashboard/coaches/reports/export/route.ts");
  const actions = source("app/dashboard/coaches/_lib/coach-reports-actions.ts");
  const layout = source("app/dashboard/coaches/layout.tsx");
  const coachesPage = source("app/dashboard/coaches/page.tsx");
  const panel = source("app/dashboard/coaches/_components/CoachReportsPanel.tsx");

  assert.match(page, /Coaches & Staff Reports|copy.title/);
  assert.match(layout, /ManagerOnlyGate/);
  assert.match(coachesPage, /\/dashboard\/coaches\/reports/);
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /getMembersAuthClient/);
  assert.doesNotMatch(actions, /getMembersAdminClient/);
  assert.match(actions, /\.eq\("club_id", clubId\)/);
  assert.match(actions, /calculateCoachCompensationPreview/);
  assert.match(actions, /aggregateMonthlyWorkHours|buildWorkHoursReport/);
  assert.match(actions, /Coach filter is not in this club/);
  const reports = source("app/dashboard/coaches/_lib/coach-reports.ts");
  assert.match(reports, /localTimeFromInstant/);
  assert.doesNotMatch(reports, /sliceTimeHm\(record\.startedAt\)/);
  assert.doesNotMatch(actions, /generate_coach_compensation_draft/);
  assert.doesNotMatch(actions, /approve_coach_compensation_draft/);
  assert.doesNotMatch(actions, /\.insert\(/);
  assert.doesNotMatch(actions, /\.update\(/);
  assert.doesNotMatch(actions, /\.delete\(/);
  assert.match(route, /allowsClubManagerAccess/);
  assert.match(route, /Cache-Control/);
  assert.match(route, /private, no-store/);
  assert.match(route, /application\/pdf/);
  assert.match(panel, /copy.exportPdf/);
  assert.match(panel, /copy.exportExcel/);
  assert.match(panel, /disabled=\{busy !== null\}/);
  assert.match(panel, /individual-work-hours/);
  assert.match(panel, /props\.coaches\[0\]/);
  assert.match(panel, /redirect: "manual"/);
  assert.match(panel, /application\/pdf/);
  assert.match(route, /status: 401/);
  assert.match(actions, /COACH_REPORT_EXPORT_ROW_LIMIT/);
  assert.match(actions, /peek/);
});

pass("C6 does not add a migration or change payment write gates", () => {
  const actions = source("app/dashboard/coaches/_lib/coach-reports-actions.ts");
  const reports = source("app/dashboard/coaches/_lib/coach-reports.ts");
  assert.doesNotMatch(actions, /membership_payments/);
  assert.doesNotMatch(reports, /membership_payments/);
  assert.match(reports, /calculateCoachCompensationPreview|C5b/);
  assert.match(reports, /snapshotTotalMinor/);
});
