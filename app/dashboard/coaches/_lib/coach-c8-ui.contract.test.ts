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

pass("C8 settings are manager gated and club scoped", () => {
  const page = source("app/dashboard/settings/terminology/page.tsx");
  const form = source("app/dashboard/settings/_components/OrganizationTerminologyForm.tsx");
  const actions = source("app/dashboard/settings/_lib/terminology-actions.ts");
  const layout = source("app/dashboard/settings/layout.tsx");
  const settings = source("app/dashboard/settings/page.tsx");
  const migration = source(
    "supabase/migrations/20261229220000_coaches_staff_c8_terminology_v1.sql"
  );

  assert.match(layout, /ManagerOnlyGate/);
  assert.match(settings, /\/dashboard\/settings\/terminology/);
  assert.match(page, /Organization Terminology/);
  assert.match(form, /Staff terminology/);
  assert.match(form, /Choose the terminology your organization uses/);
  assert.match(form, /Restore Default/);
  assert.match(form, /Save/);
  assert.match(form, /Cancel/);
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /save_club_coach_terminology/);
  assert.match(actions, /getMembersAuthClient/);
  assert.doesNotMatch(actions, /getMembersAdminClient/);
  assert.doesNotMatch(actions, /p_club_id/);
  assert.match(migration, /coach_terminology/);
  assert.match(migration, /private.can_manage_club/);
  assert.match(migration, /private.current_profile_club_id/);
  assert.match(migration, /club_organization_settings_select_own_club/);
  assert.doesNotMatch(migration, /alter table public.coaches/);
  assert.doesNotMatch(migration, /membership_payments/);
  assert.doesNotMatch(migration, /club_financial_settings/);
});

pass("C8 presentation uses the centralized resolver", () => {
  const resolver = source("app/dashboard/coaches/_lib/coach-terminology.ts");
  const layout = source("app/dashboard/layout.tsx");
  const sidebar = source("components/Sidebar.tsx");
  const directory = source("app/dashboard/coaches/page.tsx");
  const availability = source("app/dashboard/coaches/availability/page.tsx");
  const licenses = source("app/dashboard/coaches/licenses/page.tsx");
  const compensation = source("app/dashboard/coaches/compensation/page.tsx");
  const reports = source("app/dashboard/coaches/reports/page.tsx");
  const exportRoute = source("app/dashboard/coaches/reports/export/route.ts");

  assert.match(resolver, /resolveCoachTerminology/);
  assert.match(resolver, /leader/);
  assert.match(resolver, /instructor/);
  assert.match(resolver, /mentor/);
  assert.match(resolver, /teacher/);
  assert.match(resolver, /trainer/);
  assert.match(layout, /loadClubCoachTerminology/);
  assert.match(layout, /CoachTerminologyProvider/);
  assert.match(sidebar, /coachesLabel/);
  assert.match(directory, /staff\.nav/);
  assert.match(availability, /coachAvailabilityMessages\("en", terminology\)/);
  assert.match(licenses, /coachLicenseMessages\("en", terminology\)/);
  assert.match(compensation, /coachCompensationMessages\("en", terminology\)/);
  assert.match(reports, /coachReportMessages\("en", terminology\)/);
  assert.match(exportRoute, /loadClubCoachTerminology/);
});

pass("C8 does not rename internal Coach roles or payment gates", () => {
  const identity = source("app/dashboard/coaches/_lib/coach-identity.ts");
  const authz = source("app/dashboard/_lib/authz-shared.ts");
  const payments = source("supabase/migrations/20261225120000_membership_payments_v1.sql");
  assert.match(identity, /role === "coach"/);
  assert.match(authz, /coach/);
  assert.match(payments, /membership_payments/);
  assert.doesNotMatch(identity, /coach_terminology/);
});
