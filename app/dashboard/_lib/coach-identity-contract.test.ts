import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const migration = readFileSync(
  resolve(
    "supabase/migrations/20261211160000_coach_identity_session_assignment_v1.sql"
  ),
  "utf8"
);

const schema = readFileSync(resolve("schema.sql"), "utf8");

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("migration is transactional", () => {
  assert.match(migration, /^begin;/m);
  assert.match(migration, /^commit;/m);
  const after = migration.split(/^commit;/m)[1] ?? "";
  assert.equal(after.trim(), "");
});

pass("adds optional coaches.profile_id bridge", () => {
  assert.match(migration, /add column if not exists profile_id uuid/);
  assert.match(migration, /idx_coaches_profile_id_unique/);
  assert.match(schema, /profile_id uuid references public\.profiles\(id\)/);
});

pass("creates training_session_coaches history table", () => {
  assert.match(migration, /create table if not exists public\.training_session_coaches/);
  assert.match(migration, /idx_training_session_coaches_active_unique/);
  assert.match(
    migration,
    /where revoked_at is null and profile_id is not null/
  );
});

pass("enforces session club composite FK", () => {
  assert.match(migration, /idx_training_sessions_id_club_unique/);
  assert.match(
    migration,
    /foreign key \(session_id, club_id\)\s+references public\.training_sessions \(id, club_id\)/
  );
});

pass("assignment RPCs are manager JWT SECURITY DEFINER", () => {
  assert.match(migration, /create or replace function public\.assign_training_session_coach/);
  assert.match(migration, /create or replace function public\.revoke_training_session_coach/);
  assert.match(migration, /create or replace function public\.link_hr_coach_profile/);
  assert.match(migration, /for update/);
  assert.match(migration, /self_assignment/);
  assert.match(migration, /duplicate_active/);
});

pass("save attendance authorises after session lock", () => {
  const save = migration.match(
    /create or replace function public\.save_training_session_attendance[\s\S]*?\$\$;/
  );
  assert.ok(save);
  const body = save[0];
  const sessionLockPos = body.search(
    /from public\.training_sessions as ts[\s\S]*?for update;/
  );
  const authPos = body.indexOf("can_record_attendance");
  assert.ok(sessionLockPos > 0 && authPos > sessionLockPos);
});

pass("save lock order is Session then Profile then HR then auth", () => {
  const save = migration.match(
    /create or replace function public\.save_training_session_attendance[\s\S]*?\$\$;/
  );
  assert.ok(save);
  const body = save[0];
  const sessionLock = body.search(
    /from public\.training_sessions as ts[\s\S]*?for update;/
  );
  const profileLock = body.search(
    /from public\.profiles as p[\s\S]*?for no key update;/
  );
  const hrLock = body.search(
    /from public\.coaches as c[\s\S]*?for no key update;/
  );
  const authPos = body.indexOf("can_record_attendance");
  const firstMutation = body.search(
    /insert into public\.training_session_attendance|delete from public\.training_session_attendance/
  );
  assert.ok(sessionLock > 0, "session lock present");
  assert.ok(profileLock > sessionLock, "profile lock after session");
  assert.ok(hrLock > profileLock, "hr lock after profile");
  assert.ok(authPos > hrLock, "auth after all locks");
  assert.ok(firstMutation > authPos, "no attendance mutation before auth");
  assert.match(body, /profile_missing/);
  assert.match(body, /club_mismatch/);
  assert.match(body, /inconsistent_hr_link/);
  assert.match(body, /Authoritative Club after Profile lock/);
  assert.doesNotMatch(body, /for key share/i);
});

pass("schema save rpc mirrors concurrency lock order", () => {
  const save = schema.match(
    /create or replace function public\.save_training_session_attendance[\s\S]*?\$\$;/
  );
  assert.ok(save);
  const body = save[0];
  const sessionLock = body.search(
    /from public\.training_sessions as ts[\s\S]*?for update;/
  );
  const profileLock = body.search(
    /from public\.profiles as p[\s\S]*?for no key update;/
  );
  const hrLock = body.search(
    /from public\.coaches as c[\s\S]*?for no key update;/
  );
  const authPos = body.indexOf("can_record_attendance");
  assert.ok(sessionLock > 0 && profileLock > sessionLock);
  assert.ok(hrLock > profileLock && authPos > hrLock);
  assert.match(body, /club_mismatch/);
  assert.match(body, /inconsistent_hr_link/);
});

pass("helper denies cross-club HR linkage", () => {
  assert.match(
    migration,
    /Cross-Club HR linkage is a security error/
  );
  assert.match(schema, /Cross-Club HR linkage is a security error/);
});

