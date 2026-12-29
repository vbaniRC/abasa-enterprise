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

pass("C7b license UI is manager gated and does not change training or finance", () => {
  const page = source("app/dashboard/coaches/licenses/page.tsx");
  const profile = source("app/dashboard/coaches/[id]/page.tsx");
  const directory = source("app/dashboard/coaches/page.tsx");
  const actions = source("app/dashboard/coaches/_lib/coach-licenses-actions.ts");
  const detail = source("app/dashboard/coaches/_components/CoachLicenseDetail.tsx");

  assert.match(directory, /\/dashboard\/coaches\/licenses/);
  assert.match(page, /Add License|copy.add/);
  assert.match(page, /CoachLicenseOverview/);
  assert.match(profile, /CoachProfileLicenses/);
  assert.match(source("app/dashboard/coaches/_components/CoachProfileLicenses.tsx"), /Attached documents/);
  assert.match(source("app/dashboard/coaches/_components/CoachLicenseOverview.tsx"), /Previous/);
  assert.match(detail, /Add Renewal/);
  assert.match(detail, /Attach document/);
  assert.match(detail, /form\.reset\(\)/);
  assert.match(detail, /attaching\.current/);
  assert.match(detail, /View Document/);
  assert.match(detail, /Download Document/);
  assert.match(detail, /License history/);
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /getMembersAuthClient/);
  assert.match(actions, /createSignedUrl/);
  assert.match(actions, /download:/);
  assert.match(source("next.config.js"), /12mb/);
  assert.match(source("app/dashboard/coaches/_components/CoachLicenseForm.tsx"), /savedLicenseId/);
  assert.match(actions, /\.remove\(/);
  assert.match(actions, /COACH_LICENSE_SIGNED_URL_TTL_SECONDS/);
  assert.doesNotMatch(actions, /getPublicUrl/);
  assert.doesNotMatch(actions, /member-photos/);
  assert.doesNotMatch(actions, /assign_training_session_substitute/);
  assert.doesNotMatch(actions, /membership_payments/);
});

pass("C7b migration keeps a private document bucket and append-only audit", () => {
  const migration = source(
    "supabase/migrations/20261229180000_coaches_staff_c7b_licenses_v1.sql"
  );
  assert.match(migration, /coach_licenses/);
  assert.match(migration, /coach_license_documents/);
  assert.match(migration, /coach_license_audit/);
  assert.match(migration, /License audit history is append-only/);
  assert.match(migration, /coach-license-documents/);
  assert.match(migration, /public = false/);
  assert.match(migration, /coach_license_documents_select_managers/);
  assert.match(migration, /can_manage_club/);
  assert.match(migration, /predecessor_license_id/);
  assert.doesNotMatch(migration, /create bucket/i);
  assert.doesNotMatch(migration, /bucket_id = 'member-photos'/);
  assert.doesNotMatch(migration, /bucket_id = 'club-logos'/);
  assert.match(migration, /insert into storage\.buckets/);
  assert.doesNotMatch(migration, /assign_training_session_substitute/);
  assert.doesNotMatch(migration, /coach_work_records/);
  assert.doesNotMatch(migration, /membership_payments/);
  assert.doesNotMatch(migration, /coach_compensation/);
});

pass("C7b does not modify substitution or attendance authorization", () => {
  const substitutions = source(
    "supabase/migrations/20261229160000_coaches_staff_c7a_substitutions_v1.sql"
  );
  const licenses = source(
    "supabase/migrations/20261229180000_coaches_staff_c7b_licenses_v1.sql"
  );
  assert.match(substitutions, /can_record_attendance/);
  assert.doesNotMatch(licenses, /can_record_attendance/);
  assert.doesNotMatch(licenses, /coach_work_actor_coach_id/);
});