pass("assign and revoke remain session-first without profile lock inversion", () => {
  const assign = migration.match(
    /create or replace function public\.assign_training_session_coach[\s\S]*?\$\$;/
  );
  const revoke = migration.match(
    /create or replace function public\.revoke_training_session_coach[\s\S]*?\$\$;/
  );
  assert.ok(assign && revoke);
  assert.match(assign[0], /for update/);
  assert.match(revoke[0], /for update/);
  assert.doesNotMatch(assign[0], /for no key update/);
  assert.doesNotMatch(revoke[0], /for no key update/);
});

pass("extends can_record_attendance with assigned coach helper", () => {
  assert.match(
    migration,
    /create or replace function private\.has_active_session_coach_assignment/
  );
  assert.match(
    migration,
    /has_active_session_coach_assignment\(p_session_id\)/
  );
  assert.doesNotMatch(migration, /using \(true\)/);
});

pass("assignment RLS is select-only for authenticated", () => {
  assert.match(
    migration,
    /create policy "training_session_coaches_select_managers"/
  );
  assert.match(
    migration,
    /create policy "training_session_coaches_select_own"/
  );
  assert.match(
    migration,
    /revoke all on table public\.training_session_coaches from authenticated/
  );
  assert.match(
    migration,
    /grant select on table public\.training_session_coaches to authenticated/
  );
});

pass("session and attendance select allow assigned coaches", () => {
  assert.match(
    migration,
    /training_sessions_select_managers_or_assigned_coaches/
  );
  assert.match(
    migration,
    /training_session_attendance_select_managers_or_assigned_coaches/
  );
});

pass("narrow roster attendance RPC exists", () => {
  assert.match(
    migration,
    /create or replace function public\.get_assigned_session_roster_attendance/
  );
  assert.match(migration, /m\.first_name/);
  assert.match(migration, /m\.last_name/);
  assert.match(migration, /m\.photo_path/);
  assert.doesNotMatch(migration, /m\.email/);
  assert.doesNotMatch(migration, /m\.phone/);
});

pass("no business-data DML in migration", () => {
  // Allow INSERT/UPDATE inside SECURITY DEFINER function bodies; forbid top-level seed DML.
  const withoutBodies = migration.replace(/\$\$[\s\S]*?\$\$/g, "$$$$");
  assert.doesNotMatch(withoutBodies, /^\s*insert into/im);
  assert.doesNotMatch(
    withoutBodies,
    /^\s*update public\.(profiles|coaches|training_sessions|training_session_attendance)\b/im
  );
  assert.doesNotMatch(withoutBodies, /^\s*delete from/im);
});

pass("profile deletion revokes active assignments", () => {
  assert.match(
    migration,
    /revoke_active_session_coach_assignments_for_profile/
  );
  assert.match(migration, /before delete on public\.profiles/);
});

pass("inactive HR unlink/delete revokes active assignments", () => {
  assert.match(
    migration,
    /create or replace function private\.revoke_assignments_on_inactive_hr_unlink/
  );
  assert.match(migration, /trg_coaches_revoke_on_inactive_hr_unlink/);
  assert.match(migration, /trg_coaches_revoke_on_inactive_hr_delete/);
  assert.match(migration, /before update of profile_id on public\.coaches/);
  assert.match(migration, /before delete on public\.coaches/);
  assert.match(
    migration,
    /old\.profile_id is null or old\.active is true/
  );
  assert.match(
    migration,
    /new\.profile_id is not distinct from old\.profile_id/
  );
  assert.match(
    migration,
    /where tsc\.profile_id = v_profile_id\s+and tsc\.revoked_at is null/
  );
  assert.match(
    migration,
    /revoke all on function private\.revoke_assignments_on_inactive_hr_unlink\(\) from public/
  );
  assert.doesNotMatch(
    migration,
    /grant execute on function private\.revoke_assignments_on_inactive_hr_unlink/
  );
  // No Session lock inside HR unlink trigger (avoids Save lock-order inversion).
  const fn = migration.match(
    /create or replace function private\.revoke_assignments_on_inactive_hr_unlink[\s\S]*?\$\$;/
  );
  assert.ok(fn);
  assert.doesNotMatch(fn[0], /training_sessions/);
  assert.doesNotMatch(fn[0], /for update/i);
  assert.match(schema, /revoke_assignments_on_inactive_hr_unlink/);
  assert.match(schema, /trg_coaches_revoke_on_inactive_hr_unlink/);
});

pass("active HR unlink does not auto-revoke via inactive trigger guard", () => {
  // Trigger returns early when OLD.active IS TRUE — active unlink preserved.
  assert.match(
    migration,
    /old\.profile_id is null or old\.active is true/
  );
});

pass("coach routes and nav keys exist", () => {
  const layout = readFileSync(
    resolve("app/dashboard/my-training-sessions/layout.tsx"),
    "utf8"
  );
  const page = readFileSync(
    resolve("app/dashboard/my-training-sessions/page.tsx"),
    "utf8"
  );
  const authz = readFileSync(
    resolve("app/dashboard/_lib/authz-shared.ts"),
    "utf8"
  );
  assert.match(layout, /CoachOnlyGate/);
  assert.match(page, /My Training Sessions/);
  assert.match(authz, /my-training-sessions/);
});

pass("manager training-sessions layout stays ManagerOnlyGate", () => {
  const layout = readFileSync(
    resolve("app/dashboard/training-sessions/layout.tsx"),
    "utf8"
  );
  assert.match(layout, /ManagerOnlyGate/);
  assert.doesNotMatch(layout, /CoachOnlyGate/);
});

pass("schema.sql mirrors PR2b assignment objects", () => {
  assert.match(schema, /training_session_coaches/);
  assert.match(schema, /has_active_session_coach_assignment/);
  assert.match(schema, /assign_training_session_coach/);
  assert.match(schema, /get_assigned_session_roster_attendance/);
});

pass("training_sessions UPDATE policy has no recursive self-SELECT", () => {
  const updatePolicy = schema.match(
    /create policy "training_sessions_update_managers"[\s\S]*?;/
  );
  assert.ok(updatePolicy, "update policy present in schema.sql");
  assert.doesNotMatch(
    updatePolicy[0],
    /from public\.training_sessions as prev/i
  );
  assert.doesNotMatch(
    updatePolicy[0],
    /from public\.training_sessions[\s\S]*roster_prepared_at/i
  );
  assert.match(updatePolicy[0], /private\.can_manage_club/);
  assert.match(updatePolicy[0], /private\.current_profile_club_id/);

  assert.match(
    schema,
    /enforce_training_session_roster_prepared_at_immutable/
  );
  assert.match(
    schema,
    /trg_training_sessions_roster_prepared_at_immutable/
  );
  assert.match(
    schema,
    /old\.roster_prepared_at is not distinct from new\.roster_prepared_at/
  );
  assert.match(
    schema,
    /old\.roster_prepared_at is null and new\.roster_prepared_at is not null/
  );
});

pass("incremental 42P17 fix migration removes UPDATE self-SELECT", () => {
  const fixMigration = readFileSync(
    resolve(
      "supabase/migrations/20261212200000_fix_training_sessions_update_rls_recursion.sql"
    ),
    "utf8"
  );
  assert.match(
    fixMigration,
    /enforce_training_session_roster_prepared_at_immutable/
  );
  assert.match(
    fixMigration,
    /trg_training_sessions_roster_prepared_at_immutable/
  );
  const updatedPolicy = fixMigration.match(
    /create policy "training_sessions_update_managers"[\s\S]*?;/
  );
  assert.ok(updatedPolicy, "fix migration recreates update policy");
  assert.doesNotMatch(
    updatedPolicy[0],
    /from public\.training_sessions as prev/i
  );
  assert.match(
    fixMigration,
    /grant update \(\s*club_id,[\s\S]*cancelled_at\s*\) on table public\.training_sessions to authenticated/
  );
});

pass("schema and migration revoke anon EXECUTE after broad function grants", () => {
  const protectedFns = [
    "public\\.save_training_session_attendance\\(uuid, jsonb\\)",
    "public\\.assign_training_session_coach\\(uuid, uuid\\)",
    "public\\.revoke_training_session_coach\\(uuid\\)",
    "public\\.link_hr_coach_profile\\(uuid, uuid\\)",
    "public\\.get_assigned_session_roster_attendance\\(uuid\\)",
  ];

  const broadGrant = /grant all on all functions in schema public to anon/;
  const schemaBroad = schema.search(broadGrant);
  assert.ok(schemaBroad >= 0, "schema has broad function grant including anon");
  const schemaTail = schema.slice(schemaBroad);
  for (const fn of protectedFns) {
    assert.match(
      schemaTail,
      new RegExp(`revoke execute on function ${fn} from anon;`, "i")
    );
    assert.match(
      schemaTail,
      new RegExp(`grant execute on function ${fn} to authenticated;`, "i")
    );
  }

  // Migration hardens greenfield dumps that already applied GRANT ALL … TO anon.
  for (const fn of protectedFns) {
    assert.match(
      migration,
      new RegExp(`revoke execute on function ${fn} from anon;`, "i")
    );
    assert.match(
      migration,
      new RegExp(`grant execute on function ${fn} to authenticated;`, "i")
    );
  }
});

console.log("Coach identity session assignment contract tests complete.");
